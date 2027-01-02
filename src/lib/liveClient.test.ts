// The live store against a pretend browser and server: only what livePeople.test.ts cannot see
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, mock, test } from "node:test";

process.env.NEXT_PUBLIC_API_URL = "http://desk.test"; // read when the module loads, so it is imported after this
const session = JSON.stringify({ username: "me", role: "admin", csrf: "test", permissions: [], pages: [] });
type Body = { client_id: string; watch: boolean; leave: boolean; action: string | null; cursor: unknown[]; screen: unknown };
let sent: Body[] = [];
let answer: { status: number; body?: object } = { status: 200, body: { watched: false, beat: 15 } };
const page = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 500 });
Object.assign(globalThis, {
  window: page,
  document: Object.assign(new EventTarget(), { hidden: false, querySelectorAll: () => [] }),
  localStorage: { getItem: () => session, setItem: () => undefined, removeItem: () => undefined },
  fetch: async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
  },
});
const live = await import("./liveClient");

/** Time goes on, and what was asked meanwhile is answered */
const pass = async (ms: number) => {
  mock.timers.tick(ms);
  for (let n = 0; n < 4; n++) await new Promise((done) => setImmediate(done)); // not one of the pretend timers
};
const person = (client_id: string, name: string, more: object = {}) => ({ client_id, user_id: name, name, role: "assignment_desk", item_id: null, chat_key: null, mode: "view", hidden: false, ...more });
const presence = (...others: object[]) => live.liveEvent("presence", JSON.stringify({ people: [person(sent[sent.length - 1].client_id, "Me"), ...others] }));
const activity = (message: object) => live.liveEvent("activity", JSON.stringify(message));
const cards = () => live.liveState().cards?.map((card) => [card.name, card.page, card.item_id]);

let clock = 1_000_000;
let stop = () => undefined as void;
beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: clock += 3_600_000 });
  sent = [];
  answer = { status: 200, body: { watched: false, beat: 15 } };
  stop = live.startLive();
  await pass(500);
  assert.equal(live.liveState().status, "on");
});
afterEach(() => {
  live.setLiveWatch(false);
  stop();
  mock.timers.reset();
});
after(() => mock.reset());

test("leave the Live page and return quickly: the cards are there without a new full state", () => {
  live.setLiveWatch(true);
  presence(person("p", "Priya"));
  activity({ people: [{ ...person("p", "Priya"), page: "/inbox" }] });
  live.setLiveWatch(false);
  activity({ client_id: "p", page: "/ftp" }); // the server has not noticed yet
  live.setLiveWatch(true);
  assert.deepEqual(cards(), [["Priya", "/ftp", null]]);
});

test("everyone's desk looks while it is on screen, and a newcomer is answered at once, not at the next beat", async () => {
  live.setLiveShare(true);
  await pass(500);
  assert.equal(sent[sent.length - 1].watch, true);
  const before = sent.length;
  presence(person("p", "Priya"));
  await pass(500);
  assert.equal(sent.length, before + 1);
  activity({ client_id: "p", cursor: { x: 0.5, y: 0.5 }, cursor_path: [{ t: 0, x: 0.1, y: 0.1 }, { t: 5, x: 0.5, y: 0.5 }], anchor: { id: "story:s1", x: 0.2, y: 0.3 } });
  assert.deepEqual(live.liveSpot("p"), { cursor: { x: 0.5, y: 0.5 }, anchor: { id: "story:s1", x: 0.2, y: 0.3 } });
  live.setLiveShare(false);
  await pass(500);
  assert.equal(sent[sent.length - 1].watch, false);
  presence(); // Priya left
  assert.deepEqual(live.liveSpot("p"), { cursor: null, anchor: null });
});

