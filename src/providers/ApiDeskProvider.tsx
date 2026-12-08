"use client";

// The desk on the real backend. Same context as the demo provider, so every screen works unchanged.
//   load:      GET /desk/items?full=true, again whenever the backend's live events say something moved
//   edits:     typed changes are kept here and sent as one PATCH a moment after typing stops
//   decisions: any unsent edit goes first, then approve / reject / reopen
//   access:    each read is asked for only when this person's pages and permissions allow it, so a /reporters- or
//              /access-only login never gets refusals for the story list
import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApproveOutcome, DEFAULT_FILTERS, District, DistrictChoice, DistrictFlags, FeedEntry, FetchRun, FootageSearch, FootageSearchQuery, FtpFolder, FtpListing, InboxFilters, IntakeItem, KindCounts, StoryDraft, TagChoices, TagEdit, TagName, TagSaveResult, EventChoice } from "@/types/desk";
import { ACCESS_CHANGED, api, API_URL, ApiError, isForbidden } from "@/lib/api";
import { ApiDistrict, ApiItem, ApiItemList, ApiReporter, districtNeeded, itemOf, keepDetail, rejectBody, toDistrict, toDistrictFlags, toFootageSearch, toFtpListing, toIntakeItem, toKindCounts } from "@/lib/apiItems";
import { matchesFilters, rangeWindow, toIstIso } from "@/lib/ist";
import { dayOf } from "@/lib/slug";
import { Access, can, canLoadStories, isRole, Role } from "@/lib/rbac";
import { DeskUser } from "@/data/users";
import { DeskContext, DeskContextValue, ReporterOption } from "./deskContext";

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
  const [notice, setNotice] = useState<string | null>(null);
  const [filters, setFilterState] = useState<InboxFilters>(() => ({ ...DEFAULT_FILTERS, range: "today" }));
  const [kindCounts, setKindCounts] = useState<KindCounts | null>(null);
  const [districts, setDistricts] = useState<District[]>([]);
  const filtersRef = useRef(filters);
  /** Only the newest list request may land, so a slow answer for an old filter can't overwrite a new one */
  const loadSeq = useRef(0);
  const versions = useRef(new Map<string, number>());
  const pending = useRef(new Map<string, Pending>());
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
  const fail = useCallback((err: unknown) => setNotice(isForbidden(err) ? ACCESS_CHANGED : err instanceof Error ? err.message : "Something went wrong. Try again."), []);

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

  const merge = useCallback((reply: ApiItem) => {
    const item = keepDetail(reply, rawRef.current[reply.id]);
    versions.current.set(item.id, item.version);
    rawRef.current = { ...rawRef.current, [item.id]: item };
    setRaw(rawRef.current);
    setItems((list) => {
      const next = withLocalEdits(toIntakeItem(item), list.find((i) => i.id === item.id));
      return list.some((i) => i.id === item.id) ? list.map((i) => (i.id === item.id ? next : i)) : [next, ...list];
    });
  }, []);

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
    let page = res.items;
    const seen = new Set(page.map((r) => r.id));
    let last = res.items;
    for (let n = 0; n < 50 && page.length > 0 && last.length >= PAGE; n++) {
      const oldest = page.reduce((m, r) => (r.received_at < m ? r.received_at : m), page[0].received_at);
      const before = new Date(new Date(oldest).getTime() + 1).toISOString();
      last = (await api<ApiItemList>(`/desk/items?${query}&before=${encodeURIComponent(before)}`)).items;
      if (seq !== loadSeq.current) return;
      page = last.filter((r) => !seen.has(r.id));
      page.forEach((r) => seen.add(r.id));
      res.items = res.items.concat(page);
    }
    if (seq !== loadSeq.current) return;
    const counts = toKindCounts(res.kind_counts);
    setKindCounts(counts);
    // An older backend ignores from/to; apply them here too so the time filter still works
    const rows = (counts ? res.items : res.items.filter((r) => matchesFilters({ receivedAt: r.received_at }, current))).map((r) => keepDetail(r, rawRef.current[r.id]));
    rows.forEach((r) => versions.current.set(r.id, r.version));
    rawRef.current = Object.fromEntries(rows.map((r) => [r.id, r]));
    setRaw(rawRef.current);
    const before = new Map(itemsRef.current.map((i) => [i.id, i]));
    setItems(rows.map((r) => withLocalEdits(toIntakeItem(r), before.get(r.id), seq)));
  }, [storiesAllowed, detailAllowed]);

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
    [detailAllowed, merge, load]
  );

  // ─── Editing ───────────────────────────────────────────────────────────────
  /** "ok" (saved, or nothing to save), "stale" when the backend refused it (409: the story is then reloaded), or
   *  "error" when it did not get through (network, 5xx; the notice says so). */
  const save = useCallback(
    async (id: string): Promise<SaveResult> => {
      const entry = pending.current.get(id);
      if (!entry) return "ok";
      if (entry.timer) clearTimeout(entry.timer);
      pending.current.delete(id);
      const body: Record<string, unknown> = { version: versions.current.get(id) };
      for (const [field, value] of Object.entries(entry.patch)) {
        const name = PATCH_FIELD[field as DraftField];
        if (name) body[name] = value;
      }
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
    },
    [merge, fail, reloadOne]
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

  /** The story's district, or "no district" (code null). The reply is the story, which then counts as decided. */
  const setDistrict = useCallback(
    (id: string, code: string | null): Promise<string | null> => queued(id, async () => {
      try {
        await flush(id);
        const res = await api<ApiItem | { item: ApiItem }>(`/desk/items/${id}/district`, { method: "POST", body: { code } });
        merge(itemOf(res));
        return null;
      } catch (err) {
        if (err instanceof ApiError && err.status === 422) return "That district is not on the desk's list. Pick another.";
        if (err instanceof ApiError && err.status === 404) return "The desk cannot set a district yet. The backend needs the update.";
        if (isForbidden(err)) return ACCESS_CHANGED;
        return err instanceof Error ? err.message : "The district was not saved. Try again.";
      }
    }),
    [queued, flush, merge]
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
    (id: string, reason: string, note?: string, tagsConfirmed?: boolean) =>
      void act(id, `/desk/items/${id}/reject`, { ...rejectBody(reason, note), ...(tagsConfirmed ? { tags_confirmed: true } : {}) }),
    [act]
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
    [flush, merge, reloadOne]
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
    [act]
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
      notice,
      dismissNotice: () => setNotice(null),
      setUserRole,
      refresh,
      updateDraft,
      resetSlug,
      setReporter: (id, reporterId) => void setReporter(id, reporterId),
      setTags,
      tagChoices,
      eventChoices,
      tagsUi,
      // No AI model behind the backend yet; the sparkles stay hidden
      applyAi: () => {},
      cycleAiHeadline: () => {},
      approve,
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
    }),
    [shownItems, folders, feed, runs, reviewer, role, access, users, reporters, notice, setUserRole, refresh, updateDraft, resetSlug, setReporter, setTags, tagChoices, eventChoices, tagsUi, approve, districtFlags, setDistrict, districtChoices, reject, reopen, retryDownload, renameFolder, pushFeedUpdate, setFeedLive, filters, setFilters, kindCounts, storiesAllowed, districts, recheckFootage, setFootage, browseFtp, searchFootage, markRead, markUnread]
  );

  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}
