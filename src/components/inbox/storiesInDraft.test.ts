import assert from "node:assert/strict";
import { test } from "node:test";
import { isInDraft, setStoriesInDraft } from "./storiesInDraft";

test("a story is marked while it is in New story, and only then", () => {
  setStoriesInDraft(["a", "b"]);
  assert.deepEqual(["a", "b", "c"].map(isInDraft), [true, true, false]);
  setStoriesInDraft(["b"]);
  assert.deepEqual(["a", "b"].map(isInDraft), [false, true]);
  setStoriesInDraft(["c"]); // as many as before, but another one
  assert.deepEqual(["b", "c"].map(isInDraft), [false, true]);
  setStoriesInDraft([]);
  assert.equal(isInDraft("c"), false);
});