test("who comes back sees a resting cursor at once, and never an old place", async () => {
  const move = (x: number, y: number) => page.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: x, clientY: y }));
  move(100, 100);
  move(700, 250); // nobody looks: nothing is sent
  live.setLiveShare(true);
  await pass(500);
  assert.ok(sent.every((body) => !body.cursor.length));
  answer = { status: 200, body: { watched: true, beat: 15 } };
  await pass(15000);
  await pass(600);
  const shown = sent.flatMap((body) => body.cursor as { x: number; y: number }[]);
  assert.deepEqual(shown.map(({ x, y }) => [x, y]), [[0.7, 0.5]]); // without moving again
  presence(person("p", "Priya"));
  activity({ client_id: "p", cursor_path: [{ t: 0, x: 0.1, y: 0.1 }], anchor: { id: "story:s1", x: 0, y: 0 } });
  activity({ people: [{ ...person("p", "Priya"), page: "/inbox", cursor: null, anchor: null }] });
  assert.deepEqual(live.liveSpot("p"), { cursor: null, anchor: null });
  live.setLiveShare(false);
});

test("who looks away and is back before the next beat gets a resting cursor again, in one call", async () => {
  live.setLiveShare(true);
  answer = { status: 200, body: { watched: true, beat: 15 } };
  page.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: 300, clientY: 400 }));
  presence(person("p", "Priya"));
  await pass(1500);
  await pass(1500);
  const calls = sent.length;
  presence(person("p", "Priya", { hidden: true })); // the server forgets this cursor now
  await pass(500);
  assert.equal(sent.length, calls); // nobody came: nothing to say
  presence(person("p", "Priya"));
  await pass(500);
  assert.equal(sent.length, calls + 1);
  assert.deepEqual(sent[calls].cursor, [{ t: 0, x: 0.3, y: 0.8 }]);
  presence(person("p", "Priya", { item_id: "s2" })); // still here, another story: nothing more
  await pass(500);
  assert.equal(sent.length, calls + 1);
  live.setLiveShare(false);
});

test("alone on the desk nothing but the beat goes out; who comes is told at once what is open", async () => {
  presence(); // nobody else
  const calls = sent.length;
  live.setLivePage("/inbox");
  await pass(300);
  live.setLivePage("/ftp");
  live.setLiveDraft("s9");
  await pass(300);
  assert.equal(sent.length, calls);
  presence(person("p", "Priya", { page: "/feed" })); // on another page
  await pass(300);
  assert.equal(sent.length, calls + 1);
  const told = sent[calls] as Body & { page: string; item_id: string };
  assert.deepEqual([told.page, told.item_id], ["/ftp", "s9"]);
  live.setLivePage("/inbox"); // with company it is told as before
  await pass(300);
  assert.equal(sent.length, calls + 2);
  live.setLiveDraft(null);
  live.setLivePage(null);
  await pass(300);
});

test("a second window, which gets only changes: everybody shows from presence, and changes add to it", () => {
  presence(person("p", "Priya", { item_id: "s1" }), person("r", "Rahul"));
  live.setLiveWatch(true);
  assert.deepEqual(cards(), [["Priya", null, "s1"], ["Rahul", null, null]]);
  activity({ client_id: "p", page: "/inbox", item_id: "s2" });
  assert.deepEqual(cards(), [["Priya", "/inbox", "s2"], ["Rahul", null, null]]);
});

test("a change that comes before presence is not lost", () => {
  live.setLiveWatch(true);
  presence();
  activity({ client_id: "p", page: "/feed" });
  assert.deepEqual(cards(), []);
  presence(person("p", "Priya"));
  assert.deepEqual(cards(), [["Priya", "/feed", null]]);
});

test("a tab that goes while the page is closed leaves no old card or cursor", () => {
  live.setLiveWatch(true);
  presence(person("p", "Priya"), person("r", "Rahul"));
  activity({ client_id: "p", cursor_path: [{ t: 0, x: 0.1, y: 0.1 }] });
  assert.equal(live.liveTrack("p").length, 1);
  live.setLiveWatch(false);
  presence(person("r", "Rahul")); // no "gone": nobody was watching
  live.setLiveWatch(true);
  assert.deepEqual(cards(), [["Rahul", null, null]]);
  assert.equal(live.liveTrack("p").length, 0);
  activity({ client_id: "r", gone: true });
  assert.deepEqual(cards(), []);
});

