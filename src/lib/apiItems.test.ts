// Run with `npm test`. The newsroom's own WhatsApp replies (direction "out") show in the chat but never become the
// story's text; a message without the field (older backend) is the reporter's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiItem, ApiMessage, toIntakeItem } from "./apiItems";
import { buildThread, buildTimeline, MessageGroup, takenInLate, threadCounts, TimelineEntry } from "@/components/inbox/threadModel";

const REPORTER = "+919800000001";
const NEWSROOM = "+919800000099";

function apiItem(messages: ApiMessage[]): ApiItem {
  return {
    id: "item-1",
    source: "whatsapp",
    headline: "Fire in the old city",
    body: "",
    slug: null,
    slug_edited: false,
    category: null,
    priority: "normal",
    location_code: null,
    sender_name: "Ravi",
    sender_contact: REPORTER,
    reporter: null,
    intake_state: "received",
    intake_note: null,
    review_state: "pending",
    reject_reason: null,
    reject_note: null,
    ftp_folder: null,
    received_at: "2026-12-18T10:00:00Z",
    version: 1,
    blind: false,
    media: [],
    messages,
  } as ApiItem;
}

const incoming: ApiMessage = { id: "m1", text: "Fire near the clock tower, 2 shops burnt", subject: null, received_at: "2026-12-18T10:00:00Z", sender_contact: REPORTER, direction: "in" };
const reply: ApiMessage = { id: "m2", text: "Send visuals please", subject: null, received_at: "2026-12-18T10:02:00Z", sender_contact: NEWSROOM, direction: "out" };
// An older backend sends no direction at all
const legacy: ApiMessage = { id: "m3", text: "Visuals coming in 5 minutes", subject: null, received_at: "2026-12-18T10:03:00Z", sender_contact: REPORTER };

test("an outgoing message stays in the messages list with direction out", () => {
  const item = toIntakeItem(apiItem([incoming, reply, legacy]));
  assert.equal(item.messages?.length, 3);
  assert.equal(item.messages?.find((m) => m.id === "m2")?.direction, "out");
  assert.equal(item.messages?.find((m) => m.id === "m1")?.direction, "in");
});

test("an outgoing message is left out of rawText", () => {
  const item = toIntakeItem(apiItem([incoming, reply, legacy]));
  assert.equal(item.rawText, `${incoming.text}\n\n${legacy.text}`);
  assert.ok(!item.rawText.includes("Send visuals"));
});

test("a missing or null direction is treated as in", () => {
  const item = toIntakeItem(apiItem([legacy, { ...incoming, id: "m4", direction: null }]));
  assert.deepEqual(item.messages?.map((m) => m.direction), ["in", "in"]);
  assert.ok(item.rawText.includes(legacy.text));
});

test("only outgoing messages: rawText falls back to the body, never the reply", () => {
  const item = toIntakeItem({ ...apiItem([reply]), body: "Story text" });
  assert.equal(item.rawText, "Story text");
});

test("the story card's thread holds only the reporter's messages, and the counts leave replies out", () => {
  const item = toIntakeItem(apiItem([incoming, reply, legacy]));
  const groups = buildThread({ ...item, senderContact: item.sender.contact }).rows.filter((r): r is MessageGroup => r.type === "group");
  const inCard = groups.flatMap((g) => g.blocks.map((b) => b.message.id));
  assert.deepEqual(inCard, ["m1", "m3"]);
  assert.equal(threadCounts(item).messages, 2);
});

/** A story from `id`, starting at `start`, with the given messages */
function story(id: string, start: string, messages: ApiMessage[]) {
  return toIntakeItem({ ...apiItem(messages), id, received_at: start });
}
const out = (id: string, at: string): ApiMessage => ({ id, text: `reply ${id}`, subject: null, received_at: at, sender_contact: NEWSROOM, direction: "out", delivery_status: "sent" });
const inn = (id: string, at: string): ApiMessage => ({ id, text: `text ${id}`, subject: null, received_at: at, sender_contact: REPORTER, direction: "in" });
const order = (entries: TimelineEntry[]) => entries.map((e) => (e.type === "story" ? `story:${e.item.id}` : `replies:${e.messages.map((m) => m.id).join("+")}`));

test("the wall puts a reply after the card of its story", () => {
  const a = story("A", "2026-12-18T10:00:00Z", [inn("a1", "2026-12-18T10:00:00Z"), out("r1", "2026-12-18T10:02:00Z")]);
  const b = story("B", "2026-12-18T11:00:00Z", [inn("b1", "2026-12-18T11:00:00Z")]);
  // Stories arrive in any order; the wall is in time order
  assert.deepEqual(order(buildTimeline([b, a])), ["story:A", "replies:r1", "story:B"]);
});

