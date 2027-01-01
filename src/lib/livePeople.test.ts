import assert from "node:assert/strict";
import { test } from "node:test";
import { actionText, ActivityTabs, ago, alsoWorkingText, applyActivity, badgeText, cardsOf, chatKeyOf, cursorAt, extendTrack, groupPeople, holdersOf, indexPeople, isPlaying, onDeskText, personColours, placeOf, PresenceTab, regionOf, stackOf, toBatch, Track, userOf, withPresence, worthTelling } from "./livePeople";

const tab = (client: string, user: string, more: Partial<PresenceTab> = {}): PresenceTab => ({ client_id: client, user_id: user, name: user, role: "assignment_desk", item_id: null, chat_key: null, mode: "view", hidden: false, ...more });
const near = (got: number | undefined, want: number) => assert.ok(got !== undefined && Math.abs(got - want) < 1e-6, `${got} is not ${want}`);

test("one entry per person, without me or my other tabs, faded only when every tab is hidden", () => {
  const tabs = [tab("a", "Me"), tab("b", "Me"), tab("c", "Rahul", { hidden: true }), tab("d", "Priya", { hidden: true }), tab("e", "Priya")];
  const people = groupPeople(tabs, userOf(tabs, "a"));
  assert.deepEqual(people.map((p) => [p.name, p.hidden]), [["Priya", false], ["Rahul", true]]);
  assert.equal(onDeskText(people[0]), "Priya is on the desk");
});

test("nobody is shown until this tab is on the server's list", () => {
  const tabs = [tab("b", "Me", { chat_key: chatKeyOf("k") })];
  assert.equal(userOf(tabs, "a"), null);
  assert.deepEqual(groupPeople(tabs, null), []);
  assert.deepEqual(holdersOf(indexPeople(tabs, null), "k", []), []);
});

test("four in the top bar, then +N", () => {
  const people = groupPeople(["1", "2", "3", "4", "5", "6"].map((n) => tab(n, n)), "me");
  const { shown, rest } = stackOf(people, 4);
  assert.deepEqual([shown.length, rest.length], [4, 2]);
  assert.equal(stackOf(people.slice(0, 4), 4).rest.length, 0);
});

test("work wins over view, and a person counts once", () => {
  const chat_key = chatKeyOf("k");
  const index = indexPeople([tab("a", "Priya", { chat_key, item_id: "s1" }), tab("b", "Priya", { item_id: "s2", mode: "work" }), tab("c", "Asha", { chat_key })], "Me");
  assert.deepEqual(holdersOf(index, "k", ["s1", "s2"]).map((h) => [h.name, h.work]), [["Priya", true], ["Asha", false]]);
  assert.equal(badgeText(holdersOf(index, "k", ["s1", "s2"])), "Priya is working on this. Asha has this open");
  assert.equal(badgeText(holdersOf(index, null, ["s1"])), "Priya has this open");
});

test("working on another chat's story: the open chat is only open", () => {
  const index = indexPeople([tab("a", "Priya", { chat_key: chatKeyOf("one"), item_id: "of-two", mode: "work" })], "Me");
  assert.equal(badgeText(holdersOf(index, "one", ["of-one"])), "Priya has this open");
  assert.equal(badgeText(holdersOf(index, "two", ["of-two"])), "Priya is working on this");
});

test("a chat key leaves this desk only as a short hash, the same on every desk", () => {
  assert.match(chatKeyOf("outlook:someone@example.com")!, /^c[0-9a-f]{6}$/);
  assert.equal(chatKeyOf("whatsapp:one"), chatKeyOf("whatsapp:one"));
  assert.equal(chatKeyOf(null), null);
  assert.equal(new Set(Array.from({ length: 2000 }, (_, n) => chatKeyOf(`whatsapp:${n}`))).size > 1995, true);
});

test("the wording for several people, and the line in New story", () => {
  const holder = (name: string, work: boolean) => ({ user_id: name, name, work, hidden: false });
  assert.equal(badgeText([holder("Asha", false), holder("Priya", false), holder("Rahul", false)]), "Asha, Priya and Rahul have this open");
  assert.equal(badgeText([holder("Asha", true), holder("Priya", true)]), "Asha and Priya are working on this");
  assert.equal(badgeText([{ ...holder("Priya", true), hidden: true }]), "Priya is working on this, in another window");
  assert.equal(alsoWorkingText([holder("Priya", true), holder("Asha", false)]), "Priya is also working on this story.");
  assert.equal(alsoWorkingText([holder("Asha", false)]), "");
});