test("a beat every fifteen seconds; none after the page is left, until it comes back", async () => {
  const before = sent.length;
  for (let n = 0; n < 15; n++) await pass(1000);
  assert.equal(sent.length, before + 1);
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(sent[sent.length - 1].leave, true);
  const left = sent.length;
  live.liveAction("search");
  for (let n = 0; n < 40; n++) await pass(1000);
  assert.equal(sent.length, left);
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await pass(500);
  assert.equal(sent.length, left + 1);
  assert.equal(sent[left].leave, false);
});

test("the pointer is sent only while somebody watches: where it rests first, then each move once", async () => {
  const move = (x: number) => page.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: x, clientY: 100 }));
  move(100);
  for (let n = 0; n < 16; n++) await pass(1000);
  assert.ok(sent.every((body) => body.cursor.length === 0 && body.screen === null));
  answer = { status: 200, body: { watched: true, beat: 15 } };
  live.liveAction("open_chat");
  for (let n = 0; n < 3; n++) await pass(500);
  assert.equal(sent.filter((body) => body.action === "open_chat").length, 1);
  move(250);
  for (let n = 0; n < 2; n++) await pass(500);
  assert.deepEqual(sent.flatMap((body) => body.cursor), [{ t: 0, x: 0.1, y: 0.2 }, { t: 0, x: 0.25, y: 0.2 }]);
  const still = sent.length;
  for (let n = 0; n < 4; n++) await pass(500);
  assert.equal(sent.length, still); // it did not move
});

test("an id somebody else has is changed; too many at once is a pause, not a failure", async () => {
  const id = sent[sent.length - 1].client_id;
  answer = { status: 409 };
  live.liveAction("send");
  await pass(500);
  answer = { status: 429 };
  for (let n = 0; n < 5; n++) await pass(1000);
  assert.notEqual(sent[sent.length - 1].client_id, id);
  const paused = sent.length;
  live.liveAction("send");
  await pass(5000);
  assert.equal(sent.length, paused);
  assert.equal(live.liveState().status, "on");
});

test("a tab that goes to the background with the pointer just moved stays quiet", async () => {
  answer = { status: 200, body: { watched: true, beat: 15 } };
  live.liveAction("open_chat");
  for (let n = 0; n < 3; n++) await pass(500);
  page.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: 300, clientY: 100 }));
  Object.assign(document, { hidden: true });
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(500);
  const quiet = sent.length;
  for (let n = 0; n < 8; n++) await pass(500);
  Object.assign(document, { hidden: false });
  assert.equal(sent.length, quiet);
});

test("a stream that does not come back turns the marks off, and on again when it does", async () => {
  presence(person("p", "Priya"));
  live.liveStreamLost();
  for (let n = 0; n < 60; n++) await pass(1000);
  assert.deepEqual([live.liveState().status, live.liveState().people.length], ["off", 0]); // beats are still answered
  presence(person("p", "Priya"));
  for (let n = 0; n < 3; n++) await pass(1000);
  presence(person("p", "Priya"), person("q", "Asha"));
  assert.deepEqual([live.liveState().status, live.liveState().people.length], ["on", 2]);
});

test("one lost beat changes nothing, two hide the marks, and a 404 ends it until the page is loaded again", async () => {
  presence(person("p", "Priya"));
  assert.equal(live.liveState().people.length, 1);
  answer = { status: 500 };
  for (let n = 0; n < 17; n++) await pass(1000);
  assert.equal(live.liveState().status, "on");
  for (let n = 0; n < 17; n++) await pass(1000);
  assert.deepEqual([live.liveState().status, live.liveState().people.length], ["off", 0]);
  answer = { status: 404 };
  for (let n = 0; n < 65; n++) await pass(1000);
  const last = sent.length;
  live.liveAction("send");
  for (let n = 0; n < 120; n++) await pass(1000);
  assert.equal(sent.length, last);
  assert.equal(live.liveState().status, "off");
});
