"use client";

import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityEntry, ApproveOutcome, DEFAULT_FILTERS, District, DistrictChoice, DistrictFlags, FeedEntry, FetchRun, FtpFolder, InboxFilters, IntakeItem, isMergedAway, mergeBlock, MergeOutcome, StoryDraft, ThreadMessage } from "@/types/desk";
import { senderKey } from "@/components/inbox/senderGroups";
import { matchesFilters } from "@/lib/ist";
import { buildInitialState, DeskState, INCOMING, toIncomingItem } from "@/data/intakeData";
import { buildSlug, dayOf, LOCATIONS, relocateSlug, slugError, uniqueSlug } from "@/lib/slug";
import { Access, assignableRoles, canManageUser, Role, ROLE_META } from "@/lib/rbac";
import { DeskUser, USERS } from "@/data/users";
import { canChange, EditUserInput, editUserBody, editUserErrors, NewUserInput, newUserBody, newUserErrors, PASSWORD_MIN } from "@/lib/userAdmin";
import { apiEnabled } from "@/lib/api";
import { addNotice, Notice, NoticeTone } from "@/lib/notices";
import { DeskContext, DeskContextValue, RefreshResult, ReporterOption } from "./deskContext";
import { reporterCode } from "@/lib/storyEntry";
import ApiDeskProvider from "./ApiDeskProvider";

export { useDesk } from "./deskContext";
export type { RefreshResult } from "./deskContext";

/** Pause between pipeline steps so the desk can see each one happen */
const STEP_MS = 900;

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Simulated download speed: bigger files take longer. */
const stepFor = (sizeMb: number) => Math.min(100, Math.max(3, Math.round(320 / sizeMb)));

const log = (s: DeskState, text: string, tone: ActivityEntry["tone"] = "info"): DeskState => ({
  ...s,
  activity: [{ id: uid("act"), at: new Date().toISOString(), text, tone }, ...s.activity].slice(0, 60),
});

const patchItem = (s: DeskState, id: string, fn: (item: IntakeItem) => IntakeItem): DeskState => ({
  ...s,
  items: s.items.map((it) => (it.id === id ? fn(it) : it)),
});

// Demo districts for the district picker, with their Hindi names
const DEMO_HI: Record<string, string> = { JPR: "जयपुर", JDH: "जोधपुर", KOT: "कोटा", UDR: "उदयपुर", AJM: "अजमेर", BKN: "बीकानेर", ALW: "अलवर", BHL: "भीलवाड़ा", SKR: "सीकर", BRT: "भरतपुर", SGN: "श्रीगंगानगर", SWM: "सवाई माधोपुर", BMR: "बाड़मेर", BUN: "बूंदी", TNK: "टोंक" };
const DEMO_DISTRICTS: District[] = [...LOCATIONS.filter((l) => l.code !== "DEL"), { code: "BUN", name: "Bundi" }, { code: "TNK", name: "Tonk" }]
  .map((l) => ({ ...l, nameHi: DEMO_HI[l.code] ?? null }))
  .sort((a, b) => a.name.localeCompare(b.name));
/** Both district pieces on, so the demo shows them */
const DEMO_DISTRICT_FLAGS: DistrictFlags = { suggest: true, atApprove: true, noDistrict: false };

/** Sample data: the first WhatsApp story to review gets a suggested district, as the backend would send it */
function withDemoSuggestion(s: DeskState): DeskState {
  const first = s.items.find((i) => i.source === "whatsapp" && i.stage === "new");
  return first ? patchItem(s, first.id, (it) => ({ ...it, districtDecided: false, districtSuggestion: { code: "BUN", name: "Bundi", nameHi: "बूंदी", source: "dateline", reason: "dateline लाखेरी" } })) : s;
}

/** The backend when NEXT_PUBLIC_API_URL is set; otherwise the sample data below. */
export function DeskProvider(props: { reviewer: string; access: Access; children: ReactNode }) {
  return apiEnabled ? <ApiDeskProvider {...props} /> : <DemoDeskProvider {...props} />;
}

