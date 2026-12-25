import test from "node:test";
import assert from "node:assert/strict";
import { groupBySender, senderKey } from "./senderGroups";
import { IntakeItem } from "@/types/desk";

const item = (id: string, source: IntakeItem["source"], reporterId = "r1") =>
  ({ id, source, reporterId, sender: { name: "Pooja", contact: "x", role: "Reporter" }, receivedAt: "2026-12-22T10:00:00Z", stage: "new" }) as unknown as IntakeItem;

test("a story the desk typed sits in its reporter's one chat, with its own channel mark", () => {
  const groups = groupBySender([item("a", "whatsapp"), item("b", "outlook"), item("c", "desk")]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].sources, ["whatsapp", "outlook", "desk"]);
});

test("a story filed under another reporter stays in its sender's chat", () => {
  const sent = { ...item("a", "outlook", "anil"), sentBy: { id: "mukesh" } } as IntakeItem;
  const other = { ...item("b", "outlook", "mukesh"), sentBy: { id: "mukesh" } } as IntakeItem;
  assert.equal(groupBySender([sent, other]).length, 1);
  assert.equal(senderKey(sent), "reporter:mukesh");
});
test("a sender nobody knows stays under the number, whoever the story is filed under", () => {
  assert.equal(senderKey({ ...item("a", "whatsapp", "anil"), sentBy: { id: null } } as IntakeItem).startsWith("reporter:"), false);
});
