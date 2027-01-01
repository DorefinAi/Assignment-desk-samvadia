// Live people: who is on the desk and what they have open. Only sums and wording here, so it can be tested without a
// browser; lib/liveClient.ts talks to Samvadia and components/live draws it.

export type LiveMode = "view" | "work";
export type LiveAction = "open_chat" | "add_story" | "edit_story" | "generate_slug" | "pick_folder" | "attach_files" | "send" | "reject" | "search";

/** One browser tab, as the `presence` event sends it */
export interface PresenceTab {
  client_id: string;
  user_id: string;
  name: string;
  role: string;
  page?: string | null;
  item_id: string | null;
  chat_key: string | null;
  mode: LiveMode;
  hidden: boolean;
}

export interface LiveRegion { name: string; x: number; y: number; w: number; h: number }
export interface LiveScreen { w: number; h: number; regions: LiveRegion[] }
/** The message, story or row under a cursor, and where in it (shares). Every desk finds the same one on its own screen,
 *  so the cursor is right whatever the window size, filters or scroll */
export interface LiveAnchor { id: string; x: number; y: number }
export interface PathPoint { t: number; x: number; y: number }

/** One browser tab, as the `activity` event sends it to the Live page. Its cursor is kept apart (see Track) */
export interface ActivityTab {
  client_id: string;
  user_id: string;
  name: string;
  role: string;
  page: string | null;
  item_id: string | null;
  mode: LiveMode;
  hidden: boolean;
  since: string | null;
  action: string | null;
  action_at: string | null;
  screen: LiveScreen | null;
  chat_key: string | null;
}

/** One person, however many tabs they have */
export interface LivePerson {
  user_id: string;
  name: string;
  role: string;
  /** Every tab of theirs is in the background */
  hidden: boolean;
}

// ─── Who is here ─────────────────────────────────────────────────────────────

const byName = (a: { name: string; user_id: string }, b: { name: string; user_id: string }) => a.name.localeCompare(b.name) || a.user_id.localeCompare(b.user_id);

/** The user behind this tab. Unknown until Samvadia lists the tab: nobody is shown before that, or the desk would see
 *  its own second tab as a colleague */
export const userOf = (tabs: readonly PresenceTab[], clientId: string): string | null => tabs.find((t) => t.client_id === clientId)?.user_id ?? null;

/** The others, one per person, by name */
export function groupPeople(tabs: readonly PresenceTab[], me: string | null): LivePerson[] {
  if (!me) return [];
  const people = new Map<string, LivePerson>();
  for (const tab of tabs) {
    if (tab.user_id === me) continue;
    const had = people.get(tab.user_id);
    if (had) had.hidden = had.hidden && tab.hidden;
    else people.set(tab.user_id, { user_id: tab.user_id, name: tab.name || "Someone", role: tab.role, hidden: tab.hidden });
  }
  return [...people.values()].sort(byName);
}

/** The first `max` people, and how many are left for "+N" */
export const stackOf = (people: readonly LivePerson[], max: number) => ({ shown: people.slice(0, max), rest: people.slice(max) });

export const onDeskText = (person: LivePerson) => `${person.name} is on the desk${person.hidden ? ", in another window" : ""}`;

// ─── Who has a chat or a story open ──────────────────────────────────────────

export interface Holder { user_id: string; name: string; work: boolean; hidden: boolean }
export interface LiveIndex { byChat: ReadonlyMap<string, Holder[]>; byItem: ReadonlyMap<string, Holder[]> }
export const NOBODY: LiveIndex = { byChat: new Map(), byItem: new Map() };

const chatKeys = new Map<string, string>();
/** The desk's own chat key can hold a phone number or an address, so a short hash of it is sent and compared instead:
 *  the same on every desk. Only 24 bits, on purpose: hundreds of phone numbers share each one, so it does not lead back to one.
 *  Not crypto.subtle: that needs a secure page, and the office network may open the desk without one */
export function chatKeyOf(key: string | null): string | null {
  if (!key) return null;
  let made = chatKeys.get(key);
  if (!made) {
    let h = 0x811c9dc5;
    for (let n = 0; n < key.length; n++) h = Math.imul(h ^ key.charCodeAt(n), 0x01000193);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    made = `c${((h ^ (h >>> 16)) & 0xffffff).toString(16).padStart(6, "0")}`;
    chatKeys.set(key, made);
  }
  return made;
}