function DemoDeskProvider({ reviewer, access, children }: { reviewer: string; access: Access; children: ReactNode }) {
  const role = access.role;
  const [state, setState] = useState<DeskState>(() => withDemoSuggestion(buildInitialState()));
  // Sample data has no kind, district or footage, so only the time filter does anything here
  const [filters, setFilterState] = useState<InboxFilters>(() => ({ ...DEFAULT_FILTERS, range: "today" }));
  const [reporters, setReporters] = useState<ReporterOption[]>([]);
  const setFilters = useCallback((patch: Partial<InboxFilters>) => setFilterState((f) => ({ ...f, ...patch })), []);
  const ensureReporter = useCallback(async (name: string, districtCode: string, subDistrict: string): Promise<ReporterOption> => {
    const clean = name.trim();
    if (!clean) throw new Error("Enter a reporter name.");
    const option = { id: uid("reporter"), name: clean, cityCode: districtCode, subDistrict, slugCode: reporterCode(clean, reporters) };
    setReporters((list) => [...list.filter((r) => r.id !== option.id), option]);
    return option;
  }, [reporters]);
  // A story merged into another one is kept (Un-merge brings it back) but never shown on its own
  const shownItems = useMemo(() => state.items.filter((i) => !isMergedAway(i) && matchesFilters(i, filters)), [state.items, filters]);
  // The signed-in user shows with the role they signed in as
  const [users, setUsers] = useState<DeskUser[]>(() => USERS.map((u) => (u.username === reviewer ? { ...u, role } : u)));
  // The desk notice: on demo data only merge and un-merge results use it (as with the backend, review R6)
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeCount = useRef(0);
  const announce = useCallback((text: string, tone: NoticeTone = "success") => {
    const id = ++noticeCount.current;
    setNotices((list) => addNotice(list, { id, text, tone }));
    return id;
  }, []);
  const dismissNotice = useCallback((id: number) => setNotices((list) => list.filter((one) => one.id !== id)), []);
  const queue = useRef({ whatsapp: INCOMING.filter((s) => s.source === "whatsapp"), outlook: INCOMING.filter((s) => s.source === "outlook") });
  const refreshes = useRef(0);

  // ─── Intake ────────────────────────────────────────────────────────────────
  // In production a background cron pulls WhatsApp, Outlook and the Octopus read
  // status; Refresh just asks for whatever has arrived since the last look.

  /** One inbox check. `deliver` is false for checks that find nothing new. */
  const pullFrom = useCallback((source: "whatsapp" | "outlook", deliver: boolean) => {
    const seed = deliver ? queue.current[source].shift() : undefined;
    const item = seed ? toIncomingItem(seed) : null;
    setState((s) => {
      const run: FetchRun = { id: uid("run"), source, at: new Date().toISOString(), added: item ? 1 : 0, titles: item ? [item.draft.headline] : [] };
      const next = { ...s, runs: [run, ...s.runs].slice(0, 40) };
      if (!item || s.items.some((it) => it.id === item.id)) return next;
      return log({ ...next, items: [item, ...next.items] }, `New ${source === "whatsapp" ? "WhatsApp message" : "email"} from ${item.sender.name}`);
    });
    return item ? 1 : 0;
  }, []);

  const refresh = useCallback((): RefreshResult => {
    // Dummy data: one new message per refresh, alternating sources, until the queue runs out
    const whatsappFirst = refreshes.current++ % 2 === 0;
    let whatsapp = 0;
    let outlook = 0;
    if (whatsappFirst) {
      whatsapp = pullFrom("whatsapp", true);
      outlook = pullFrom("outlook", !whatsapp);
    } else {
      outlook = pullFrom("outlook", true);
      whatsapp = pullFrom("whatsapp", !outlook);
    }

    // Octopus has read everything that was waiting
    const at = new Date().toISOString();
    const octopus = state.feed.filter((e) => e.live && !e.pulledAt).length;
    setState((s) => ({
      ...s,
      runs: [{ id: uid("run"), source: "octopus" as const, at, added: octopus, titles: [] }, ...s.runs].slice(0, 40),
      feed: s.feed.map((e) => (e.live && !e.pulledAt ? { ...e, pulledAt: at } : e)),
    }));

    return { whatsapp, outlook, octopus };
  }, [pullFrom, state.feed]);

  // ─── Access ────────────────────────────────────────────────────────────────
  const setUserRole = useCallback(
    (userId: string, next: Role) => {
      const target = users.find((u) => u.id === userId);
      if (!target || !canManageUser(access, target.role) || !assignableRoles(role).includes(next)) return;
      setUsers((list) => list.map((u) => (u.id === userId ? { ...u, role: next } : u)));
      setState((s) => log(s, `Made ${target.name} ${ROLE_META[next].label.toLowerCase()}`));
    },
    [access, role, users]
  );

  // Demo data: the same rules as the backend, kept in memory only
  const addUser = useCallback(
    async (input: NewUserInput) => {
      const errors = newUserErrors(input, access.assignable, users);
      const first = Object.values(errors)[0];
      if (first) return first;
      const body = newUserBody(input);
      setUsers((list) => [...list, { id: `u-${Date.now()}`, name: body.name, username: body.username, role: body.role, active: true, email: body.email ?? null }]);
      announce(`${body.name} can now sign in as ${body.username}.`);
      return null;
    },
    [access, users, announce]
  );

  const updateUser = useCallback(
    async (userId: string, input: EditUserInput) => {
      const target = users.find((u) => u.id === userId);
      const own = target?.username === reviewer;
      if (!target || (!own && !canChange(access, target, reviewer))) return "You cannot change this person.";
      const first = Object.values(editUserErrors(input, target, own ? [] : access.assignable, users.filter((u) => u.id !== userId)))[0];
      if (first) return first;
      const body = editUserBody(input, target);
      if (!body) return null;
      if (own && "username" in body) return "On demo data your own username stays as it is.";
      setUsers((list) => list.map((u) => (u.id === userId ? { ...u, ...body } : u)));
      announce(`${body.name ?? target.name} is saved.`);
      return null;
    },
    [access, users, reviewer, announce]
  );

  const setUserActive = useCallback(
    async (userId: string, active: boolean) => {
      const target = users.find((u) => u.id === userId);
      if (!target || !canChange(access, target, reviewer)) return "You cannot change this person.";
      setUsers((list) => list.map((u) => (u.id === userId ? { ...u, active } : u)));
      announce(active ? `${target.name} can sign in again.` : `${target.name} is removed and signed out everywhere.`);
      return null;
    },
    [access, users, reviewer, announce]
  );

  const resetUserPassword = useCallback(
    async (userId: string, password: string, current?: string) => {
      const target = users.find((u) => u.id === userId);
      if (!target || (target.username !== reviewer && !canManageUser(access, target.role))) return "You cannot change this person.";
      if (password.length < PASSWORD_MIN) return `At least ${PASSWORD_MIN} characters.`;
      if (target.username === reviewer && !current) return "Type your current password.";
      announce(target.username === reviewer ? "Your password is changed. You stay signed in here; your other devices are signed out." : `${target.name}'s password is changed. They are signed out and sign in with the new one.`);
      return null;
    },
    [access, users, reviewer, announce]
  );

  // WhatsApp media downloads
  const downloading = state.items.some((it) => it.attachments.some((a) => a.state === "downloading"));
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => {
      setState((s) => ({
        ...s,
        items: s.items.map((it) =>
          it.attachments.some((a) => a.state === "downloading")
            ? {
                ...it,
                attachments: it.attachments.map((a) => {
                  if (a.state !== "downloading") return a;
                  const progress = Math.min(100, a.progress + stepFor(a.sizeMb));
                  return { ...a, progress, state: progress >= 100 ? "downloaded" : "downloading" };
                }),
              }
            : it
        ),
      }));
    }, 1000);
    return () => clearInterval(timer);
  }, [downloading]);

  const retryDownload = useCallback((itemId: string, attachmentId: string) => {
    setState((s) =>
      patchItem(s, itemId, (it) => ({
        ...it,
        attachments: it.attachments.map((a) => (a.id === attachmentId ? { ...a, state: "downloading", progress: 0 } : a)),
      }))
    );
  }, []);

  // ─── Editing ───────────────────────────────────────────────────────────────
  const updateDraft = useCallback((id: string, patch: Partial<StoryDraft>) => {
    setState((s) =>
      patchItem(s, id, (it) => {
        const draft = { ...it.draft, ...patch };
        if (patch.slug !== undefined) draft.slugEdited = true;
        if (patch.locationCode && patch.locationCode !== it.draft.locationCode && patch.slug === undefined) {
          draft.slug = draft.slugEdited ? relocateSlug(draft.slug, it.draft.locationCode, patch.locationCode) : buildSlug(patch.locationCode, it.ai.keywords);
        }
        return { ...it, draft };
      })
    );
  }, []);

  const resetSlug = useCallback((id: string) => {
    setState((s) => patchItem(s, id, (it) => ({ ...it, draft: { ...it.draft, slug: buildSlug(it.draft.locationCode, it.ai.keywords), slugEdited: false } })));
  }, []);

  const generateSlug = useCallback(() => undefined, []); // demo data: slugs are built from the demo story's keywords

  const applyAi = useCallback((id: string, part: "headline" | "body" | "all") => {
    setState((s) =>
      patchItem(s, id, (it) => {
        const headline = it.ai.headlines[it.aiHeadlineIndex];
        if (part === "headline") return { ...it, draft: { ...it.draft, headline } };
        if (part === "body") return { ...it, draft: { ...it.draft, body: it.ai.body } };
        return {
          ...it,
          draft: {
            ...it.draft,
            headline,
            body: it.ai.body,
            category: it.ai.category,
            locationCode: it.ai.locationCode,
            priority: it.ai.priority,
            slug: buildSlug(it.ai.locationCode, it.ai.keywords),
            slugEdited: false,
          },
        };
      })
    );
  }, []);

  const cycleAiHeadline = useCallback((id: string) => {
    setState((s) => patchItem(s, id, (it) => ({ ...it, aiHeadlineIndex: (it.aiHeadlineIndex + 1) % it.ai.headlines.length })));
  }, []);

  // ─── Decisions ─────────────────────────────────────────────────────────────
  /** Set the district, or "no district" (null), in memory */
  const setDistrict = useCallback(async (id: string, code: string | null): Promise<string | null> => {
    const district = code === null ? null : DEMO_DISTRICTS.find((d) => d.code === code);
    if (district === undefined) return "That district is not on the desk's list. Pick another.";
    setState((s) => patchItem(s, id, (it) => ({ ...it, district, districtDecided: true, districtSuggestion: null })));
    return null;
  }, []);

  // The latest items for approve, so an approve right after "Use" sees the district just set
  const itemsNow = useRef(state.items);
  /** Each merge target's stories as they were before the merge, for Un-merge */
  const beforeMerge = useRef(new Map<string, IntakeItem[]>());
  useEffect(() => {
    itemsNow.current = state.items;
  }, [state.items]);

  const approve = useCallback(
    async (id: string, choice?: DistrictChoice): Promise<ApproveOutcome> => {
      const before = itemsNow.current.find((i) => i.id === id);
      // As the backend does: "no district" on a story that already has one is refused (422)
      if (choice && "noDistrict" in choice && before?.district) return { status: "failed" };
      if (choice) await setDistrict(id, "noDistrict" in choice ? null : choice.code);
      // As the backend does with the switch on: no district and none given is refused, with the suggestion
      else if (before && !before.district && !before.districtDecided) {
        return { status: "district_needed", message: "Pick a district for this story.", suggestion: before.districtSuggestion ?? null };
      }
      setState((s) => log(patchItem(s, id, (it) => ({ ...it, stage: "filing", reviewedBy: reviewer, rejectReason: undefined })), `Approved “${s.items.find((i) => i.id === id)?.draft.headline}”`, "success"));

      // Step 1: create the FTP folder and copy the downloaded media into it
      setTimeout(() => {
        setState((s) => {
          const item = s.items.find((it) => it.id === id);
          if (!item || item.stage !== "filing") return s;
          const date = dayOf(item.receivedAt);
          const taken = s.folders.filter((f) => f.date === date && f.locationCode === item.draft.locationCode).map((f) => f.slug);
          const slug = uniqueSlug(item.draft.slug, taken);
          const folder: FtpFolder = {
            id: uid("fld"),
            itemId: id,
            slug,
            locationCode: item.draft.locationCode,
            date,
            attachmentIds: item.attachments.filter((a) => a.state === "downloaded").map((a) => a.id),
            createdAt: new Date().toISOString(),
          };
          const next = patchItem({ ...s, folders: [folder, ...s.folders] }, id, (it) => ({ ...it, stage: "filed", folderId: folder.id, draft: { ...it.draft, slug } }));
          return log(next, slug === item.draft.slug ? `Created FTP folder ${slug}` : `Created FTP folder ${slug} (${item.draft.slug} was taken)`);
        });
      }, STEP_MS);

      // Step 2: add the story to the RSS feed Octopus reads
      setTimeout(() => {
        setState((s) => {
          const item = s.items.find((it) => it.id === id);
          if (!item || item.stage !== "filed" || !item.folderId) return s;
          const entry: FeedEntry = { id: uid("rss"), itemId: id, folderId: item.folderId, publishedAt: new Date().toISOString(), live: true };
          const next = patchItem({ ...s, feed: [entry, ...s.feed.filter((e) => e.itemId !== id)] }, id, (it) => ({ ...it, stage: "published" }));
          return log(next, `Added ${item.draft.slug} to the RSS feed`, "success");
        });
      }, STEP_MS * 2);
      return { status: "done" };
    },
    [reviewer, setDistrict]
  );

  const reject = useCallback(
    async (id: string, reason: string, note?: string): Promise<boolean> => {
      const why = note ? `${reason}: ${note}` : reason;
      // As the backend does: rejecting a merge target un-merges it first, so the stories it held go back to review
      const originals = beforeMerge.current.get(id);
      beforeMerge.current.delete(id);
      const back = new Map((originals ?? []).map((it) => [it.id, it]));
      setState((s) =>
        log(
          patchItem({ ...s, items: s.items.map((it) => back.get(it.id) ?? it) }, id, (it) => ({ ...it, stage: "rejected", rejectReason: why, reviewedBy: reviewer })),
          `Rejected “${s.items.find((i) => i.id === id)?.draft.headline}”: ${why}`,
          "error"
        )
      );
      return true;
    },
    [reviewer]
  );

  // ─── Merge (module B), in memory as the backend does it ────────────────────

  const report = useCallback((outcome: MergeOutcome): MergeOutcome => {
    announce(outcome.message, outcome.ok ? "success" : "warning");
    return outcome;
  }, [announce]);

  const mergeOnce = useCallback(async (ids: string[]): Promise<MergeOutcome> => {
    const unique = [...new Set(ids)];
    const picked = unique.map((id) => itemsNow.current.find((i) => i.id === id)).filter((i): i is IntakeItem => !!i);
    if (picked.length < 2) return { ok: false, message: "Tick at least two stories to merge." };
    if (new Set(picked.map(senderKey)).size > 1) return { ok: false, message: "Only stories from the same sender can be merged." };
    const blocked = picked.find((i) => mergeBlock(i));
    if (blocked) return { ok: false, message: `“${blocked.draft.slug || blocked.draft.headline}” ${mergeBlock(blocked)}.` };

    // The earliest story is kept; the others' messages and files move into it, texts joined in time order
    const sorted = [...picked].sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
    const [target, ...rest] = sorted;
    const messagesOf = (it: IntakeItem): ThreadMessage[] =>
      it.messages?.length ? it.messages : [{ id: `${it.id}-msg`, source: it.source, senderContact: it.sender.contact, text: it.rawText, bodyText: it.rawText, receivedAt: it.receivedAt }];
    const merged: IntakeItem = {
      ...target,
      messages: sorted.flatMap(messagesOf).sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime()),
      // A file without a message sits under its own story's first message, not the target's
      attachments: sorted.flatMap((it) => it.attachments.map((a) => ({ ...a, messageId: a.messageId ?? messagesOf(it)[0].id }))),
      rawText: sorted.map((it) => it.rawText).filter(Boolean).join("\n\n"),
      draft: { ...target.draft, body: sorted.map((it) => it.draft.body).filter((b) => b.trim()).join("\n\n") },
      unreadCount: sorted.reduce((n, it) => n + (it.unreadCount ?? 0), 0),
      mergedFrom: [...(target.mergedFrom ?? []), ...rest.map((it) => it.id)],
      mergedCount: (target.mergedFrom?.length ?? 0) + rest.length,
      // Listed at its newest piece, as the backend's list_at
      listAt: sorted.map((it) => it.listAt || it.receivedAt).reduce((m, t) => (new Date(t).getTime() > new Date(m).getTime() ? t : m)),
    };
    const prior = beforeMerge.current.get(target.id) ?? [target];
    beforeMerge.current.set(target.id, [...prior, ...rest]);
    const gone = new Set(rest.map((it) => it.id));
    setState((s) =>
      log(
        { ...s, items: s.items.map((it) => (it.id === target.id ? merged : gone.has(it.id) ? { ...it, reviewState: "merged", mergedInto: target.id } : it)) },
        `Merged ${picked.length} stories from ${target.sender.name} into ${target.draft.slug || "one story"}`
      )
    );
    return { ok: true, message: `${picked.length} stories merged into one.`, targetId: target.id };
  }, []);
  const merge = useCallback((ids: string[]) => mergeOnce(ids).then(report), [mergeOnce, report]);

  const unmergeOnce = useCallback(async (id: string): Promise<MergeOutcome> => {
    const target = itemsNow.current.find((i) => i.id === id);
    const originals = beforeMerge.current.get(id);
    if (!target || !originals || !target.mergedFrom?.length) return { ok: false, message: "This story is not a merge." };
    if (target.stage !== "new") return { ok: false, message: "Only a story still to review can be un-merged." };
    beforeMerge.current.delete(id);
    const back = new Map(originals.map((it) => [it.id, it]));
    setState((s) => log({ ...s, items: s.items.map((it) => back.get(it.id) ?? it) }, `Un-merged ${target.draft.slug || "a story"} into ${originals.length} stories`));
    return { ok: true, message: `Un-merged: ${originals.length} separate stories again.` };
  }, []);
  const unmerge = useCallback((id: string) => unmergeOnce(id).then(report), [unmergeOnce, report]);

  const reopen = useCallback((id: string) => {
    setState((s) => log(patchItem(s, id, (it) => ({ ...it, stage: "new", rejectReason: undefined })), `Moved “${s.items.find((i) => i.id === id)?.draft.headline}” back to review`));
  }, []);

  // ─── FTP + feed ────────────────────────────────────────────────────────────
  const renameFolder = useCallback(
    (folderId: string, rawSlug: string, locationCode: string) => {
      const folder = state.folders.find((f) => f.id === folderId);
      if (!folder) return "Folder not found.";
      const error = slugError(rawSlug, locationCode);
      if (error) return error;
      const clash = state.folders.some((f) => f.id !== folderId && f.date === folder.date && f.locationCode === locationCode && f.slug === rawSlug);
      if (clash) return `${rawSlug} already exists in ${locationCode} for ${folder.date}.`;

      setState((s) => {
        const at = new Date().toISOString();
        let next: DeskState = {
          ...s,
          folders: s.folders.map((f) => (f.id === folderId ? { ...f, slug: rawSlug, locationCode, updatedAt: at } : f)),
          feed: s.feed.map((e) => (e.folderId === folderId ? { ...e, updatedAt: at, pulledAt: undefined } : e)),
        };
        next = patchItem(next, folder.itemId, (it) => ({ ...it, draft: { ...it.draft, slug: rawSlug, locationCode, slugEdited: true } }));
        const moved = locationCode !== folder.locationCode;
        const renamed = rawSlug !== folder.slug;
        const what = renamed && moved ? `Renamed ${folder.slug} to ${rawSlug} and moved it to ${locationCode}` : moved ? `Moved ${rawSlug} to ${locationCode}` : `Renamed ${folder.slug} to ${rawSlug}`;
        return log(next, what);
      });
      return null;
    },
    [state.folders]
  );

  const pushFeedUpdate = useCallback((itemId: string) => {
    setState((s) => {
      const at = new Date().toISOString();
      const item = s.items.find((it) => it.id === itemId);
      return log({ ...s, feed: s.feed.map((e) => (e.itemId === itemId ? { ...e, updatedAt: at, pulledAt: undefined, live: true } : e)) }, `Updated ${item?.draft.slug} in the RSS feed`);
    });
  }, []);

  const setFeedLive = useCallback((entryId: string, live: boolean) => {
    setState((s) => {
      const entry = s.feed.find((e) => e.id === entryId);
      const slug = s.folders.find((f) => f.id === entry?.folderId)?.slug;
      return log({ ...s, feed: s.feed.map((e) => (e.id === entryId ? { ...e, live, pulledAt: undefined, updatedAt: new Date().toISOString() } : e)) }, live ? `Put ${slug} back in the RSS feed` : `Took ${slug} out of the RSS feed`);
    });
  }, []);

  // Read / unread, in memory only
  const markRead = useCallback((id: string) => setState((s) => patchItem(s, id, (it) => (it.unreadCount ? { ...it, unreadCount: 0 } : it))), []);
  const markUnread = useCallback((id: string) => setState((s) => patchItem(s, id, (it) => ({ ...it, unreadCount: Math.max(1, it.unreadCount ?? 0) }))), []);

  const value = useMemo<DeskContextValue>(
    () => ({
      ...state,
      items: shownItems,
      reviewer,
      role,
      access,
      users,
      reporters,
      live: false,
      notices,
      dismissNotice,
      setReporter: () => {},
      setTags: () => Promise.resolve({ error: "Story tags need the backend.", stale: false }),
      tagsUi: false,
      tagChoices: () => Promise.resolve(null),
      eventChoices: () => Promise.resolve(null),
      setUserRole,
      addUser,
      updateUser,
      setUserActive,
      resetUserPassword,
      refresh,
      updateDraft,
      ensureReporter,
      saveSender: async () => "Saving a reporter needs the backend.",
      leaveOut: async () => "This needs the backend.",
      leaveOutFootage: async () => "This needs the backend.",
      readStory: async (id) => {
        const item = itemsNow.current.find((i) => i.id === id);
        if (!item) throw new Error("This story is no longer in the list.");
        return { item, version: 1 };
      },
      saveStory: async (id, version, patch, extra) => {
        const item = itemsNow.current.find((i) => i.id === id);
        if (!item) throw new Error("This story is no longer in the list.");
        const next = { ...item, draft: { ...item.draft, ...patch, ...(patch.slug !== undefined ? { slugEdited: true } : {}) }, ...(extra?.reporterId ? { reporterId: extra.reporterId } : {}) };
        itemsNow.current = itemsNow.current.map((i) => i.id === id ? next : i);
        setState((s) => patchItem(s, id, () => next));
        return { item: next, version };
      },
      resetSlug,
      generateSlug,
      applyAi,
      cycleAiHeadline,
      approve,
      merge,
      unmerge,
      districtFlags: DEMO_DISTRICT_FLAGS,
      setDistrict,
      districtChoices: () => Promise.resolve(DEMO_DISTRICTS),
      reject,
      reopen,
      retryDownload,
      renameFolder,
      pushFeedUpdate,
      setFeedLive,
      filters,
      setFilters,
      kindCounts: null,
      districts: [],
      recheckFootage: async () => {},
      toReview: null,
      setFootage: async () => "The FTP needs the backend.",
      browseFtp: () => Promise.reject(new Error("The FTP needs the backend.")),
      searchFootage: () => Promise.reject(new Error("The FTP needs the backend.")),
      createStory: async () => ({ ok: false, error: "Creating a story needs the backend." }),
      cameraLook: () => Promise.reject(new Error("The camera drive needs the backend.")),
      cameraVideos: () => Promise.reject(new Error("The camera drive needs the backend.")),
      setCamera: async () => "The camera drive needs the backend.",
      hasCamera: false,
      cameraVideosNew: () => Promise.reject(new Error("The camera drive needs the backend.")),
      footageOf: () => Promise.reject(new Error("The FTP needs the backend.")),
      searchFootageNew: () => Promise.reject(new Error("The FTP needs the backend.")),
      announce,
      markRead,
      markUnread,
    }),
    [state, shownItems, notices, dismissNotice, announce, filters, setFilters, reporters, ensureReporter, reviewer, role, access, users, setUserRole, addUser, updateUser, setUserActive, resetUserPassword, refresh, updateDraft, resetSlug, generateSlug, applyAi, cycleAiHeadline, approve, merge, unmerge, setDistrict, reject, reopen, retryDownload, renameFolder, pushFeedUpdate, setFeedLive, markRead, markUnread]
  );

  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}
