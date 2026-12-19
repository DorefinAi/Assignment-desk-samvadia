"use client";

// The desk on the real backend. Same context as the demo provider, so every screen works unchanged.
//   load:      GET /desk/items?full=true, again whenever the backend's live events say something moved
//   edits:     typed changes are kept here and sent as one PATCH a moment after typing stops
//   decisions: any unsent edit goes first, then approve / reject / reopen
//   access:    each read is asked for only when this person's pages and permissions allow it, so a /reporters- or
//              /access-only login never gets refusals for the story list
import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApproveOutcome, CreateStoryResult, DEFAULT_FILTERS, NewStoryInput, District, DistrictChoice, DistrictFlags, FeedEntry, FetchRun, FootageSearch, FootageSearchQuery, FtpFolder, FtpListing, InboxFilters, IntakeItem, KindCounts, MergeOutcome, needsDecision, StoryDraft, TagChoices, TagEdit, TagName, TagSaveResult, EventChoice } from "@/types/desk";
import { ACCESS_CHANGED, api, API_URL, ApiError, isForbidden } from "@/lib/api";
import { ApiDistrict, ApiItem, ApiItemList, ApiMergeReply, ApiReporter, ApiUnmergeReply, districtNeeded, itemOf, keepDetail, listTime, MERGE_MAX, mergeRefusal, newStoryBody, rejectBody, toDistrict, toDistrictFlags, toFootageSearch, toFtpListing, toIntakeItem, toKindCounts } from "@/lib/apiItems";
import { matchesFilters, rangeWindow, toIstIso } from "@/lib/ist";
import { dayOf } from "@/lib/slug";
import { Access, can, canLoadStories, isRole, Role } from "@/lib/rbac";
import { DeskUser } from "@/data/users";
import { DeskContext, DeskContextValue, NoticeTone, ReporterOption } from "./deskContext";

const SAVE_AFTER_MS = 700;
const META_RETRIES = 4; // /desk/meta asked again after 5, 10, 20 and 40 s when it failed
const META_RETRY_MS = 5000;
type SaveResult = "ok" | "stale" | "error";
const NO_ITEMS: IntakeItem[] = [];
const RELOAD_DEBOUNCE_MS = 400;
const RELOAD_MAX_WAIT_MS = 2000;
/** A read / unread the backend never answered stops overriding the server's count after this */
const UNREAD_OVERRIDE_MS = 15000;

interface UnreadOverride {
  count: number;
  /** Which click set it; only that click's answer may change it */
  click: number;
  expires: number;
  /** loadSeq when the POST settled; null while it is in flight */
  settledAt: number | null;
}
/** Backend event names that mean "an item changed"; any of them reloads the list */
const EVENT_TYPES = ["item.created", "item.updated", "media.in_storage", "media.on_ftp", "media.failed", "story.ready", "fetch.run", "footage.preview"];

type DraftField = keyof StoryDraft;
/** The desk's draft fields, as the backend's PATCH fields */
const PATCH_FIELD: Partial<Record<DraftField, string>> = { headline: "headline", body: "body", category: "category", priority: "priority", locationCode: "city_code", slug: "slug" };

/** GET /desk/items query for the inbox filters (contract section 2). An older backend ignores the new parameters.
 *  full=true (text, files, messages) only for someone who can open the inbox; the backend refuses it otherwise. */
/** The backend's largest page */
const PAGE = 200;

function itemsQuery(filters: InboxFilters, full: boolean): string {
  const q = new URLSearchParams({ limit: String(PAGE), kind: filters.kind });
  if (full) q.set("full", "true");
  const { from, to } = rangeWindow(filters);
  if (from !== null) q.set("from", toIstIso(from));
  if (to !== null) q.set("to", toIstIso(to));
  if (filters.district) q.set("district", filters.district);
  return q.toString();
}

/** The parts of GET /desk/meta the desk reads here */
interface ApiMeta {
  brain?: { tags_ui?: boolean; beats: string[]; urgency: string[]; sensitivity: string[]; max_entities: number } | null;
  district?: { suggest?: boolean | null; at_approve?: boolean | null } | null;
}

/** A story the backend merged into another one (review_state 'merged', or merged_into set) */
const isMergedRow = (r: ApiItem) => r.review_state === "merged" || !!r.merged_into;
/** Still the desk's to decide (the backend's UNDECIDED: pending, held, sent_back) and not merged away */
const isUndecidedRow = (r: ApiItem) => !isMergedRow(r) && (r.review_state === "pending" || r.review_state === "held" || r.review_state === "sent_back");
/** Carried stories (see load): at most this many are read again per batch, one batch at a time */
const CARRY_BATCH = 5;
/** A carried story is read again at most once in this long (the live stream can reload the list every 2 s) */
const CARRY_RECHECK_MS = 5 * 60 * 1000;
/** A carried story whose read failed on the network is asked again after this */
const CARRY_RETRY_MS = 60 * 1000;
/** A reply carries the story's thread (text, files, messages), not just its list fields */
const hasThread = (r: ApiItem | null | undefined): r is ApiItem => !!r && r.body !== undefined && r.media !== undefined && r.messages !== undefined;

interface Pending {
  patch: Partial<StoryDraft>;
  timer: ReturnType<typeof setTimeout> | null;
}

