"use client";

// Live people, the part that talks to Samvadia: POST /live/here says what this tab has open, and the desk's own live
// stream brings who else is here. Kept outside React and outside the desk context, so a colleague moving about redraws
// one small badge and never the desk. Nothing typed, no slug and no title is ever read or sent. Nothing here throws:
// when it does not work the desk shows no live marks and goes on as before.
import { API_URL, apiEnabled } from "./api";
import { readSession } from "./auth";
import { ActivityTab, ActivityTabs, applyActivity, cardsOf, chatKeyOf, CursorPoint, extendTrack, groupPeople, indexPeople, LiveAction, LiveAnchor, LiveSelf, LiveSpot, LiveIndex, LivePerson, LiveRegion, LiveScreen, NOBODY, PresenceTab, toBatch, Track, regionOf, userOf, worthTelling, withPresence } from "./livePeople";

const BEAT_MS = 15000;
const SLOW_MS = 60000;
const TICK_MS = 3000;
/** Changes made together (page, chat and story) go as one */
const SETTLE_MS = 80;
/** The server takes ten a second for all of a person's tabs */
const GAP_MS = 250;
/** After "too many" nothing but the beat goes out for this long */
const REST_MS = 10000;
/** A moving cursor is one call in this long; the first move after a rest goes at once */
const FLUSH_MS = 1000;
const SAMPLE_MS = 25;
const ANSWER_MS = 10000;
/** As long as the server keeps a tab it does not hear from */
const STREAM_MS = 40000;
const REGIONS_MAX = 8;

/** The events of the desk's stream that belong here */
export const LIVE_EVENTS = ["presence", "activity"];

