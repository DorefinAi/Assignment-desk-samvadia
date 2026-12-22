import test from "node:test";
import assert from "node:assert/strict";
import { groupBySender } from "./senderGroups";
import { IntakeItem } from "@/types/desk";

const item = (id: string, source: IntakeItem["source"], reporterId = "r1") =>
  ({ id, source, reporterId, sender: { name: "Pooja", contact: "x", role: "Reporter" }, receivedAt: "2026-12-22T10:00:00Z", stage: "new" }) as unknown as IntakeItem;

test("a story the desk typed sits in its reporter's one chat, with its own channel mark", () => {
  const groups = groupBySender([item("a", "whatsapp"), item("b", "outlook"), item("c", "desk")]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].sources, ["whatsapp", "outlook", "desk"]);
});