/** Looked up by every row of the list, so it is made once per event */
export function indexPeople(tabs: readonly PresenceTab[], me: string | null): LiveIndex {
  if (!me) return NOBODY;
  const byChat = new Map<string, Holder[]>();
  const byItem = new Map<string, Holder[]>();
  const add = (map: Map<string, Holder[]>, key: string, holder: Holder) => {
    const list = map.get(key);
    if (list) list.push(holder);
    else map.set(key, [holder]);
  };
  for (const tab of tabs) {
    if (tab.user_id === me) continue;
    const who = { user_id: tab.user_id, name: tab.name || "Someone", hidden: tab.hidden };
    // The mode is about the story: with one chat open and a story of another in New story, that chat is only open
    if (tab.chat_key) add(byChat, tab.chat_key, { ...who, work: false });
    if (tab.item_id) add(byItem, tab.item_id, { ...who, work: tab.mode === "work" });
  }
  return { byChat, byItem };
}

/** Who has this chat or any of these stories open: one entry per person, those working on it first */
export function holdersOf(index: LiveIndex, chatKey: string | null, itemIds: readonly string[]): Holder[] {
  const found = new Map<string, Holder>();
  const take = (list: Holder[] | undefined) => {
    for (const h of list ?? []) {
      const had = found.get(h.user_id);
      found.set(h.user_id, had ? { ...had, work: had.work || h.work, hidden: had.hidden && h.hidden } : h);
    }
  };
  const key = chatKeyOf(chatKey);
  if (key) take(index.byChat.get(key));
  if (index.byItem.size) for (const id of itemIds) take(index.byItem.get(id));
  return [...found.values()].sort((a, b) => Number(b.work) - Number(a.work) || byName(a, b));
}

/** "Priya", "Priya and Rahul", "Asha, Priya and Rahul" */
export const namesText = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What the badge says on hover: "Priya is working on this. Rahul has this open" */
export function badgeText(holders: readonly Holder[]): string {
  const work = holders.filter((h) => h.work).map((h) => h.name);
  const view = holders.filter((h) => !h.work).map((h) => h.name);
  return [
    work.length ? `${namesText(work)} ${work.length > 1 ? "are" : "is"} working on this` : "",
    view.length ? `${namesText(view)} ${view.length > 1 ? "have" : "has"} this open` : "",
  ].filter(Boolean).join(". ") + (holders.length && holders.every((h) => h.hidden) ? ", in another window" : "");
}

/** The line in New story; "" when nobody else works on it */
export function alsoWorkingText(holders: readonly Holder[]): string {
  const names = holders.filter((h) => h.work).map((h) => h.name);
  return names.length ? `${namesText(names)} ${names.length > 1 ? "are" : "is"} also working on this story.` : "";
}

// ─── The Live page ───────────────────────────────────────────────────────────

export type ActivityTabs = ReadonlyMap<string, ActivityTab>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const textOrNull = (value: unknown) => (typeof value === "string" && value ? value : null);
const share = (value: unknown) => Math.max(0, Math.min(1, Number(value) || 0));

function screenOf(value: unknown): LiveScreen | null {
  if (!isObject(value) || !(Number(value.w) > 0) || !(Number(value.h) > 0)) return null;
  const regions = (Array.isArray(value.regions) ? value.regions : []).filter(isObject)
    .map((r) => ({ name: String(r.name ?? ""), x: share(r.x), y: share(r.y), w: share(r.w), h: share(r.h) }));
  return { w: Number(value.w), h: Number(value.h), regions };
}

const pointsOf = (value: unknown): PathPoint[] => (Array.isArray(value) ? value : []).filter(isObject)
  .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  .map((p) => ({ t: Math.max(0, Number(p.t) || 0), x: share(p.x), y: share(p.y) }));

function anchorOf(value: unknown): LiveAnchor | null {
  return isObject(value) && typeof value.id === "string" ? { id: value.id, x: share(value.x), y: share(value.y) } : null;
}

