import assert from "node:assert/strict";
import test from "node:test";
import type { IntakeItem } from "@/types/desk";
import { changedAfterApproval } from "./changedAfter";
import { sameStory } from "./selectionReview";

const story = (id: string, change: object, extra: object = {}) => ({ id, stage: "published", reviewState: "approved", reviewedAt: "2026-12-24T10:00:00Z", attachments: [], draft: {},
  messages: [{ id: `m-${id}`, direction: "in", ...change }], ...extra }) as unknown as IntakeItem;

test("only a change after the approval is told, newest first, until it is closed", () => {
  const items = [
    story("before", { editedAt: "x", changedAt: "2026-12-24T09:59:00Z" }),
    story("edited", { editedAt: "x", changedAt: "2026-12-24T10:01:00Z" }),
    story("deleted", { deletedAt: "x", changedAt: "2026-12-24T10:02:00Z" }),
    story("old", { editedAt: "x", changedAt: null }),
    story("pending", { editedAt: "x", changedAt: "2026-12-24T10:03:00Z" }, { reviewState: "pending" }),
    story("reply", { direction: "out", editedAt: "x", changedAt: "2026-12-24T10:03:00Z" }),
  ];
  assert.deepEqual(changedAfterApproval(items, []).map((c) => [c.item.id, c.what]), [["deleted", "Deleted"], ["edited", "Edited"]]);
  assert.deepEqual(changedAfterApproval(items, ["m-deleted:2026-12-24T10:02:00Z"]).map((c) => c.item.id), ["edited"]);
});

test("a message deleted or edited since makes it another story, with the same text and count", () => {
  const seen = story("a", {});
  assert.equal(sameStory(seen, story("a", {})), true);
  assert.equal(sameStory(seen, story("a", { deletedAt: "2026-12-24T10:02:00Z" })), false);
  assert.equal(sameStory(seen, story("a", { editedAt: "2026-12-24T10:02:00Z" })), false);
});