// ─── What the screens read ───────────────────────────────────────────────────
export interface LiveState {
  /** wait: not known yet. off: switched off, or not reachable now */
  status: "wait" | "on" | "off";
  people: LivePerson[];
  index: LiveIndex;
  /** The Live page's cards; null until it is known who is here */
  cards: ActivityTab[] | null;
}
const WAITING: LiveState = { status: "wait", people: [], index: NOBODY, cards: null };
let state = WAITING;
const listeners = new Set<() => void>();
export const liveState = () => state;
export const waitingState = () => WAITING;
export function onLive(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
const put = (next: Partial<LiveState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

let presence: PresenceTab[] = [];
let presenceSeen = "";
let me: string | null = null;
/** Kept up to date also while the Live page is closed: the server does not send the whole picture again to somebody who
 *  comes back quickly, or opens the page in a second window */
let tabs: ActivityTabs = new Map();
const usedBy = new Map<string, string>();

/** The others' tabs that have this page, or the Live page, on screen */
let viewers = new Set<string>();
/** Somebody came to this page, or back to it: they get this cursor at once, also while it rests. The server keeps none
 *  for a tab nobody was looking at, so it is sent again even when this tab was watched all along */
function welcome() {
  const before = viewers;
  viewers = new Set(presence.filter((tab) => tab.user_id !== me && !tab.hidden && ((tab.page ?? null) === page || tab.page === "/live")).map((tab) => tab.client_id));
  if (untold && !alone()) soon(0);
  if (!shareOpen || ![...viewers].some((id) => !before.has(id))) return;
  if (watched && pointer && !points.length) points.push({ at: performance.now(), ...pointer });
  soon(0);
}
function showPresence() {
  me = userOf(presence, clientId) ?? me;
  const on = state.status === "on";
  put({ people: on ? groupPeople(presence, me) : [], index: on ? indexPeople(presence, me) : NOBODY });
}
/** A card that did not change keeps its object, and the list keeps its own when no card changed */
function showCards() {
  for (const id of [...tracks.keys()]) if (!tabs.has(id)) tracks.delete(id);
  for (const id of [...spots.keys()]) if (!tabs.has(id)) spots.delete(id);
  const next = me && state.status === "on" ? cardsOf(tabs, me, usedBy) : null;
  const was = state.cards;
  if (next === was || (next && was && next.length === was.length && next.every((card, n) => card === was[n]))) return;
  put({ cards: next });
}
function setStatus(status: LiveState["status"]) {
  if (state.status === status) return;
  put({ status });
  showPresence();
  showCards();
}

// Cursors are played frame by frame: refs and requestAnimationFrame read them here, never React state
const tracks = new Map<string, Track>();
const cursorListeners = new Map<string, Set<() => void>>();
const NO_TRACK: Track = [];
const spots = new Map<string, LiveSpot>();
const NO_SPOT: LiveSpot = { cursor: null, anchor: null };
/** Where somebody's cursor rests now */
export const liveSpot = (id: string) => spots.get(id) ?? NO_SPOT;
export const liveTrack = (id: string) => tracks.get(id) ?? NO_TRACK;
export function onLiveCursor(id: string, listener: () => void) {
  const set = cursorListeners.get(id) ?? new Set();
  cursorListeners.set(id, set.add(listener));
  return () => {
    set.delete(listener);
    if (!set.size && cursorListeners.get(id) === set) cursorListeners.delete(id);
  };
}

// ─── What the stream brings ──────────────────────────────────────────────────
let streamLost: ReturnType<typeof setTimeout> | undefined;
/** Lost for good, as far as this desk can tell: "off" until the stream brings something again, beats answered or not */
let streamDown = false;

export function liveEvent(type: string, data: string) {
  try {
    if (!started || gone) return;
    clearTimeout(streamLost);
    streamLost = undefined;
    if (streamDown) {
      streamDown = false;
      soon(0); // its answer turns the marks on again
    }
    if (type === "presence") {
      const people = (JSON.parse(data) as { people?: unknown } | null)?.people;
      if (!Array.isArray(people)) return;
      if (data !== presenceSeen) {
        presenceSeen = data;
        presence = people.filter((p): p is PresenceTab => typeof p?.client_id === "string" && typeof p?.user_id === "string");
        showPresence();
        welcome();
      }
      tabs = withPresence(tabs, presence);
      showCards();
    } else if (type === "activity") {
      const step = applyActivity(tabs, JSON.parse(data));
      tabs = step.tabs;
      const owner = step.used ? tabs.get(step.used)?.user_id : undefined;
      if (step.used && owner) usedBy.set(owner, step.used);
      const now = performance.now();
      if (step.full) spots.clear(); // after a pause: where somebody was before it is not where they are
      for (const { client_id, path } of step.paths) {
        tracks.set(client_id, extendTrack(liveTrack(client_id), path, now));
        const { x, y } = path[path.length - 1];
        spots.set(client_id, { ...liveSpot(client_id), cursor: { x, y } });
      }
      for (const { client_id, anchor } of step.anchors) spots.set(client_id, { ...liveSpot(client_id), anchor });
      showCards();
      for (const { client_id } of [...step.paths, ...step.anchors]) cursorListeners.get(client_id)?.forEach((listener) => listener());
    }
  } catch {
    // A message this desk cannot read changes nothing
  }
}

/** The stream broke. It comes back by itself and brings everyone again; if it does not, old marks must not stay */
export function liveStreamLost() {
  if (streamLost || !started) return;
  streamLost = setTimeout(() => {
    streamLost = undefined;
    streamDown = true;
    presence = [];
    presenceSeen = "";
    tabs = new Map();
    me = null; // no cards at all rather than "nobody is here"
    setStatus("off");
  }, STREAM_MS);
}

// ─── What this tab says ──────────────────────────────────────────────────────
let clientId = "";
let started = false;
/** The server does not have this: nothing more is asked until the page is loaded again */
let gone = false;
/** The page is closing: a beat after "left" would bring this tab back for forty seconds */
let away = false;
let page: string | null = null;
let chat: { key: string | null; item: string | null } = { key: null, item: null };
let draft: string | null = null;
let watchOpen = false;
/** The others' cursors are drawn on the desk itself (LiveCursors) */
let shareOpen = false;
let action: LiveAction | null = null;
let lastAction: { action: LiveAction; at: number } | null = null;

let sending: AbortController | null = null;
let waiting: ReturnType<typeof setTimeout> | undefined;
let changed = false;
let sentAt = 0;
let beatMs = BEAT_MS;
let beatAt = 0;
let failures = 0;
let restUntil = 0;

let watched = false;
let points: CursorPoint[] = [];
/** The newest position, when it came too soon after the one before to be collected */
let skipped: CursorPoint | null = null;
/** Where the pointer rests. Kept up to date on this computer also while nobody looks, and sent only when somebody
 *  does: who comes back sees everybody at once, in the right place */
let pointer: { x: number; y: number } | null = null;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
function flushSoon() {
  flushTimer ??= setTimeout(() => {
    flushTimer = undefined;
    if (points.length && !document.hidden) soon(0);
  }, Math.max(SETTLE_MS, sentAt + FLUSH_MS - Date.now()));
}

const onPointer = (event: MouseEvent) => { pointer = { x: event.clientX / window.innerWidth, y: event.clientY / window.innerHeight }; };
function onMove(event: MouseEvent) {
  const at = performance.now();
  const point = { at, x: event.clientX / window.innerWidth, y: event.clientY / window.innerHeight };
  const last = skipped ?? points[points.length - 1];
  if (last && last.x === point.x && last.y === point.y) return; // dragover repeats while the pointer rests
  if (points.length && at - points[points.length - 1].at < SAMPLE_MS) skipped = point;
  else {
    points.push(point);
    skipped = null;
  }
  flushSoon();
}
/** The page moved under a resting pointer: another row is under it now */
function onScroll() {
  const at = performance.now();
  if (pointer && !(points.length && at - points[points.length - 1].at < SAMPLE_MS)) points.push({ at, ...pointer });
  if (pointer) flushSoon();
}
/** The row, message or story under the pointer: its id and where in it, nothing it says */
function anchorNow(): LiveAnchor | null {
  if (!pointer || typeof document.elementFromPoint !== "function") return null;
  const px = pointer.x * window.innerWidth;
  const py = pointer.y * window.innerHeight;
  const element = document.elementFromPoint(px, py)?.closest<HTMLElement>("[data-live-anchor]");
  const box = element?.getBoundingClientRect();
  if (!element || !box || !box.width || !box.height) return null;
  const part = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
  return { id: element.dataset.liveAnchor ?? "", x: part((px - box.left) / box.width), y: part((py - box.top) / box.height) };
}
function takePoints() {
  if (skipped) points.push(skipped);
  const batch = toBatch(points);
  points = [];
  skipped = null;
  return batch;
}
function setWatched(on: boolean) {
  if (watched === on) return;
  watched = on;
  points = on && pointer ? [{ at: performance.now(), ...pointer }] : [];
  skipped = null;
  clearTimeout(flushTimer);
  flushTimer = undefined;
  if (on) {
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("dragover", onMove, { passive: true }); // a story being dragged sends no pointermove
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    soon(0);
  } else {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("dragover", onMove);
    window.removeEventListener("scroll", onScroll, { capture: true });
  }
}

/** Where the marked parts of the page are. Only their names and boxes: nothing in them is read */
function screenNow(): LiveScreen {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const regions: LiveRegion[] = [];
  for (const element of document.querySelectorAll<HTMLElement>("[data-live-region]")) {
    if (regions.length >= REGIONS_MAX) break;
    const region = regionOf(element.dataset.liveRegion ?? "", element.getBoundingClientRect(), w, h);
    if (region) regions.push(region);
  }
  return { w, h, regions };
}

const post = (body: object, more: RequestInit): Promise<Response> | null => {
  const csrf = readSession()?.csrf;
  // Not api(): a refused beat must not sign anybody out, re-read their access or show anything
  return csrf ? fetch(`${API_URL}/live/here`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF": csrf }, body: JSON.stringify(body), ...more }) : null;
};
const hereNow = (more: object) => ({
  client_id: clientId,
  page,
  item_id: draft ?? chat.item,
  chat_key: chat.key,
  mode: draft ? "work" : "view",
  hidden: document.hidden,
  watch: (watchOpen || shareOpen) && !document.hidden,
  leave: false,
  action: null,
  screen: null,
  cursor: [],
  ...more,
});

/** Nothing worked twice, or ever: only the slow beat goes on */
const slow = () => failures > 0 && (failures > 1 || state.status !== "on");

/** The others' tabs, as far as this desk knows; alone, nobody waits to hear what this tab has open */
const alone = () => state.status === "on" && me !== null && !presence.some((tab) => tab.user_id !== me);
/** Changed while alone: told with the next beat, or as soon as somebody comes */
let untold = false;

/** Tell the server in a moment, together with whatever else changes meanwhile */
function soon(delay = SETTLE_MS) {
  if (!started || gone || away) return;
  if (alone() && !sending) { untold = true; return; }
  changed = true;
  if (sending || waiting || slow()) return;
  waiting = setTimeout(() => { waiting = undefined; void send(); }, Math.max(delay, sentAt + GAP_MS - Date.now(), restUntil - Date.now()));
}

async function send() {
  if (!started || gone || away || sending) return;
  const mine = new AbortController();
  sending = mine;
  changed = false;
  sentAt = Date.now();
  beatAt = sentAt + beatMs;
  const seen = watched && !document.hidden;
  untold = false;
  const told = action;
  action = null;
  const late = setTimeout(() => mine.abort(), ANSWER_MS);
  try {
    const answer = await post(hereNow({ action: told, ...(seen ? { screen: screenNow(), cursor: takePoints(), anchor: anchorNow() } : {}) }), { signal: mine.signal });
    if (sending !== mine || !answer) return;
    if (answer.status === 404) {
      gone = true;
      setWatched(false);
      setStatus("off");
      return;
    }
    if (answer.status === 429) {
      restUntil = Date.now() + REST_MS;
      return;
    }
    if (answer.status === 409) { // somebody else's tab has this id
      clientId = newId();
      beatAt = Date.now() + 1000;
      return;
    }
    if (!answer.ok) throw new Error();
    const said = (await answer.json()) as { watched?: boolean; beat?: number } | null;
    if (sending !== mine) return;
    failures = 0;
    beatMs = Math.min(60, Math.max(5, Number(said?.beat) || BEAT_MS / 1000)) * 1000;
    beatAt = sentAt + beatMs;
    if (!streamDown) setStatus("on");
    setWatched(said?.watched === true);
  } catch {
    if (sending !== mine) return;
    failures += 1;
    if (!slow()) return; // one lost beat: the marks stay, the next one is on time
    beatAt = Date.now() + SLOW_MS;
    setWatched(false);
    setStatus("off");
  } finally {
    clearTimeout(late);
    if (sending === mine) {
      sending = null;
      if (changed) soon();
    }
  }
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");

function leave() {
  if (gone || away || !clientId) return;
  away = true;
  clearTimeout(waiting);
  waiting = undefined;
  sending?.abort();
  sending = null;
  try {
    // keepalive: it goes out although the page is closing
    post(hereNow({ leave: true, watch: false }), { keepalive: true })?.catch(() => undefined);
  } catch {
    // The server drops the tab by itself when its beats stop
  }
}

/** Also while the tab is in the background. Browsers slow a hidden tab's own timers to once a minute, longer than the
 *  server waits, and a desk behind another window counts as hidden; a worker's timer keeps its time */
function startTicks(tick: () => void) {
  const timer = setInterval(tick, TICK_MS);
  let worker: Worker | null = null;
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${TICK_MS})`], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = tick;
    worker.onerror = (event) => event.preventDefault();
    URL.revokeObjectURL(url);
  } catch {
    // No worker: the page's own timer is all there is
  }
  return () => {
    clearInterval(timer);
    worker?.terminate();
  };
}

/** Start saying this tab is here; the returned function says it left. One at a time (ApiDeskProvider) */
export function startLive(): () => void {
  if (!apiEnabled || gone || started) return () => undefined;
  clientId ||= newId();
  started = true;
  away = false;
  failures = 0;
  const now = () => soon(0);
  const back = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    away = false; // Back brought the closed page again
    soon(0);
  };
  document.addEventListener("visibilitychange", now);
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("dragover", onPointer, { passive: true });
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", back);
  const stopTicks = startTicks(() => { if (Date.now() >= beatAt) void send(); });
  beatAt = Date.now() + BEAT_MS;
  soon();
  return () => {
    document.removeEventListener("visibilitychange", now);
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("dragover", onPointer);
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("pageshow", back);
    stopTicks();
    leave();
    started = false;
    clearTimeout(waiting);
    clearTimeout(streamLost);
    waiting = streamLost = undefined;
    streamDown = false;
    setWatched(false);
    presence = [];
    presenceSeen = "";
    me = null; // the next person may sign in on this page without loading it again
    tabs = new Map();
    tracks.clear();
    spots.clear();
    viewers = new Set();
    usedBy.clear();
    action = null;
    lastAction = null;
    if (!gone) put(WAITING);
  };
}

export function setLivePage(next: string | null) {
  if (page === next) return;
  page = next;
  soon();
}

/** The chat on screen, and its newest story */
export function setLiveChat(key: string | null, item: string | null) {
  const next = { key: chatKeyOf(key), item };
  if (next.key === chat.key && next.item === chat.item) return;
  chat = next;
  soon();
}

/** The story in New story: that one is being worked on */
export function setLiveDraft(item: string | null) {
  if (draft === item) return;
  draft = item;
  soon();
}

/** What this tab has open */
export const liveSelf = (): LiveSelf => ({ page, chat_key: chat.key, item_id: draft ?? chat.item, mode: draft ? "work" : "view" });

/** The others' cursors are shown on this desk, as in a shared document */
export function setLiveShare(open: boolean) {
  if (shareOpen === open) return;
  shareOpen = open;
  soon(0);
}

/** The Live page is open */
export function setLiveWatch(open: boolean) {
  if (watchOpen === open) return;
  watchOpen = open;
  soon(0);
}

/** Say what was just done, by name only. Safe to call anywhere: without the feature it does nothing */
export function liveAction(name: LiveAction) {
  const now = Date.now();
  if (!started || gone || slow() || !worthTelling(name, lastAction, now)) return;
  lastAction = { action: name, at: now };
  action = name;
  soon();
}