const NONE: ActivityTabs = new Map();
const full = (...people: object[]) => applyActivity(NONE, { people }).tabs;

test("activity: full state, change, gone, and nonsense", () => {
  const start = applyActivity(NONE, { people: [{ client_id: "a", user_id: "u", name: "Priya", role: "admin", page: "/inbox", cursor: { x: 0.5, y: 0.5 } }] });
  assert.equal(start.full, true);
  assert.deepEqual(start.paths, [{ client_id: "a", path: [{ t: 0, x: 0.5, y: 0.5 }] }]);
  const next = applyActivity(start.tabs, { client_id: "a", item_id: "s1", mode: "work" });
  assert.deepEqual([next.tabs.get("a")?.item_id, next.tabs.get("a")?.mode, next.tabs.get("a")?.page, next.used], ["s1", "work", "/inbox", "a"]);
  assert.equal(applyActivity(start.tabs, { client_id: "a", gone: true }).tabs.size, 0);
  for (const bad of [null, 4, "x", [], {}, { people: [null, { client_id: "q" }] }]) assert.doesNotThrow(() => applyActivity(start.tabs, bad));
});

test("a change for a tab not heard of yet is kept, and shown once presence says whose it is", () => {
  const early = applyActivity(NONE, { client_id: "a", page: "/ftp", action: "search", action_at: "2026-12-30T10:00:00Z" }).tabs;
  assert.deepEqual(cardsOf(early, "me", new Map()), []);
  const [card] = cardsOf(withPresence(early, [tab("a", "Priya", { item_id: "s1" })]), "me", new Map());
  assert.deepEqual([card.name, card.role, card.item_id, card.page, card.action], ["Priya", "assignment_desk", "s1", "/ftp", "search"]);
});

test("presence adds who is missing, drops who left and keeps what activity knows", () => {
  const tabs = full({ client_id: "a", user_id: "Priya", name: "Priya", role: "assignment_desk", page: "/inbox" }, { client_id: "b", user_id: "Rahul", name: "Rahul" });
  const now = withPresence(tabs, [tab("a", "Priya"), tab("c", "Asha")]);
  assert.deepEqual([...now.keys()], ["a", "c"]);
  assert.equal(now.get("a"), tabs.get("a"));
  assert.equal(withPresence(now, [tab("a", "Priya"), tab("c", "Asha")]), now);
});

test("no news about the action or the screen keeps the last; a closed story goes", () => {
  const tabs = full({ client_id: "a", user_id: "u", name: "Priya", item_id: "s1", action: "send", action_at: "2026-12-30T10:00:00Z", screen: { w: 10, h: 10, regions: [] } });
  const now = applyActivity(tabs, { client_id: "a", item_id: null, action: null, screen: null }).tabs.get("a");
  assert.deepEqual([now?.item_id, now?.action, now?.screen?.w], [null, "send", 10]);
});

test("a cursor path, or a screen sent again, redraws no card", () => {
  const screen = { w: 1000, h: 500, regions: [{ name: "chat", x: 0, y: 0, w: 1, h: 1 }] };
  const tabs = full({ client_id: "a", user_id: "u", name: "Priya", screen });
  const moved = applyActivity(tabs, { client_id: "a", screen: structuredClone(screen), cursor: { x: 0.3, y: 0.2 }, cursor_path: [{ t: 0, x: 0.1, y: 0.2 }, { t: 90, x: 0.3, y: 0.2 }] });
  assert.equal(moved.tabs, tabs);
  assert.equal(moved.paths[0].path.length, 2);
  assert.notEqual(applyActivity(tabs, { client_id: "a", screen: { ...screen, w: 900 } }).tabs, tabs);
});