export default function ApiDeskProvider({ reviewer, access, children }: { reviewer: string; access: Access; children: ReactNode }) {
  const role = access.role;
  // What the backend will answer (backend-Samvadia: page keys on reads). Booleans, so the loaders only change when these do.
  const storiesAllowed = canLoadStories(access);
  const deskView = access.permissions.has("desk.view") && access.pages.length > 0;
  const reportersAllowed = deskView && (access.pages.includes("/reporters") || access.pages.includes("/inbox"));
  const usersAllowed = can(access, "access.manage") && access.pages.includes("/access");
  // GET /desk/items/{id} (one story in full) needs page.inbox; the FTP and feed pages only have the list
  const detailAllowed = access.pages.includes("/inbox");
  const [items, setItems] = useState<IntakeItem[]>([]);
  const [raw, setRaw] = useState<Record<string, ApiItem>>({});
  /** Latest server copy of each story, read when a reply leaves fields out (see keepDetail) */
  const rawRef = useRef<Record<string, ApiItem>>({});
  const [reporters, setReporters] = useState<ReporterOption[]>([]);
  const [runs, setRuns] = useState<FetchRun[]>([]);
  const [users, setUsers] = useState<DeskUser[]>([]);
  const [notice, setNoticeState] = useState<{ text: string; tone: NoticeTone; id: number } | null>(null);
  const noticeCount = useRef(0);
  /** The desk-wide notice (DeskNotice, in the desk layout): it outlives the screen that caused it */
  const setNotice = useCallback((text: string | null, tone: NoticeTone = "warning") => setNoticeState(text ? { text, tone, id: ++noticeCount.current } : null), []);
  const [filters, setFilterState] = useState<InboxFilters>(() => ({ ...DEFAULT_FILTERS, range: "today" }));
  const [kindCounts, setKindCounts] = useState<KindCounts | null>(null);
  const [districts, setDistricts] = useState<District[]>([]);
  const filtersRef = useRef(filters);
  /** The filters the last list load landed with: a reload with the same ones may keep stories across midnight */
  const lastFilters = useRef<InboxFilters | null>(null);
  /** Only the newest list request may land, so a slow answer for an old filter can't overwrite a new one */
  const loadSeq = useRef(0);
  const versions = useRef(new Map<string, number>());
  const pending = useRef(new Map<string, Pending>());
  /** Each story's PATCH while it is on its way, so a flush waits for it */
  const saving = useRef(new Map<string, Promise<SaveResult>>());
  /** Read / unread set here: shown over the server's count until a list load that began after the POST
   *  settled has landed (an older load can't bring a stale count back), or until it expires */
  const unreadLocal = useRef(new Map<string, UnreadOverride>());
  /** Each story's read / unread POSTs, one after another, so the server applies them in click order */
  const unreadChain = useRef(new Map<string, Promise<unknown>>());
  const unreadClicks = useRef(0);
  /** The latest list, for handlers that need a story's current count without re-creating on every change */
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // A 403 means their access changed mid-session; api() is already re-reading /me, so say that plainly
  const fail = useCallback((err: unknown) => setNotice(isForbidden(err) ? ACCESS_CHANGED : err instanceof Error ? err.message : "Something went wrong. Try again."), [setNotice]);

  /** Server copy in; any field still being typed keeps the local value. A reply without unread_count (an
   *  action's answer) keeps the count the desk has; a read / unread still in flight keeps its own. `seq` is the
   *  list load the copy came from; left out for a single story's reply. */
  const withLocalEdits = (next: IntakeItem, prev: IntakeItem | undefined, seq?: number): IntakeItem => {
    const local = pending.current.get(next.id)?.patch;
    let out = local ? { ...next, draft: { ...next.draft, ...local } } : next;
    if (out.unreadCount === undefined) out = { ...out, unreadCount: prev?.unreadCount ?? 0 };
    const mine = unreadLocal.current.get(next.id);
    if (mine) {
      const done = Date.now() > mine.expires || (seq !== undefined && mine.settledAt !== null && seq > mine.settledAt);
      if (done) unreadLocal.current.delete(next.id);
      else out = { ...out, unreadCount: mine.count };
    }
    return out;
  };

  /** Take stories off the screen now. The refs change at once too, so a load starting before the next render does
   *  not see them as "on screen" and carry them (review R1 / R4). */
  const drop = useCallback((...ids: string[]) => {
    const gone = new Set(ids);
    rawRef.current = Object.fromEntries(Object.entries(rawRef.current).filter(([id]) => !gone.has(id)));
    itemsRef.current = itemsRef.current.filter((i) => !gone.has(i.id));
    setRaw(rawRef.current);
    setItems((list) => list.filter((i) => !gone.has(i.id)));
  }, []);

  /** Each carried story's last check against the server: the copy to keep (null: it leaves) and its merge target
   *  when a piece was merged elsewhere. Valid for CARRY_RECHECK_MS; filters changing clear it. */
  const carryChecked = useRef(new Map<string, { at: number; row: ApiItem | null; target: ApiItem | null }>());

  /** A story's version only ever goes up: an older copy arriving late (a list or a read sent before a save) must not
   *  make the next save look stale (review F1) */
  const setVersion = (id: string, version: number) => {
    const had = versions.current.get(id);
    if (had === undefined || version > had) versions.current.set(id, version);
  };

  const merge = useCallback((reply: ApiItem) => {
    const prev = rawRef.current[reply.id];
    // A reply older than the copy the desk already has (it was sent before a save that has landed) changes nothing
    if (prev && reply.version < prev.version && !isMergedRow(reply)) return;
    const item = keepDetail(reply, prev);
    setVersion(item.id, item.version);
    // A story merged into another one leaves the list: it lives on inside its merge target
    if (isMergedRow(item)) {
      drop(item.id);
      return;
    }
    // A carried story's checked copy follows every newer copy, so the next load never rebuilds it from an older one
    const checked = carryChecked.current.get(item.id);
    if (checked?.row) carryChecked.current.set(item.id, { ...checked, row: item });
    rawRef.current = { ...rawRef.current, [item.id]: item };
    setRaw(rawRef.current);
    setItems((list) => {
      const next = withLocalEdits(toIntakeItem(item), list.find((i) => i.id === item.id));
      return list.some((i) => i.id === item.id) ? list.map((i) => (i.id === item.id ? next : i)) : [next, ...list];
    });
  }, [drop]);

  // ─── Carry-over (see load) ─────────────────────────────────────────────────
  /** A check that failed on the network is not asked again before this */
  const carryRetryAt = useRef(new Map<string, number>());
  /** True while a batch of checks is on its way: one at a time, however often the list reloads */
  const carryBusy = useRef(false);
  /** The ids the newest list answer returned; a check that lands late never removes one of these */
  const lastGot = useRef(new Set<string>());
  /** Stories this desk merged away: gone from the list on purpose, never carried */
  const absorbed = useRef(new Set<string>());

  /** Read up to CARRY_BATCH carried stories again in the background and apply what the server says. Never blocks or
   *  replaces a list load (review R1). */
  const checkCarried = useCallback(
    async (ids: string[], current: InboxFilters) => {
      if (carryBusy.current || !ids.length) return;
      carryBusy.current = true;
      try {
        const dayStart = current.range === "today" ? (rangeWindow(current).from ?? 0) : null;
        const qualifies = (r: ApiItem) => (dayStart !== null && new Date(listTime(r)).getTime() < dayStart) || (r.merged_count ?? r.merged_from?.length ?? 0) > 0;
        const read = (id: string) => api<{ item: ApiItem }>(`/desk/items/${id}`).then((r) => r.item);
        const fresh = await Promise.allSettled(ids.map(read));
        const at = Date.now();
        const results: { id: string; row: ApiItem | null; target: ApiItem | null }[] = [];
        for (let n = 0; n < ids.length; n++) {
          const id = ids[n];
          const res = fresh[n];
          if (res.status === "rejected") {
            const status = res.reason instanceof ApiError ? res.reason.status : 0;
            // Gone (404) or no longer theirs (403): it leaves. Anything else: it stays and is asked again later
            if (status === 404 || status === 403) results.push({ id, row: null, target: null });
            else carryRetryAt.current.set(id, at + CARRY_RETRY_MS);
            continue;
          }
          const r = res.value;
          if (isMergedRow(r)) {
            // Merged into another story by someone else: that story is the one to show, when it is undecided
            let target: ApiItem | null = null;
            if (r.merged_into) target = await read(r.merged_into).then((t) => (isUndecidedRow(t) ? t : null), () => null);
            results.push({ id, row: null, target });
            continue;
          }
          // Decided meanwhile, or undecided but no reason to keep it outside the list: it leaves
          results.push({ id, row: isUndecidedRow(r) && qualifies(r) ? r : null, target: null });
        }
        // The desk changed a filter meanwhile: these answers belong to a list no longer on screen
        if (filtersRef.current !== current) return;
        for (const x of results) {
          carryChecked.current.set(x.id, { at, ...x });
          carryRetryAt.current.delete(x.id);
          if (lastGot.current.has(x.id)) continue; // back in the list meanwhile: the list's copy rules
          if (x.row) merge(x.row);
          else drop(x.id);
          if (x.target && !lastGot.current.has(x.target.id)) merge(x.target);
        }
      } finally {
        carryBusy.current = false;
      }
    },
    // drop and merge only touch refs and state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const load = useCallback(async () => {
    const current = filtersRef.current;
    const seq = ++loadSeq.current;
    // None of the pages built from the story list: don't ask (the backend would refuse it)
    if (!storiesAllowed) return;
    // The backend sends at most 200 a page; keep asking for older ones until a short page. "before" is a millisecond
    // past the oldest so far: stories received in that same second come again (and are skipped by id) rather than
    // falling between two pages; WhatsApp times are whole seconds. Nothing missed (owner, 2 Dec 2026).
    const query = itemsQuery(current, detailAllowed);
    const res = await api<ApiItemList>(`/desk/items?${query}`);
    const seen = new Set(res.items.map((r) => r.id));
    let last = res.items;
    let cursor = Infinity;
    // Only a short page ends it (review F3): a full page of stories already seen still moves the cursor on
    for (let n = 0; n < 50 && last.length >= PAGE; n++) {
      // The backend pages on list_at (received_at on an older backend). Times compared as numbers, never as text
      // (review F4): the oldest on the whole page just read, plus 1 ms
      const oldest = Math.min(...last.map((r) => new Date(listTime(r)).getTime()).filter(Number.isFinite));
      if (!Number.isFinite(oldest)) break;
      // 200+ stories in one millisecond would bring the same page back for ever: step past that millisecond instead
      // (the backend has no tie-break cursor; stories beyond the 200 in that one millisecond are not listed)
      const next = oldest + 1 < cursor ? oldest + 1 : oldest;
      if (next >= cursor) break;
      cursor = next;
      last = (await api<ApiItemList>(`/desk/items?${query}&before=${encodeURIComponent(new Date(cursor).toISOString())}`)).items;
      if (seq !== loadSeq.current) return;
      const page = last.filter((r) => !seen.has(r.id));
      page.forEach((r) => seen.add(r.id));
      res.items = res.items.concat(page);
    }
    if (seq !== loadSeq.current) return;
    // Today means today (owner, 10 Dec 2026): when no WhatsApp story came in the list stays empty. The desk no longer
    // widens to the last 7 days by itself; the date filters are the only way to see earlier days.
    const counts = toKindCounts(res.kind_counts);
    setKindCounts(counts);
    // An older backend ignores from/to; apply them here too so the time filter still works
    const rows = (counts ? res.items : res.items.filter((r) => matchesFilters({ receivedAt: r.received_at, listAt: listTime(r) }, current))).map((r) => {
      // A list sent before a save that has landed since carries the older copy: the desk keeps its newer one (F1)
      const prev = rawRef.current[r.id];
      return prev && prev.version > r.version && !isMergedRow(r) ? prev : keepDetail(r, prev);
    });
    // Stories on screen that the same filters no longer return, kept while the desk still has to decide them:
    //  - at IST midnight "Today" rolls over and yesterday's stories leave the answer; one being reviewed or edited
    //    across midnight must not vanish mid-work (owner, 8 Dec 2026)
    //  - a merge target whose newest piece came in before a window (list_at outside it) leaves a "last hour" / "24 h"
    //    / custom view while the desk may still be deciding it (review D2; an older backend filtered on the target's
    //    own received_at, so this happened even with a fresh piece)
    // Each one is first read again from the server (GET /desk/items/{id}) and only stays if it is still undecided;
    // decided, merged or gone (another desk user) it leaves (review D1). A piece merged away by someone else brings
    // its merge target instead.
    // The checks run in small batches in the background (review R1): a story not checked yet simply stays.
    const got = new Set(rows.map((r) => r.id));
    lastGot.current = got;
    got.forEach((id) => carryChecked.current.delete(id));
    if (lastFilters.current === current && detailAllowed) {
      const now = Date.now();
      const due: string[] = [];
      const extra = new Map<string, ApiItem>();
      for (const i of itemsRef.current) {
        const was = rawRef.current[i.id];
        if (!was || got.has(i.id) || absorbed.current.has(i.id) || isMergedRow(was)) continue;
        if (!(needsDecision(i) || pending.current.has(i.id))) continue;
        const c = carryChecked.current.get(i.id);
        if (c && now - c.at < CARRY_RECHECK_MS) {
          // Checked lately: it stays (or left) by the server's word until it is due again; the copy kept is the newer
          // of the checked one and the desk's own, which may have been saved since (review F1)
          if (c.row) extra.set(i.id, c.row.version > was.version ? keepDetail(c.row, was) : was);
          continue;
        }
        extra.set(i.id, was); // not checked (lately): it stays for now
        if ((carryRetryAt.current.get(i.id) ?? 0) <= now) due.push(i.id);
      }
      // A merge target found through a piece merged elsewhere stays like the others
      for (const c of carryChecked.current.values())
        if (c.target && !got.has(c.target.id) && now - c.at < CARRY_RECHECK_MS) extra.set(c.target.id, rawRef.current[c.target.id] ?? c.target);
      rows.push(...extra.values());
      void checkCarried(due.slice(0, CARRY_BATCH), current);
    } else {
      // A different list (filters changed) or no single-story reads: nothing is carried
      carryChecked.current.clear();
      carryRetryAt.current.clear();
    }
    lastFilters.current = current;
    // The backend hides merged stories from the list; one that still comes is never shown as a card of its own
    const kept = rows.filter((r) => !isMergedRow(r));
    kept.forEach((r) => setVersion(r.id, r.version));
    rawRef.current = Object.fromEntries(kept.map((r) => [r.id, r]));
    setRaw(rawRef.current);
    const before = new Map(itemsRef.current.map((i) => [i.id, i]));
    setItems(kept.map((r) => withLocalEdits(toIntakeItem(r), before.get(r.id), seq)));
  }, [storiesAllowed, detailAllowed, checkCarried]);

  /** Reporters for the picker, the fetch history and (admins) the user list. Each may fail on its own,
   *  and each is skipped when this person's pages wouldn't allow it. */
  const loadLists = useCallback(async () => {
    const [rep, fetched, people, dist] = await Promise.allSettled([
      reportersAllowed ? api<{ reporters: ApiReporter[] }>("/desk/reporters") : Promise.reject(),
      deskView ? api<{ runs: { id: number; source: FetchRun["source"]; added: number; titles: string[]; at: string }[] }>("/desk/fetch-runs") : Promise.reject(),
      usersAllowed ? api<{ users: { id: string; name: string; username: string; role: string }[] }>("/admin/users") : Promise.reject(),
      deskView ? api<{ districts: ApiDistrict[] }>("/desk/districts") : Promise.reject(),
    ]);
    if (dist.status === "fulfilled" && Array.isArray(dist.value?.districts)) setDistricts(dist.value.districts.map(toDistrict).filter((d): d is District => d !== null));
    if (rep.status === "fulfilled") setReporters(rep.value.reporters.map((r) => ({ id: r.id, name: r.name, cityCode: r.city_code, slugCode: r.slug_code })));
    if (fetched.status === "fulfilled") setRuns(fetched.value.runs.map((r) => ({ ...r, id: String(r.id) })));
    if (people.status === "fulfilled") setUsers(people.value.users.filter((u) => isRole(u.role)).map((u) => ({ id: u.id, name: u.name, username: u.username, role: u.role as Role })));
  }, [reportersAllowed, deskView, usersAllowed]);

  // First load, the side lists, and live updates from the backend
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set when the requests return, not during the effect
    loadLists().catch(fail);

    // Debounced: a burst of events is one reload, 400ms after the last; but a steady stream (footage previews
    // being made one by one) still reloads at least every 2s, so "Making previews x of y" keeps moving
    let timer: ReturnType<typeof setTimeout> | undefined;
    let firstAt = 0;
    const reload = () => {
      const now = Date.now();
      if (!firstAt) firstAt = now;
      clearTimeout(timer);
      timer = setTimeout(() => {
        firstAt = 0;
        load().catch(() => undefined);
      }, Math.max(0, Math.min(RELOAD_DEBOUNCE_MS, firstAt + RELOAD_MAX_WAIT_MS - now)));
    };
    // The live stream needs desk.view and a page; without them only the poll below runs (and skips what it may not read)
    const events = deskView ? new EventSource(`${API_URL}/events?app=desk`, { withCredentials: true }) : null;
    EVENT_TYPES.forEach((type) => events?.addEventListener(type, reload));
    // Belt and braces: a reload every half minute in case the event stream drops
    const poll = setInterval(reload, 30000);
    return () => {
      events?.close();
      clearInterval(poll);
      clearTimeout(timer);
    };
  }, [load, loadLists, fail, deskView]);

  // The list itself: first load, and again whenever a filter changes
  useEffect(() => {
    filtersRef.current = filters;
    load().catch(fail);
  }, [filters, load, fail]);

  const setFilters = useCallback((patch: Partial<InboxFilters>) => setFilterState((f) => ({ ...f, ...patch })), []);

  /** After a refusal (409), take the server's copy of one story: the full story when this person has the inbox,
   *  otherwise the list, which carries it too. */
  const reloadOne = useCallback(
    async (id: string) => {
      if (detailAllowed) {
        try {
          merge((await api<{ item: ApiItem }>(`/desk/items/${id}`)).item);
          return;
        } catch (err) {
          if (!isForbidden(err)) return; // Lost access to the inbox meanwhile: fall back to the list below
        }
      }
      try {
        await load();
      } catch {
        setNotice("This story changed on the server. Reload the page to see the latest version.");
      }
    },
    [detailAllowed, merge, load, setNotice]
  );

  // ─── Editing ───────────────────────────────────────────────────────────────
  /** "ok" (saved, or nothing to save), "stale" when the backend refused it (409: the story is then reloaded), or
   *  "error" when it did not get through (network, 5xx; the notice says so). */
  const save = useCallback(
    async (id: string): Promise<SaveResult> => {
      // An autosave already on its way goes first: an action sent meanwhile would carry the version from before it
      // and be refused as stale (review D5). A loop: while this caller waited, another may have started the next PATCH,
      // so only "nothing on its way" lets it read the pending edit (review R3)
      for (let inflight = saving.current.get(id); inflight; inflight = saving.current.get(id)) {
        const was = await inflight;
        // The caller that started it clears it in its finally; make sure a settled one never keeps this loop going
        if (saving.current.get(id) === inflight) saving.current.delete(id);
        if (was !== "ok") return was;
      }
      const entry = pending.current.get(id);
      if (!entry) return "ok";
      if (entry.timer) clearTimeout(entry.timer);
      pending.current.delete(id);
      const body: Record<string, unknown> = { version: versions.current.get(id) };
      for (const [field, value] of Object.entries(entry.patch)) {
        const name = PATCH_FIELD[field as DraftField];
        if (name) body[name] = value;
      }
      const run = (async (): Promise<SaveResult> => {
        try {
          const res = await api<{ item: ApiItem }>(`/desk/items/${id}`, { method: "PATCH", body });
          merge(res.item);
          return "ok";
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) {
            // The backend says which refusal it is: someone else saved first, the slug is taken, or the story is
            // already in the Octopus feed so its slug is frozen. Show its reason, with the story as it is now.
            setNotice(`${err.message} The story has been reloaded.`);
            void reloadOne(id);
            return "stale";
          }
          fail(err);
          return "error";
        }
      })();
      saving.current.set(id, run);
      try {
        return await run;
      } finally {
        if (saving.current.get(id) === run) saving.current.delete(id);
      }
    },
    [merge, fail, reloadOne, setNotice]
  );

  /** Send any unsaved edit for this story now. Decisions call it first so nothing typed is lost. */
  const flush = useCallback((id: string) => save(id), [save]);

  const updateDraft = useCallback(
    (id: string, patch: Partial<StoryDraft>) => {
      setItems((list) => list.map((it) => (it.id === id ? { ...it, draft: { ...it.draft, ...patch, ...(patch.slug !== undefined ? { slugEdited: true } : {}) } } : it)));
      const entry = pending.current.get(id) ?? { patch: {}, timer: null };
      entry.patch = { ...entry.patch, ...patch };
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => save(id), SAVE_AFTER_MS);
      pending.current.set(id, entry);
    },
    [save]
  );

  /** Each story's actions, one after another: no two POSTs for one story overlap, from any button, and each starts
   *  after the previous one's answer is merged (Approve right after "Use" carries the district). */
  const queues = useRef(new Map<string, Promise<unknown>>());
  const queued = useCallback(<T,>(id: string, fn: () => Promise<T>): Promise<T> => {
    const run = (queues.current.get(id) ?? Promise.resolve()).catch(() => undefined).then(fn);
    queues.current.set(id, run);
    const done = () => {
      if (queues.current.get(id) === run) queues.current.delete(id);
    };
    run.then(done, done);
    return run;
  }, []);

  /** Run a backend action on one story and take the story it returns. */
  const act = useCallback(
    (id: string, path: string, body?: unknown) => queued(id, async () => {
      try {
        await flush(id);
        const res = await api<{ item: ApiItem }>(path, { method: "POST", body });
        if (res.item?.media) merge(res.item);
        else await load();
      } catch (err) {
        fail(err);
        load().catch(() => undefined);
      }
    }),
    [queued, flush, merge, load, fail]
  );

  const resetSlug = useCallback((id: string) => void act(id, `/desk/items/${id}/slug/reset`), [act]);
  const generateSlug = useCallback((id: string) => void act(id, `/desk/items/${id}/slug/generate`), [act]);
  /** Approve, with the district picked in the dialog when there was one. A 409 district_needed is not a failure: the
   *  card opens the district dialog with the backend's suggestion. */
  const approve = useCallback(
    (id: string, district?: DistrictChoice): Promise<ApproveOutcome> => queued(id, async () => {
      const body = !district ? undefined : "noDistrict" in district ? { no_district: true } : { district_code: district.code };
      try {
        await flush(id);
        const res = await api<{ item: ApiItem }>(`/desk/items/${id}/approve`, { method: "POST", body });
        if (res.item?.media) merge(res.item);
        else await load();
        return { status: "done" };
      } catch (err) {
        const needed = err instanceof ApiError && err.status === 409 ? districtNeeded(err.detail) : null;
        if (needed) return { status: "district_needed", ...needed };
        fail(err);
        load().catch(() => undefined);
        return { status: "failed" };
      }
    }),
    [queued, flush, merge, load, fail]
  );

  /** Merge (module B): after every earlier action on any of these stories, and before any later one */
  const queuedAll = useCallback(<T,>(ids: string[], fn: () => Promise<T>): Promise<T> => {
    const before = ids.map((id) => (queues.current.get(id) ?? Promise.resolve()).catch(() => undefined));
    const run = Promise.all(before).then(fn);
    ids.forEach((id) => queues.current.set(id, run));
    const done = () => ids.forEach((id) => {
      if (queues.current.get(id) === run) queues.current.delete(id);
    });
    run.then(done, done);
    return run;
  }, []);

  /** Take a merge / un-merge / reject reply as the story's new thread. The thread changed (pieces moved in or out),
   *  so the earlier copy's messages and files must not be kept (review D3): a reply without its thread is followed by
   *  a fresh read of the story. */
  const takeStory = useCallback(
    async (id: string, reply?: ApiItem | null) => {
      if (hasThread(reply)) {
        merge(reply);
        return;
      }
      if (reply) merge(reply);
      await reloadOne(id);
    },
    [merge, reloadOne]
  );

  /** The stories' slugs (or headlines) for a message, quoted */
  const named = (ids: string[]) =>
    ids.map((id) => itemsRef.current.find((i) => i.id === id)).map((i) => `“${i?.draft.slug || i?.draft.headline || "a story"}”`).join(", ");

  /** Whole stories of one sender become one. Unsent edits (and any autosave on its way) go first, since the body the
   *  backend joins is the saved one; each story's version goes along. A stale refusal is tried once more on the
   *  reloaded versions; a second one names the stories that keep changing (review D5). */
  /** Every merge / un-merge result goes to the desk notice too: it is still seen when the chat that asked has been
   *  closed meanwhile (review R6) */
  const report = useCallback(
    (outcome: MergeOutcome): MergeOutcome => {
      setNotice(outcome.message, outcome.ok ? "success" : "warning");
      return outcome;
    },
    [setNotice]
  );

  const mergeOnce = useCallback(
    (ids: string[]): Promise<MergeOutcome> => {
      const unique = [...new Set(ids)];
      if (unique.length < 2) return Promise.resolve({ ok: false, message: "Tick at least two stories to merge." });
      if (unique.length > MERGE_MAX) return Promise.resolve({ ok: false, message: `At most ${MERGE_MAX} stories can be merged at once.` });
      return queuedAll(unique, async () => {
        const attempt = async (retry: boolean): Promise<MergeOutcome> => {
          for (const id of unique) {
            const saved = await flush(id);
            if (saved === "stale") return { ok: false, message: `${named([id])} was changed by someone else while your edit was being saved. It has been reloaded; check it and merge again.` };
            if (saved === "error") return { ok: false, message: "An edit could not be saved, so nothing was merged. Try again." };
          }
          // Every story needs its version; one the desk has none for is read first rather than sent without one
          // (the backend would refuse that as invalid, review D4)
          const missing = unique.filter((id) => versions.current.get(id) === undefined);
          for (const id of missing) await reloadOne(id);
          const still = unique.filter((id) => versions.current.get(id) === undefined);
          if (still.length) return { ok: false, message: `${named(still)} could not be read from the server, so nothing was merged. Reload the page and try again.` };

          const sent = new Map(unique.map((id) => [id, versions.current.get(id)]));
          try {
            const body = { items: unique.map((id) => ({ id, version: sent.get(id) })) };
            const res = await api<ApiMergeReply>("/desk/items/merge", { method: "POST", body });
            // The merged stories now live inside the target: out of the list, and never carried back in
            const gone = new Set(res.merged ?? []);
            const targetId = res.item?.id ?? unique.find((id) => !gone.has(id));
            if (targetId) gone.delete(targetId);
            gone.forEach((id) => absorbed.current.add(id));
            drop(...gone);
            if (targetId) await takeStory(targetId, res.item);
            // Then the list itself, like un-merge and reject: a list request still on its way from before the merge is
            // superseded, so it cannot bring the merged stories back or an older copy of the target (review R4)
            await load().catch(() => undefined);
            return { ok: true, message: `${unique.length} stories merged into one.`, targetId };
          } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
              const { code, message } = mergeRefusal(err.detail, err.message);
              // The stories as the server has them now, before answering: a quick second click sends fresh versions
              await load().catch(() => undefined);
              if (code !== "stale") return { ok: false, message };
              const changed = unique.filter((id) => versions.current.get(id) !== sent.get(id));
              // Saved again meanwhile (an autosave, or another desk user): once more on the fresh versions
              if (retry && changed.length) return attempt(false);
              return {
                ok: false,
                message: changed.length
                  ? `${named(changed)} changed again while merging (an autosave of an edit, or another desk user). It has been reloaded; check it and merge again.`
                  : message,
              };
            }
            if (err instanceof ApiError && err.status === 404) {
              await load().catch(() => undefined);
              return { ok: false, message: "One of these stories is no longer there. The list has been reloaded." };
            }
            if (err instanceof ApiError && err.status === 422) return { ok: false, message: err.message || "The backend refused this merge. Reload the page and try again." };
            if (isForbidden(err)) return { ok: false, message: ACCESS_CHANGED };
            return { ok: false, message: err instanceof Error ? err.message : "The stories were not merged. Try again." };
          }
        };
        return attempt(true);
      });
    },
    [queuedAll, flush, reloadOne, takeStory, load, drop]
  );

  /** Put a merge target's stories back as they arrived. The restored stories come back with the list load. */
  const unmergeOnce = useCallback(
    (id: string): Promise<MergeOutcome> => queued(id, async () => {
      // An unsent edit is saved first: if the un-merge is then refused, nothing typed is lost
      const saved = await flush(id);
      if (saved === "stale") return { ok: false, message: "The story was changed by someone else while your edit was being saved. It has been reloaded; try Un-merge again." };
      if (saved === "error") return { ok: false, message: "An edit could not be saved, so the story was not un-merged. Try again." };
      if (versions.current.get(id) === undefined) await reloadOne(id);
      if (versions.current.get(id) === undefined) return { ok: false, message: "This story could not be read from the server. Reload the page and try again." };
      try {
        const res = await api<ApiUnmergeReply>(`/desk/items/${id}/unmerge`, { method: "POST", body: { version: versions.current.get(id) } });
        // The stories it gives back are ordinary stories again
        (res.restored ?? []).forEach((r) => absorbed.current.delete(r.id));
        await takeStory(id, res.item);
        await load().catch(() => undefined);
        const n = (res.restored ?? []).length;
        return { ok: true, message: res.message?.trim() || (n ? `Un-merged: ${n + 1} separate stories again.` : "Un-merged.") };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          // Reloaded before answering, so trying again sends the fresh version (review D4)
          await reloadOne(id);
          return { ok: false, message: mergeRefusal(err.detail, err.message).message };
        }
        if (err instanceof ApiError && err.status === 404) {
          await load().catch(() => undefined);
          return { ok: false, message: "This story is no longer there. The list has been reloaded." };
        }
        if (isForbidden(err)) return { ok: false, message: ACCESS_CHANGED };
        return { ok: false, message: err instanceof Error ? err.message : "The story was not un-merged. Try again." };
      }
    }),
    [queued, flush, takeStory, load, reloadOne]
  );
  const mergeStories = useCallback((ids: string[]) => mergeOnce(ids).then(report), [mergeOnce, report]);
  const unmergeStory = useCallback((id: string) => unmergeOnce(id).then(report), [unmergeOnce, report]);

  /** The story's district, or "no district" (code null). The reply is the story, which then counts as decided.
   *  The story's version goes along: a 409 (someone changed it meanwhile, or it is decided already) reloads the story
   *  and says so, so the desk picks again from what is there now. */
  const setDistrict = useCallback(
    (id: string, code: string | null): Promise<string | null> => queued(id, async () => {
      try {
        await flush(id);
        const res = await api<ApiItem | { item: ApiItem }>(`/desk/items/${id}/district`, { method: "POST", body: { code, version: versions.current.get(id) } });
        merge(itemOf(res));
        return null;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          void reloadOne(id);
          return `${err.message} The story has been reloaded: check its district and pick again.`;
        }
        if (err instanceof ApiError && err.status === 422) return "That district is not on the desk's list. Pick another.";
        if (err instanceof ApiError && err.status === 404) return "The desk cannot set a district yet. The backend needs the update.";
        if (isForbidden(err)) return ACCESS_CHANGED;
        return err instanceof Error ? err.message : "The district was not saved. Try again.";
      }
    }),
    [queued, flush, merge, reloadOne]
  );

  /** Read / unread for the signed-in user: the badge changes at once, then the backend is told. A refusal puts
   *  the old count back without a notice; it is only a badge. */
  const setUnread = useCallback((id: string, read: boolean) => {
    const shown = unreadLocal.current.get(id)?.count ?? itemsRef.current.find((it) => it.id === id)?.unreadCount ?? 0;
    const optimistic = read ? 0 : Math.max(1, shown);
    const click = ++unreadClicks.current;
    unreadLocal.current.set(id, { count: optimistic, click, expires: Date.now() + UNREAD_OVERRIDE_MS, settledAt: null });
    const show = (count: number) => setItems((list) => list.map((it) => (it.id === id ? { ...it, unreadCount: count } : it)));
    show(optimistic);

    // After this story's earlier clicks, whatever happened to them
    const post = (unreadChain.current.get(id) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => api<{ unread_count?: number | null }>(`/desk/items/${id}/${read ? "read" : "unread"}`, { method: "POST" }));
    unreadChain.current.set(id, post);
    post
      .then(
        (res) => {
          const mine = unreadLocal.current.get(id);
          if (mine?.click !== click) return; // a later click (or expiry) owns the badge now
          // Keep showing it until a list load that starts from here brings the server's own count. A reply
          // without the count changes nothing; that next load decides.
          const count = typeof res?.unread_count === "number" ? Math.max(0, res.unread_count) : mine.count;
          unreadLocal.current.set(id, { ...mine, count, settledAt: loadSeq.current });
          if (count !== mine.count) show(count);
        },
        () => {
          if (unreadLocal.current.get(id)?.click !== click) return;
          unreadLocal.current.delete(id);
          show(shown);
        }
      )
      .finally(() => {
        if (unreadChain.current.get(id) === post) unreadChain.current.delete(id);
      });
  }, []);
  const markRead = useCallback((id: string) => setUnread(id, true), [setUnread]);
  const markUnread = useCallback((id: string) => setUnread(id, false), [setUnread]);
  const reject = useCallback(
    (id: string, reason: string, note?: string, tagsConfirmed?: boolean) => {
      // The list is always read again after a reject (review D7): rejecting a merge target un-merges it first
      // (backend), so the stories it held come back to review, and the target's own thread shrinks back, so it is
      // read again in full too (review D3)
      const target = (itemsRef.current.find((i) => i.id === id)?.mergedCount ?? 0) > 0;
      const done = act(id, `/desk/items/${id}/reject`, { ...rejectBody(reason, note), ...(tagsConfirmed ? { tags_confirmed: true } : {}) });
      void done
        .then(() => (target ? reloadOne(id) : undefined))
        .then(() => load())
        .catch(() => undefined);
    },
    [act, load, reloadOne]
  );

  /** Story tags (brain phase 1): the same PATCH as the draft, so a stale version is refused (409) and reloaded. */
  const setTags = useCallback(
    async (id: string, edit: TagEdit, confirm?: TagName[]): Promise<TagSaveResult> => {
      // An unsaved draft edit goes first. Refused: the story is reloading and the tags wait. Not sent (network): the
      // tags wait too, but the dialog stays open to try again (review R5)
      const draft = await flush(id);
      if (draft === "stale") return { error: "The story changed meanwhile and has been reloaded. Check the tags and save again.", stale: true };
      if (draft === "error") return { error: "The story's text could not be saved, so the tags were not saved either. Try again.", stale: false };
      try {
        const body = { version: versions.current.get(id), ...edit, ...(confirm?.length ? { confirm_tags: confirm } : {}) };
        merge((await api<{ item: ApiItem }>(`/desk/items/${id}`, { method: "PATCH", body })).item);
        return { error: null, stale: false };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setNotice(`${err.message} The story has been reloaded.`);
          await reloadOne(id);
          return { error: err.message, stale: true };
        }
        return { error: err instanceof Error ? err.message : "The tags were not saved.", stale: false };
      }
    },
    [flush, merge, reloadOne, setNotice]
  );

  /** GET /desk/meta, asked once and shared; null when it failed (the cache is cleared so the next ask tries again) */
  const metaReq = useRef<Promise<ApiMeta | null> | null>(null);
  const meta = useCallback(() => {
    metaReq.current ??= api<ApiMeta>("/desk/meta").catch(() => {
      metaReq.current = null; // try again next time
      return null;
    });
    return metaReq.current;
  }, []);
  const tagChoices = useCallback(
    () =>
      meta().then((m): TagChoices | null =>
        m?.brain ? { tagsUi: !!m.brain.tags_ui, beats: m.brain.beats, urgency: m.brain.urgency, sensitivity: m.brain.sensitivity, maxEntities: m.brain.max_entities } : null
      ),
    [meta]
  );

  /** The district picker's list: /desk/locations (code and name), with the Hindi names /desk/districts has. A failed
   *  request is asked again next time; without it the districts list stands in. */
  const locationsReq = useRef<Promise<{ code: string; name: string }[] | null> | null>(null);
  const districtsRef = useRef(districts);
  useEffect(() => {
    districtsRef.current = districts;
  }, [districts]);
  const districtChoices = useCallback(() => {
    locationsReq.current ??= api<{ locations?: { code: string; name: string }[] }>("/desk/locations")
      .then((r) => {
        const list = (r.locations ?? []).filter((l) => typeof l.code === "string" && l.code);
        return list.length ? list : null;
      })
      .catch(() => null)
      .then((list) => {
        if (!list) locationsReq.current = null; // asked again next time
        return list;
      });
    // The Hindi names are added on every read, so they are there as soon as /desk/districts has loaded
    return locationsReq.current.then((list): District[] | null => {
      const known = districtsRef.current;
      if (!list) return known.length ? known : null;
      const hi = new Map(known.map((d) => [d.code, d.nameHi ?? null]));
      return list.map((l) => ({ code: l.code, name: l.name || l.code, nameHi: hi.get(l.code) ?? null }));
    });
  }, []);

  const eventChoices = useCallback(async (id: string, q = ""): Promise<EventChoice[] | null> => {
    try {
      const res = await api<{ events: { id: string; name: string; district_code: string | null; last_seen: string | null }[] }>(
        `/desk/items/${id}/events${q ? `?q=${encodeURIComponent(q)}` : ""}`
      );
      return res.events.map((e) => ({ id: e.id, name: e.name, districtCode: e.district_code, lastSeen: e.last_seen }));
    } catch {
      return null;
    }
  }, []);

  // The tag row shows only when the backend switches it on (BRAIN_TAGS_UI_ENABLED). A failed /desk/meta is asked
  // again a few times, so one network blip at load does not hide the row for the whole session (review R6).
  // The district switches come from the same answer; missing (older backend) keeps both district pieces hidden.
  const [tagsUi, setTagsUi] = useState(false);
  const [districtFlags, setDistrictFlags] = useState<DistrictFlags | null>(null);
  useEffect(() => {
    if (!detailAllowed) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ask = (attempt: number) => {
      void meta().then((m) => {
        if (!live) return;
        if (m) {
          setTagsUi(!!m.brain?.tags_ui);
          setDistrictFlags(toDistrictFlags(m.district));
        }
        // retry only a failed request (it clears the cache); an answer without these settings is final
        else if (attempt < META_RETRIES) timer = setTimeout(() => ask(attempt + 1), META_RETRY_MS * 2 ** attempt);
      });
    };
    ask(0);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [detailAllowed, meta]);
  const reopen = useCallback((id: string) => void act(id, `/desk/items/${id}/reopen`), [act]);
  const retryDownload = useCallback((itemId: string, mediaId: string) => void act(itemId, `/desk/media/${mediaId}/retry`), [act]);
  const pushFeedUpdate = useCallback((itemId: string) => void act(itemId, `/desk/items/${itemId}/publish-update`), [act]);

  /** Unknown sender: the desk picks the reporter, and the backend builds the slug. */
  const setReporter = useCallback(
    async (id: string, reporterId: string) => {
      try {
        await flush(id);
        const res = await api<{ item: ApiItem }>(`/desk/items/${id}`, { method: "PATCH", body: { version: versions.current.get(id), reporter_id: reporterId } });
        merge(res.item);
      } catch (err) {
        fail(err);
      }
    },
    [flush, merge, fail]
  );

  const renameFolder = useCallback(
    (folderId: string, slug: string, locationCode: string) => {
      // A folder here is its item (the backend renames the folder on FTP)
      updateDraft(folderId, { slug, locationCode });
      return null;
    },
    [updateDraft]
  );

  const setFeedLive = useCallback(
    (entryId: string, live: boolean) => {
      if (live) {
        setNotice("A withdrawn story can't go back into the feed. Send it again as a new story.");
        return;
      }
      void act(entryId, `/desk/items/${entryId}/kill`);
    },
    [act, setNotice]
  );

  const setUserRole = useCallback(
    (userId: string, next: Role) => {
      api(`/admin/users/${userId}`, { method: "PATCH", body: { role: next } })
        .then(() => setUsers((list) => list.map((u) => (u.id === userId ? { ...u, role: next } : u))))
        .catch(fail);
    },
    [fail]
  );

  // ─── Footage (build 1) ─────────────────────────────────────────────────────
  const recheckFootage = useCallback(
    async (id: string) => {
      try {
        const res = await api<ApiItem | { item: ApiItem }>(`/desk/items/${id}/footage/recheck`, { method: "POST" });
        merge(itemOf(res));
      } catch (err) {
        fail(err);
      }
    },
    [merge, fail]
  );

  const setFootage = useCallback(
    async (id: string, path: string | null): Promise<string | null> => {
      let sent: number | undefined;
      try {
        await flush(id);
        sent = versions.current.get(id);
        const res = await api<ApiItem | { item: ApiItem }>(`/desk/items/${id}/footage`, { method: "PUT", body: { path, version: sent } });
        merge(itemOf(res));
        return null;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          // A 409 is a stale version or a refusal (another district's folder). Take the server's copy: if the
          // version did not move, the story did not change, so show the backend's reason.
          await reloadOne(id);
          if (versions.current.get(id) === sent) return err.message;
          return "This story changed while you were picking. It has been reloaded; choose the footage again.";
        }
        return err instanceof Error ? err.message : "Could not save the folder. Try again.";
      }
    },
    [flush, merge, reloadOne]
  );

  const browseFtp = useCallback(async (path: string): Promise<FtpListing> => {
    const raw = await api<Parameters<typeof toFtpListing>[0]>(`/desk/ftp/browse?${new URLSearchParams({ path })}`);
    return toFtpListing(raw);
  }, []);

  const searchFootage = useCallback(async (id: string, { q, days, district, fresh }: FootageSearchQuery): Promise<FootageSearch> => {
    const params = new URLSearchParams({ q, days: String(days) });
    if (district) params.set("district", district);
    if (fresh) params.set("fresh", "true");
    const raw = await api<Parameters<typeof toFootageSearch>[0]>(`/desk/items/${id}/footage/search?${params}`);
    return toFootageSearch(raw);
  }, []);

  /** GET /desk/footage/search: the same answer as a story's footage search, for a story not made yet */
  const searchFootageNew = useCallback(async ({ q, days, district, fresh }: FootageSearchQuery): Promise<FootageSearch> => {
    const params = new URLSearchParams({ q, days: String(days) });
    if (district) params.set("district", district);
    if (fresh) params.set("fresh", "true");
    const raw = await api<Parameters<typeof toFootageSearch>[0]>(`/desk/footage/search?${params}`);
    return toFootageSearch(raw);
  }, []);

  /** POST /desk/items (New story). The reply is the full story; it joins the list at once, so the inbox can open it. */
  const createStory = useCallback(
    async (input: NewStoryInput): Promise<CreateStoryResult> => {
      try {
        const item = itemOf(await api<ApiItem | { item: ApiItem }>("/desk/items", { method: "POST", body: newStoryBody(input) }));
        merge(item);
        return { ok: true, id: item.id };
      } catch (err) {
        return { ok: false, error: isForbidden(err) ? ACCESS_CHANGED : err instanceof Error ? err.message : "Could not create the story. Try again." };
      }
    },
    [merge]
  );

  const announce = useCallback((text: string, tone: NoticeTone = "success") => setNotice(text, tone), [setNotice]);

  const refresh = useCallback(() => {
    api("/desk/refresh", { method: "POST" })
      .then(() => load())
      .catch(fail);
    return { whatsapp: 0, outlook: 0, octopus: 0 };
  }, [load, fail]);

  // A list loaded before access changed stays out of sight once the story list is no longer theirs
  const shownItems = storiesAllowed ? items : NO_ITEMS;

  // Folders and feed entries, as the FTP and RSS pages expect them, from the items themselves
  const folders = useMemo<FtpFolder[]>(
    () =>
      shownItems
        .filter((i) => i.folderId)
        .map((i) => ({
          id: i.id,
          itemId: i.id,
          slug: i.draft.slug,
          locationCode: i.draft.locationCode,
          date: dayOf(i.receivedAt),
          attachmentIds: (raw[i.id]?.media ?? []).filter((m) => m.state === "on_ftp").map((m) => m.id),
          createdAt: i.receivedAt,
        })),
    [shownItems, raw]
  );
  const feed = useMemo<FeedEntry[]>(() => shownItems.filter((i) => i.stage === "published").map((i) => ({ id: i.id, itemId: i.id, folderId: i.id, publishedAt: i.receivedAt, live: true })), [shownItems]);

  const value = useMemo<DeskContextValue>(
    () => ({
      items: shownItems,
      folders,
      feed,
      runs,
      activity: [],
      reviewer,
      role,
      access,
      users,
      reporters,
      live: true,
      notice: notice?.text ?? null,
      noticeTone: notice?.tone ?? "warning",
      noticeId: notice?.id ?? 0,
      dismissNotice: () => setNotice(null),
      setUserRole,
      refresh,
      updateDraft,
      resetSlug,
      generateSlug,
      setReporter: (id, reporterId) => void setReporter(id, reporterId),
      setTags,
      tagChoices,
      eventChoices,
      tagsUi,
      // No AI model behind the backend yet; the sparkles stay hidden
      applyAi: () => {},
      cycleAiHeadline: () => {},
      approve,
      merge: mergeStories,
      unmerge: unmergeStory,
      districtFlags,
      setDistrict,
      districtChoices,
      reject,
      reopen,
      retryDownload,
      renameFolder,
      pushFeedUpdate,
      setFeedLive,
      filters,
      setFilters,
      kindCounts: storiesAllowed ? kindCounts : null,
      districts,
      recheckFootage,
      markRead,
      markUnread,
      setFootage,
      browseFtp,
      searchFootage,
      searchFootageNew,
      createStory,
      announce,
    }),
    [shownItems, folders, feed, runs, reviewer, role, access, users, reporters, notice, setNotice, setUserRole, refresh, updateDraft, resetSlug, generateSlug, setReporter, setTags, tagChoices, eventChoices, tagsUi, approve, mergeStories, unmergeStory, districtFlags, setDistrict, districtChoices, reject, reopen, retryDownload, renameFolder, pushFeedUpdate, setFeedLive, filters, setFilters, kindCounts, storiesAllowed, districts, recheckFootage, setFootage, browseFtp, searchFootage, searchFootageNew, createStory, announce, markRead, markUnread]
  );

  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}