/** The keys of a message that a card shows; the ones it does not have are left out */
function fieldsOf(raw: Record<string, unknown>): Partial<ActivityTab> {
  const out: Partial<ActivityTab> = {};
  if ("user_id" in raw) out.user_id = String(raw.user_id);
  if ("name" in raw) out.name = textOrNull(raw.name) ?? "Someone";
  if ("role" in raw) out.role = String(raw.role ?? "");
  if ("page" in raw) out.page = textOrNull(raw.page);
  if ("item_id" in raw) out.item_id = textOrNull(raw.item_id);
  if ("mode" in raw) out.mode = raw.mode === "work" ? "work" : "view";
  if ("hidden" in raw) out.hidden = raw.hidden === true;
  if ("since" in raw) out.since = textOrNull(raw.since);
  if ("action" in raw) out.action = textOrNull(raw.action);
  if ("action_at" in raw) out.action_at = textOrNull(raw.action_at);
  if ("screen" in raw) out.screen = screenOf(raw.screen);
  return out;
}

const EMPTY_TAB: Omit<ActivityTab, "client_id" | "user_id"> = { name: "Someone", role: "", page: null, item_id: null, mode: "view", hidden: false, since: null, action: null, action_at: null, screen: null, chat_key: null };

export interface ActivityStep {
  /** The same map when nothing a card shows has changed */
  tabs: ActivityTabs;
  /** Cursor paths to play, by tab */
  paths: { client_id: string; path: PathPoint[] }[];
  /** The row each cursor is on now, null for none; only the tabs whose row changed */
  anchors: { client_id: string; anchor: LiveAnchor | null }[];
  /** The tab somebody has just used, so their card shows that one */
  used: string | null;
  /** The whole picture: tabs not in it are gone */
  full: boolean;
}

/** The latest presence list on top of what is known. A tab not in it has left; one only it knows gets a card with what it
 *  says (name, role, story) until activity says more. So the Live page has everybody whatever it missed: the server
 *  sends the full picture only when a person starts to watch, not to their second window or on a quick return */
export function withPresence(tabs: ActivityTabs, presence: readonly PresenceTab[]): ActivityTabs {
  let same = tabs.size === presence.length;
  const next = new Map<string, ActivityTab>();
  for (const { client_id, user_id, name, role, page, item_id, chat_key, mode, hidden } of presence) {
    const had = tabs.get(client_id);
    const now = { client_id, user_id, name: name || "Someone", role, page: page === undefined ? had?.page ?? null : page, item_id: item_id ?? null, chat_key: chat_key ?? null, mode, hidden };
    if (had && (Object.keys(now) as (keyof typeof now)[]).every((key) => had[key] === now[key])) next.set(client_id, had);
    else {
      next.set(client_id, { ...EMPTY_TAB, ...had, ...now });
      same = false;
    }
  }
  return same ? tabs : next;
}

/** One `activity` message on top of what is known. A change for a tab not heard of yet is kept without a card until
 *  presence says whose it is */
export function applyActivity(tabs: ActivityTabs, message: unknown): ActivityStep {
  const same: ActivityStep = { tabs, paths: [], anchors: [], used: null, full: false };
  if (!isObject(message)) return same;
  if (Array.isArray(message.people)) {
    const next = new Map<string, ActivityTab>();
    const paths: ActivityStep["paths"] = [];
    const anchors: ActivityStep["anchors"] = [];
    for (const raw of message.people.filter(isObject)) {
      const id = textOrNull(raw.client_id);
      if (!id || !raw.user_id) continue;
      // The open chat comes with presence only: a full picture must not forget it
      next.set(id, { ...EMPTY_TAB, user_id: "", chat_key: tabs.get(id)?.chat_key ?? null, ...fieldsOf(raw), client_id: id });
      const path = pointsOf([raw.cursor]);
      if (path.length) paths.push({ client_id: id, path });
      anchors.push({ client_id: id, anchor: anchorOf(raw.anchor) });
    }
    return { tabs: next, paths, anchors, used: null, full: true };
  }
  const id = textOrNull(message.client_id);
  if (!id) return same;
  const had = tabs.get(id);
  if (message.gone === true) {
    if (!had) return same;
    const next = new Map(tabs);
    next.delete(id);
    return { ...same, tabs: next };
  }
  const fields = fieldsOf(message);
  // In a change, null is "no news": the last one stays
  for (const key of ["action", "action_at", "screen"] as const) if (fields[key] === null) delete fields[key];
  const moved = pointsOf(message.cursor_path);
  const path = moved.length ? moved : pointsOf([message.cursor]);
  const was = had ?? { ...EMPTY_TAB, client_id: id, user_id: "" };
  const changed = !had || (Object.keys(fields) as (keyof ActivityTab)[]).some((key) => (key === "screen" ? JSON.stringify(fields.screen) !== JSON.stringify(was.screen) : fields[key] !== was[key]));
  const used = moved.length > 0 || ["action_at", "page", "item_id"].some((key) => key in message);
  return { tabs: changed ? new Map(tabs).set(id, { ...was, ...fields }) : tabs, paths: path.length ? [{ client_id: id, path }] : [], anchors: "anchor" in message ? [{ client_id: id, anchor: anchorOf(message.anchor) }] : [], used: used ? id : null, full: false };
}