test("a reply newer than a later story's start is placed by time, after that story", () => {
  const a = story("A", "2026-12-18T10:00:00Z", [inn("a1", "2026-12-18T10:00:00Z"), out("r1", "2026-12-18T10:30:00Z")]);
  const b = story("B", "2026-12-18T10:10:00Z", [inn("b1", "2026-12-18T10:10:00Z"), out("r2", "2026-12-18T10:12:00Z")]);
  assert.deepEqual(order(buildTimeline([a, b])), ["story:A", "story:B", "replies:r2", "replies:r1"]);
});

test("replies in a row share one entry; a reply is never above its own story", () => {
  const a = story("A", "2026-12-18T10:00:00Z", [inn("a1", "2026-12-18T10:00:00Z"), out("r1", "2026-12-18T10:01:00Z"), out("r2", "2026-12-18T10:03:00Z"), out("early", "2026-12-18T09:00:00Z")]);
  const entries = buildTimeline([a]);
  assert.deepEqual(order(entries), ["story:A", "replies:early+r1+r2"]);
  // The day tag goes on the first entry of the day only
  assert.deepEqual(entries.map((e) => e.day !== null), [true, false]);
});

test("taken_in_at, delivery_status and delivery_status_at are carried into the message", () => {
  const item = toIntakeItem(apiItem([
    { ...incoming, taken_in_at: "2026-12-18T10:07:00Z" },
    { ...reply, delivery_status: "read", delivery_status_at: "2026-12-18T10:05:00Z", taken_in_at: "2026-12-18T10:02:01Z" },
  ]));
  const [inMsg, outMsg] = item.messages ?? [];
  assert.equal(inMsg.takenInAt, "2026-12-18T10:07:00Z");
  assert.equal(inMsg.deliveryStatus, null);
  assert.equal(outMsg.deliveryStatus, "read");
  assert.equal(outMsg.deliveryStatusAt, "2026-12-18T10:05:00Z");
  assert.equal(outMsg.takenInAt, "2026-12-18T10:02:01Z");
});

test("missing or null taken-in and delivery fields become null", () => {
  const item = toIntakeItem(apiItem([legacy, { ...reply, taken_in_at: null, delivery_status: null, delivery_status_at: null }]));
  for (const m of item.messages ?? []) {
    assert.equal(m.takenInAt, null);
    assert.equal(m.deliveryStatus, null);
    assert.equal(m.deliveryStatusAt, null);
  }
});

test("an unknown delivery status from a newer backend becomes null", () => {
  const odd = { ...reply, delivery_status: "queued" } as unknown as ApiMessage;
  assert.equal(toIntakeItem(apiItem([odd])).messages?.[0].deliveryStatus, null);
});

test("Taken in shows only for a reporter's message taken in more than a minute after it was sent", () => {
  const sent = "2026-12-18T10:00:00Z";
  assert.equal(takenInLate({ direction: "in", receivedAt: sent, takenInAt: "2026-12-18T10:07:00Z" }), "2026-12-18T10:07:00Z");
  assert.equal(takenInLate({ direction: "in", receivedAt: sent, takenInAt: "2026-12-18T10:00:45Z" }), null);
  assert.equal(takenInLate({ direction: "in", receivedAt: sent, takenInAt: null }), null);
  assert.equal(takenInLate({ receivedAt: sent }), null);
  // The newsroom's replies show ticks, never a taken-in time
  assert.equal(takenInLate({ direction: "out", receivedAt: sent, takenInAt: "2026-12-18T10:07:00Z" }), null);
});

test("each story says who sent it, whoever its reporter is, and is the same object while nothing changed", async () => {
  const { withSenders } = await import("./apiItems");
  const item = { id: "a", source: "whatsapp", reporterId: "anil", senderShown: "Muk", sender: { name: "Anil", contact: "+91 98000 00001", role: "Reporter" } } as never;
  const known = [{ id: "mukesh", name: "Mukesh Rajkumar", contacts: ["919800000001"] }];
  const done = new WeakMap();
  const [one] = withSenders([item], known, done);
  assert.equal(one.sentBy?.id, "mukesh");
  assert.equal(one.sender.name, "Mukesh Rajkumar");
  assert.equal(withSenders([item], known, done)[0], one);
  const [nobody] = withSenders([item], [{ id: "x", name: "X", contacts: [] }], done);
  assert.equal(nobody.sentBy?.id, null);
  assert.equal(nobody.sender.name, "Muk");
});