test("a card shows the tab in use, not one in the background, and never me", () => {
  const tabs = full(
    { client_id: "a", user_id: "u", name: "Priya", hidden: false, since: "2026-12-30T10:00:00Z" },
    { client_id: "b", user_id: "u", name: "Priya", hidden: false, since: "2026-12-30T11:00:00Z" },
    { client_id: "c", user_id: "u", name: "Priya", hidden: true, since: "2026-12-30T12:00:00Z" },
    { client_id: "m", user_id: "me", name: "Me" });
  assert.deepEqual(cardsOf(tabs, "me", new Map()).map((t) => t.client_id), ["b"]);
  assert.deepEqual(cardsOf(tabs, "me", new Map([["u", "a"]])).map((t) => t.client_id), ["a"]);
  assert.deepEqual(cardsOf(tabs, "me", new Map([["u", "c"]])).map((t) => t.client_id), ["b"]);
});

test("x ago and the last action in words", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  const before = (s: number) => new Date(now - s * 1000).toISOString();
  assert.deepEqual([-5, 3, 45, 200, 7300].map((s) => ago(before(s), now)), ["just now", "just now", "45 s ago", "3 min ago", "2 hr ago"]);
  assert.equal(ago("nonsense", now), "");
  assert.equal(actionText("edit_story", before(200), now), "Edited the story, 3 min ago");
  assert.equal(actionText(null, null, now), "");
  assert.equal(actionText("something_new", before(1), now), "");
});

test("the cursor glides between points and rests on the last", () => {
  const track: Track = [{ at: 100, x: 0, y: 0 }, { at: 200, x: 1, y: 0.5 }];
  assert.deepEqual(cursorAt(track, 0), { x: 0, y: 0 });
  near(cursorAt(track, 150)?.x, 0.5);
  near(cursorAt(track, 150)?.y, 0.25);
  assert.deepEqual(cursorAt(track, 999), { x: 1, y: 0.5 });
  assert.deepEqual(cursorAt(track, Infinity), { x: 1, y: 0.5 });
  assert.equal(cursorAt([], 0), null);
  assert.deepEqual([isPlaying(track, 150), isPlaying(track, 200)], [true, false]);
});

test("a new path never makes the cursor jump, and two close together play one after the other", () => {
  let track = extendTrack([], [{ t: 0, x: 0.2, y: 0.2 }, { t: 400, x: 0.4, y: 0.4 }], 1000);
  near(cursorAt(track, 1200)?.x, 0.3);
  const before = cursorAt(track, 1300)!;
  track = extendTrack(track, [{ t: 0, x: 0.5, y: 0.4 }, { t: 400, x: 0.9, y: 0.4 }], 1300);
  near(cursorAt(track, 1300)?.x, before.x);
  near(cursorAt(track, 1400)?.x, 0.4); // the first path is played to its end
  near(track[track.length - 1].at, 1820);
  const rested = extendTrack(track, [{ t: 300, x: 0, y: 0 }], 9000);
  near(cursorAt(rested, 9000)?.x, 0.9);
  near(cursorAt(rested, 9150)?.x, 0);
});

test("far behind, the cursor catches up; times only go forward", () => {
  let track: Track = extendTrack([], [{ t: 0, x: 0, y: 0 }], 0);
  for (let n = 0; n < 40; n++) track = extendTrack(track, [{ t: 0, x: 0, y: 0 }, { t: 900, x: 1, y: 1 }], n * 500);
  assert.ok(track[track.length - 1].at - 39 * 500 < 2500);
  const odd = extendTrack([], [{ t: 50, x: 0, y: 0 }, { t: 10, x: 1, y: 1 }, { t: 10, x: 0, y: 1 }], 0);
  assert.ok(odd.every((p, n) => n === 0 || p.at > odd[n - 1].at));
});

test("a batch holds 40 points and five seconds at most, and ends where the pointer is", () => {
  const points = Array.from({ length: 400 }, (_, n) => ({ at: 1000 + n * 25, x: n / 400, y: 2 }));
  const batch = toBatch(points);
  assert.equal(batch.length, 40);
  assert.equal(batch[0].t, 0);
  assert.ok(batch.every((p) => Number.isInteger(p.t) && p.t <= 5000 && p.y === 1));
  near(batch[39].x, 0.9975);
  assert.equal(toBatch(points.slice(0, 40)).length, 40);
  assert.deepEqual(toBatch([]), []);
});