/** One card per person. Of several tabs: the one just used, else one on screen, else the newest */
export function cardsOf(tabs: ActivityTabs, me: string | null, usedBy: ReadonlyMap<string, string>): ActivityTab[] {
  const best = new Map<string, ActivityTab>();
  const at = (tab: ActivityTab) => Date.parse(tab.action_at ?? tab.since ?? "") || 0;
  for (const tab of tabs.values()) {
    if (!tab.user_id || tab.user_id === me) continue;
    const had = best.get(tab.user_id);
    const front = usedBy.get(tab.user_id);
    const better = !had || (tab.hidden !== had.hidden ? !tab.hidden : tab.client_id === front || (had.client_id !== front && at(tab) > at(had)));
    if (better) best.set(tab.user_id, tab);
  }
  return [...best.values()].sort(byName);
}

const ACTION_TEXT: Record<LiveAction, string> = {
  open_chat: "Opened a chat",
  add_story: "Added a message to New story",
  edit_story: "Edited the story",
  generate_slug: "Pressed Generate",
  pick_folder: "Picked a folder",
  attach_files: "Attached files",
  send: "Pressed Send to Octopus",
  reject: "Rejected a story",
  search: "Searched",
};

/** "just now", "20 s ago", "3 min ago", "2 hr ago" */
export function ago(iso: string | null, now: number): string {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at)) return "";
  const s = Math.max(0, Math.round((now - at) / 1000)); // the server's clock may be a little ahead
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} hr ago`;
}

/** "Edited the story, 3 min ago"; "" before the first action */
export function actionText(action: string | null, at: string | null, now: number): string {
  const text = action ? ACTION_TEXT[action as LiveAction] : undefined;
  return text ? [text, ago(at, now)].filter(Boolean).join(", ") : "";
}

// ─── The others' cursors on the desk itself ──────────────────────────────────

/** What this tab has open, to compare with theirs */
export interface LiveSelf { page: string | null; chat_key: string | null; item_id: string | null; mode: LiveMode }
/** Where a cursor rests, kept apart from the tab: a moving cursor redraws no card */
export interface LiveSpot { cursor: { x: number; y: number } | null; anchor: LiveAnchor | null }
export interface LivePlace { anchor: LiveAnchor | null; region: { name: string; x: number; y: number } | null }

/** Where somebody's cursor belongs on this desk; null when they look at something that is not on this screen. On a
 *  row or story: that one. Between them: the same part of the page, and for a chat or New story only with the same open */
export function placeOf(tab: ActivityTab, spot: LiveSpot, self: LiveSelf): LivePlace | null {
  if (tab.hidden || !tab.page || tab.page !== self.page || !spot.cursor) return null;
  if (spot.anchor) return { anchor: spot.anchor, region: null };
  const { x, y } = spot.cursor;
  const inside = (tab.screen?.regions ?? []).filter((r) => r.w > 0 && r.h > 0 && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  const region = inside.sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (!region) return null;
  if (region.name === "chat" && (!tab.chat_key || tab.chat_key !== self.chat_key)) return null;
  if (region.name === "new-story" && !(tab.item_id && tab.item_id === self.item_id && tab.mode === "work" && self.mode === "work")) return null;
  return { anchor: null, region: { name: region.name, x: (x - region.x) / region.w, y: (y - region.y) / region.h } };
}

/** White text reads on each. None is the purple of a story in New story */
const PERSON_COLOURS = ["#1967D2", "#00796B", "#B93D0B", "#C2185B", "#3949AB", "#795548", "#00695C", "#6B6A12"];

/** A colour per person, two people never the same while there are enough: by id, a taken one moves on to the next */
export function personColours(ids: readonly string[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  const used = new Set<number>();
  for (const id of [...new Set(ids)].sort()) {
    let n = 0;
    for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % PERSON_COLOURS.length;
    for (let k = 0; k < PERSON_COLOURS.length && used.has(n); k++) n = (n + 1) % PERSON_COLOURS.length;
    used.add(n);
    out.set(id, PERSON_COLOURS[n]);
  }
  return out;
}

// ─── The cursor ──────────────────────────────────────────────────────────────

export interface CursorPoint { at: number; x: number; y: number }
/** Where a cursor is going, on this page's own clock */
export type Track = readonly CursorPoint[];

/** From where the cursor rests to the start of a new path */
const GLIDE_MS = 150;
/** Between two paths that follow each other */
const JOIN_MS = 20;
/** This far behind, the next path plays faster; further behind, what is left is skipped */
const HURRY_MS = 400;
const LATE_MS = 1500;

export function cursorAt(track: Track, now: number): { x: number; y: number } | null {
  if (!track.length) return null;
  const next = track.findIndex((p) => p.at > now);
  const { x, y } = track[next < 0 ? track.length - 1 : Math.max(0, next - 1)];
  if (next <= 0) return { x, y };
  const a = track[next - 1];
  const b = track[next];
  const part = (now - a.at) / (b.at - a.at);
  return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
}

export const isPlaying = (track: Track, now: number) => track.length > 0 && track[track.length - 1].at > now;

/** A path that has just arrived, played after what is still playing. Paths come about twice a second, each about as long
 *  as the gap between them, so the cursor keeps moving without stops */
export function extendTrack(track: Track, path: readonly PathPoint[], now: number): Track {
  if (!path.length) return track;
  const here = cursorAt(track, now);
  const behind = track.length ? track[track.length - 1].at - now : 0;
  const queued = behind > 0 && behind <= LATE_MS;
  const kept = !here ? [] : [{ at: now, ...here }, ...(queued ? track.filter((p) => p.at > now) : [])];
  const start = !here ? now : queued ? now + behind + JOIN_MS : now + GLIDE_MS;
  const speed = queued && behind > HURRY_MS ? 0.7 : 1;
  let last = -Infinity;
  const added = path.map((p) => {
    last = Math.max(last + 1, start + (p.t - path[0].t) * speed); // times only go forward, whatever came
    return { at: last, x: p.x, y: p.y };
  });
  return [...kept, ...added];
}

const BATCH_POINTS = 40;
const BATCH_MS = 5000;

/** Collected positions as the server takes them: the last five seconds, at most 40, the last one always kept */
export function toBatch(points: readonly CursorPoint[]): PathPoint[] {
  if (!points.length) return [];
  const end = points[points.length - 1].at;
  const recent = points.filter((p) => end - p.at <= BATCH_MS);
  const step = Math.max(1, (recent.length - 1) / (BATCH_POINTS - 1));
  const kept = step === 1 ? recent : Array.from({ length: BATCH_POINTS }, (_, n) => recent[Math.round(n * step)]);
  const round = (n: number) => Math.round(share(n) * 10000) / 10000;
  return kept.map((p) => ({ t: Math.min(BATCH_MS, Math.max(0, Math.round(p.at - kept[0].at))), x: round(p.x), y: round(p.y) }));
}

/** A marked part of the page as shares of the window; null when it is not on screen or has no usable name */
export function regionOf(name: string, box: { left: number; top: number; right: number; bottom: number }, w: number, h: number): LiveRegion | null {
  if (!/^[a-z-]{1,24}$/.test(name) || !(w > 0) || !(h > 0)) return null;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const x = round(share(box.left / w));
  const y = round(share(box.top / h));
  const width = round(share(box.right / w) - x);
  const height = round(share(box.bottom / h) - y);
  return width > 0 && height > 0 ? { name, x, y, w: width, h: height } : null;
}

const REPEAT_MS = 10000;
/** Typing and searching happen on every key: told once in ten seconds. Everything else is told each time */
export const worthTelling = (action: LiveAction, last: { action: LiveAction; at: number } | null, now: number) =>
  !((action === "edit_story" || action === "search") && last?.action === action && now - last.at < REPEAT_MS);
