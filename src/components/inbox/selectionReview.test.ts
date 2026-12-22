// The Approve popup's rules: what it sends, and what it must never change by itself
import { test } from "node:test";
import assert from "node:assert/strict";
import { IntakeItem, StoryDraft } from "@/types/desk";
import { draftProblem, keepEdits, proposedStory, rejectSelection, reviewPatch, sameStory, storedDraft } from "./selectionReview";
import { headlineFromStory, storyEdit } from "@/lib/storyEntry";

const draft = (over: Partial<StoryDraft> = {}): StoryDraft => ({ headline: "Fire in Sikar", body: "Two shops burnt.", category: "", locationCode: "SIK", priority: "normal", slug: "221226_SIK_FIRE", slugEdited: false, ...over } as StoryDraft);
const story = (id: string, at: string, over: Partial<StoryDraft> = {}, rest: Partial<IntakeItem> = {}) =>
  ({ id, receivedAt: at, stage: "new", rawText: "", attachments: [], messages: [], reporterId: "r1", draft: draft(over), ...rest }) as unknown as IntakeItem;
const A = "2026-12-22T05:00:00Z";
const B = "2026-12-22T05:10:00Z";

test("one story opens exactly as stored: the headline is not put into the text, and nothing would be saved", () => {
  const items = [story("a", A)];
  const shown = proposedStory(items);
  assert.equal(shown.draft.body, "Two shops burnt.");
  assert.deepEqual(reviewPatch(storedDraft(items), shown.draft), {});
});

test("a story with no text starts from its headline", () => {
  const items = [story("a", A, { body: "" })];
  assert.deepEqual(reviewPatch(storedDraft(items), proposedStory(items).draft), { body: "Fire in Sikar" });
});

test("several stories: texts in time order and the first headline, as the merge makes them", () => {
  const items = [story("b", B, { headline: "Later", body: "Second." }), story("a", A, { headline: " ", body: " First. " })];
  const shown = proposedStory(items).draft;
  assert.equal(shown.body, "First.\n\nSecond.");
  assert.equal(shown.headline, "Later");
  assert.deepEqual(reviewPatch(storedDraft(items), shown), {});
});

test("a date that cannot be read does not break the order", () => {
  assert.equal(proposedStory([story("a", A), story("x", "nonsense", { body: "Undated." })]).draft.body, "Undated.\n\nTwo shops burnt.");
});

test("only changed fields are sent, never an untouched slug", () => {
  assert.deepEqual(reviewPatch(draft(), draft({ priority: "breaking" as StoryDraft["priority"], slugEdited: true })), { priority: "breaking" });
});

test("a colleague's edit, a new message or a decision counts as changed", () => {
  const seen = story("a", A);
  assert.ok(sameStory(seen, story("a", A)));
  assert.ok(!sameStory(seen, story("a", A, { body: "Three shops burnt." })));
  assert.ok(!sameStory(seen, story("a", A, {}, { stage: "filing" })));
  assert.ok(!sameStory(seen, story("a", A, {}, { messages: [{}] } as unknown as Partial<IntakeItem>)));
});

test("Show latest keeps the desk's edits, and shows theirs where both changed a field", () => {
  const merged = keepEdits(draft(), draft({ headline: "Mine", body: "Mine." }), draft({ body: "Theirs." }));
  assert.equal(merged.headline, "Mine");
  assert.equal(merged.body, "Theirs.");
});

test("typing: a first-line headline follows the text, an email subject stays out of it", () => {
  assert.deepEqual(storyEdit({ headline: "One", body: "One\nmore" }, "Two\nmore"), { headline: "Two", body: "Two\nmore" });
  assert.deepEqual(storyEdit({ headline: "Subject", body: "Text" }, "Text 2"), { body: "Text 2" });
});

test("a cut headline never ends in half an emoji", () => {
  assert.equal(headlineFromStory("a".repeat(159) + "\u{1F525}\u{1F525}"), "a".repeat(159));
});

test("a story needs a reporter, a headline and text", () => {
  assert.equal(draftProblem(draft(), "", ""), "Choose a reporter.");
  assert.equal(draftProblem(draft({ headline: "" }), "r1", ""), "Add a headline.");
  assert.equal(draftProblem(draft(), "r1", ""), null);
});

test("rejecting several goes one by one, reloads once at the end, and keeps the failed ones", async () => {
  const calls: [string, boolean | undefined][] = [];
  let open = 0;
  const reject = async (id: string, _r: string, _n?: string, _t?: boolean, more?: boolean) => {
    assert.equal(++open, 1);
    calls.push([id, more]);
    await Promise.resolve();
    open--;
    if (id === "b") throw new Error("no");
    return true;
  };
  assert.deepEqual(await rejectSelection({ reject }, ["a", "b", "c"], "x", "", false), { done: ["a", "c"], failed: ["b"] });
  assert.deepEqual(calls, [["a", true], ["b", true], ["c", false]]);
});