test("a region is cut to the window; off screen or badly named it is left out", () => {
  assert.deepEqual(regionOf("chat", { left: 500, top: -100, right: 1500, bottom: 250 }, 1000, 500), { name: "chat", x: 0.5, y: 0, w: 0.5, h: 0.5 });
  assert.equal(regionOf("chat", { left: 0, top: 0, right: 0, bottom: 0 }, 1000, 500), null);
  assert.equal(regionOf("Chat 1", { left: 0, top: 0, right: 9, bottom: 9 }, 10, 10), null);
});

test("typing is told once in ten seconds, a send every time", () => {
  assert.equal(worthTelling("edit_story", null, 0), true);
  assert.equal(worthTelling("edit_story", { action: "edit_story", at: 0 }, 9000), false);
  assert.equal(worthTelling("edit_story", { action: "edit_story", at: 0 }, 10000), true);
  assert.equal(worthTelling("edit_story", { action: "send", at: 0 }, 10), true);
  assert.equal(worthTelling("send", { action: "send", at: 0 }, 10), true);
});

test("a cursor is drawn on the row it is on, and only for what this desk also has open", () => {
  const regions = [{ name: "page", x: 0, y: 0.1, w: 1, h: 0.9 }, { name: "chat-list", x: 0, y: 0.1, w: 0.25, h: 0.9 }, { name: "chat", x: 0.25, y: 0.1, w: 0.5, h: 0.9 }, { name: "new-story", x: 0.75, y: 0.1, w: 0.25, h: 0.9 }];
  const message = { people: [{ ...tab("a", "Asha"), page: "/inbox", screen: { w: 1000, h: 800, regions }, cursor: { x: 0.125, y: 0.55 }, anchor: { id: "chat:c1", x: 0.5, y: 2 } }] };
  const step = applyActivity(new Map(), message);
  const asha = withPresence(step.tabs, [tab("a", "Asha", { chat_key: "c1", item_id: "s1" })]).get("a")!;
  const self = { page: "/inbox", chat_key: "c1", item_id: "s1", mode: "view" as const };
  assert.deepEqual(step.anchors, [{ client_id: "a", anchor: { id: "chat:c1", x: 0.5, y: 1 } }]);
  const at = (x: number, y: number, more = {}) => placeOf(asha, { cursor: { x, y }, anchor: null }, { ...self, ...more });
  assert.deepEqual(placeOf(asha, { cursor: { x: 0.1, y: 0.2 }, anchor: step.anchors[0].anchor }, self)?.anchor?.id, "chat:c1");
  const list = at(0.125, 0.55)!.region!; // the smallest part it is in, not the page around it
  assert.equal(list.name, "chat-list");
  near(list.x, 0.5);
  near(list.y, 0.5);
  assert.equal(at(0.5, 0.5)?.region?.name, "chat");
  assert.equal(at(0.5, 0.5, { chat_key: "c2" }), null); // another chat here
  assert.equal(at(0.9, 0.5), null); // New story is everybody's own
  assert.equal(placeOf({ ...asha, mode: "work" }, { cursor: { x: 0.9, y: 0.5 }, anchor: null }, { ...self, mode: "work" })?.region?.name, "new-story");
  assert.equal(at(0.125, 0.55, { page: "/feed" }), null);
  assert.equal(placeOf({ ...asha, hidden: true }, { cursor: { x: 0.1, y: 0.2 }, anchor: null }, self), null);
  assert.equal(placeOf(asha, { cursor: null, anchor: null }, self), null);
  assert.deepEqual(applyActivity(step.tabs, { client_id: "a", anchor: null }).anchors, [{ client_id: "a", anchor: null }]); // left every row
});

test("a full picture after a pause keeps which chat each person has open", () => {
  const known = withPresence(new Map(), [tab("a", "Asha", { chat_key: "c1" })]);
  const full = applyActivity(known, { people: [{ client_id: "a", user_id: "Asha", name: "Asha", page: "/inbox" }] });
  assert.equal(full.tabs.get("a")?.chat_key, "c1");
  assert.equal(full.tabs.get("a")?.page, "/inbox");
});

test("each person has their own colour, the same in any order", () => {
  const colours = personColours(["u1", "u2", "u3", "u4", "u5"]);
  assert.equal(new Set(colours.values()).size, 5);
  assert.deepEqual([...personColours(["u5", "u3", "u1", "u4", "u2", "u2"])], [...colours]);
  assert.equal(personColours(Array.from({ length: 20 }, (_, n) => `p${n}`)).size, 20);
});
