// The New story panel's rules: how dropped messages fill it, and what Send may change
import { test } from "node:test";
import assert from "node:assert/strict";
import { IntakeItem, StoryDraft } from "@/types/desk";
import { putBack, cameraToLink, cameraToTakeOff, EditedField, EMPTY_NEW_STORY, filesToLeaveOut, fillFromMessages, footageToLeaveOut, isFootageOff, isLeftOut, mergedAs, missingParts, slugAfterReporter, onlyTyped, refill, sameSender, sendProblem, slugOutdated, slugText, takeLatest, unchanged, wantedDraft } from "./newStoryDraft";
import { reviewPatch } from "./selectionReview";
import { activeSenderKey, groupBySender } from "./senderGroups";

const draft = (over: Partial<StoryDraft> = {}): StoryDraft => ({ headline: "Subject of the mail", body: "Two shops burnt.", category: "", locationCode: "SKR", priority: "normal", slug: "221226_SKR_FIRE_AV_RAM", slugEdited: false, ...over });
const story = (id: string, at: string, over: Partial<StoryDraft> = {}, rest: Partial<IntakeItem> = {}) =>
  ({ id, source: "whatsapp", sender: { name: "X", contact: "+911" }, receivedAt: at, stage: "new", rawText: "", attachments: [], messages: [], reporterId: "r1", draft: draft(over), ...rest }) as unknown as IntakeItem;
const A = "2026-12-22T05:00:00Z";
const B = "2026-12-22T05:10:00Z";
const none = new Set<EditedField>();

test("one dropped story, sent as it is, changes nothing: slug and email subject stay", () => {
  const item = story("a", A);
  const filled = fillFromMessages(EMPTY_NEW_STORY, [item], none, item);
  assert.equal(filled.story, "Two shops burnt.");
  assert.equal(filled.reporterId, "r1");
  assert.deepEqual(reviewPatch(item.draft, wantedDraft(item.draft, filled)), {});
});

test("several dropped in any order: text in time order, as Samvadia's merge makes it", () => {
  const late = story("b", B, { body: "Second." });
  const early = story("a", A, { body: "First." });
  assert.equal(fillFromMessages(EMPTY_NEW_STORY, [late, early], none, early).story, "First.\n\nSecond.");
});

test("a later drop never overwrites what the desk typed; new text is added at the end", () => {
  const next = story("b", B, { body: "Second.", slug: "OTHER" });
  const mine = { ...EMPTY_NEW_STORY, story: "Mine.", slug: "MY_SLUG", priority: "normal" as const };
  const filled = fillFromMessages(mine, [story("a", A), next], new Set<EditedField>(["story", "slug", "priority"]), next);
  assert.equal(filled.story, "Mine.\n\nSecond.");
  assert.equal(filled.slug, "MY_SLUG");
});

test("an edited text keeps an email subject as the headline", () => {
  assert.deepEqual(reviewPatch(draft(), wantedDraft(draft(), { ...EMPTY_NEW_STORY, story: "Three shops burnt.", slug: draft().slug, location: "SKR" })), { body: "Three shops burnt." });
});

test("an emptied slug or location is not saved as empty", () => {
  assert.deepEqual(reviewPatch(draft(), wantedDraft(draft(), { ...EMPTY_NEW_STORY, story: draft().body })), {});
});

test("photos alone, no reporter or no slug cannot be sent", () => {
  assert.ok(sendProblem({ story: " ", reporterId: "r1", newName: "", slug: "S" }));
  assert.ok(sendProblem({ story: "Text", reporterId: "", newName: "", slug: "S" }));
  assert.match(sendProblem({ story: "Text", reporterId: "r1", newName: "", slug: " " }) ?? "", /Generate/);
  assert.equal(sendProblem({ story: "Text", reporterId: "r1", newName: "", slug: "S" }), null);
});

test("one reporter's WhatsApp and Outlook are one chat; unknown senders stay apart", () => {
  const known = groupBySender([story("a", A), story("b", B, {}, { source: "outlook", sender: { name: "X", contact: "x@example.com" } as IntakeItem["sender"] })]);
  assert.equal(known.length, 1);
  assert.deepEqual(known[0].sources, ["whatsapp", "outlook"]);
  const unknown = groupBySender([story("a", A, {}, { reporterId: undefined }), story("b", B, {}, { reporterId: undefined, source: "outlook" })]);
  assert.equal(unknown.length, 2);
});

test("the open chat follows its story when a reporter is chosen", () => {
  assert.equal(activeSenderKey([story("a", A)], "a", "whatsapp:+911"), "reporter:r1");
});

const shown = (over = {}) => ({ ...EMPTY_NEW_STORY, story: "Two shops burnt.", slug: draft().slug, location: "SKR", reporterId: "r1", ...over });

test("a colleague's new text is shown, the desk's own text is kept aside, other edits stay", () => {
  const now = story("a", A, { body: "Three shops burnt." });
  const next = takeLatest(shown({ story: "Mine.", priority: "high" }), story("a", A), now);
  assert.equal(next.draft.story, "Three shops burnt.");
  assert.equal(next.draft.priority, "high");
  assert.equal(next.mine, "Mine.");
});

test("a change elsewhere leaves the desk's text in place, with nothing set aside", () => {
  const next = takeLatest(shown({ story: "Mine." }), story("a", A), story("a", A, { category: "Crime" }));
  assert.equal(next.draft.story, "Mine.");
  assert.equal(next.draft.category, "Crime");
  assert.equal(next.mine, null);
});

test("the desk's own upload is not a change; a new message, text or decision is", () => {
  const known = story("a", A);
  const one = { ...known, attachments: [{}] as IntakeItem["attachments"] };
  assert.ok(unchanged(known, one, 1));
  assert.ok(!unchanged(known, one)); // someone else's file
  assert.ok(!unchanged(known, { ...known, messages: [{}] as IntakeItem["messages"] }));
  assert.ok(!unchanged(known, story("a", A, { body: "New." })));
  assert.ok(!unchanged(known, { ...known, stage: "published" }));
});

test("stories of two reporters never go together; one reporter's two channels do", () => {
  const mail = { source: "outlook", sender: { name: "X", contact: "x@example.com" } } as Partial<IntakeItem>;
  assert.ok(sameSender([story("a", A), story("b", B, {}, mail)]));
  assert.ok(!sameSender([story("a", A), story("b", B, {}, { ...mail, reporterId: "r2" })]));
  assert.ok(sameSender([story("a", A, {}, { reporterId: undefined }), story("b", B, {}, { reporterId: undefined })]));
});

test("when the only message is decided elsewhere, what the desk typed stays", () => {
  const left = onlyTyped(shown({ story: "Mine." }), new Set<EditedField>(["story"]));
  assert.equal(left.story, "Mine.");
  assert.equal(left.slug, "");
});

const folder = (path: string | null) => ({ footage: { status: "found", path, files: [], bytes: 0, checkedAt: null, waitUntil: null } }) as Partial<IntakeItem>;

test("a folder or visual type someone else set is a change, and is shown", () => {
  const known = story("a", A);
  assert.ok(!unchanged(known, story("a", A, {}, folder("/Ajmer/x"))));
  assert.ok(!unchanged(known, story("a", A, {}, { visualType: "PKG" })));
  const next = takeLatest(shown({ visualType: "AV" }), story("a", A, {}, { visualType: "AV" }), story("a", A, {}, { visualType: "PKG", ...folder("/Ajmer/x") }));
  assert.equal(next.draft.visualType, "PKG");
  assert.equal(next.draft.footagePath, "/Ajmer/x");
});

test("a message that left takes its folder and details with it; what the desk chose stays", () => {
  const a = story("a", A);
  const b = story("b", B, { category: "Crime", body: "Second." }, { visualType: "PKG", ...folder("/Ajmer/b") });
  const none = new Set<EditedField>();
  const both = fillFromMessages(EMPTY_NEW_STORY, [a, b], none);
  assert.equal(both.footagePath, "/Ajmer/b");
  const left = refill(both, [a, b], [a], none);
  assert.equal(left.draft.footagePath, null);
  assert.equal(left.draft.visualType, "");
  assert.equal(left.draft.story, a.draft.body);
  assert.equal(left.mine, null);
  const own = refill({ ...both, footagePath: "/Ajmer/mine" }, [a, b], [a], new Set<EditedField>(["footagePath"]));
  assert.equal(own.draft.footagePath, "/Ajmer/mine");
});

test("a combined story is compared with the pieces: details changed on the way are caught, a slug it was given is not", () => {
  const a = story("a", A, { body: "One." });
  const b = story("b", B, { body: "Two." });
  const made = story("a", A, { body: "One.\n\nTwo." });
  assert.ok(unchanged(mergedAs([a, b], made), made));
  const theirs = story("a", A, { body: "One.\n\nTwo.", category: "Crime" });
  assert.ok(!unchanged(mergedAs([a, b], theirs), theirs));
  const bare = story("a", A, { body: "One.", slug: "" });
  assert.ok(unchanged(mergedAs([bare, b], made), made));
});

test("with two folders the panel shows the one the merge keeps, whatever order they were dropped in", () => {
  const a = story("a", "2026-12-22T04:30:00Z");
  const two = story("b", "2026-12-22T04:40:00Z", {}, folder("/Ajmer/two"));
  const three = story("c", "2026-12-22T04:50:00Z", {}, folder("/Ajmer/three"));
  assert.equal(fillFromMessages(EMPTY_NEW_STORY, [a, three, two], new Set()).footagePath, "/Ajmer/two");
});

test("a file or visual type that changed while combining is caught", () => {
  const a = story("a", A, { body: "One." });
  const b = story("b", B, { body: "Two." });
  const made = story("a", A, { body: "One.\n\nTwo." });
  assert.ok(!unchanged(mergedAs([a, b], { ...made, visualType: "PKG" }), { ...made, visualType: "PKG" }));
  const more = { ...made, attachments: [{}] as IntakeItem["attachments"] };
  assert.ok(!unchanged(mergedAs([a, b], more), more));
});

test("a generated slug is out of date once the reporter, location or type changed, a typed one never is", () => {
  const parts = { reporterId: "r1", location: "SKR", visualType: "" };
  const now = { ...EMPTY_NEW_STORY, ...parts, slug: "MADE" };
  assert.equal(slugOutdated({ slug: "MADE", parts }, now), false);
  assert.equal(slugOutdated({ slug: "MADE", parts }, { ...now, reporterId: "r2" }), true);
  assert.equal(slugOutdated({ slug: "MADE", parts }, { ...now, location: "JPR" }), true);
  assert.equal(slugOutdated({ slug: "MADE", parts }, { ...now, visualType: "PKG" }), true);
  assert.equal(slugOutdated({ slug: "MADE", parts }, { ...now, slug: "TYPED", location: "JPR" }), false);
  assert.equal(slugOutdated(null, now), false);
});

test("a slug is made from the email's subject too, and from a story typed by the desk as it is", () => {
  const mail = story("a", A);
  assert.equal(slugText([mail], fillFromMessages(EMPTY_NEW_STORY, [mail], new Set<EditedField>())).startsWith(`${mail.draft.headline}\n`), true);
  assert.equal(slugText([], { ...EMPTY_NEW_STORY, story: "Typed here" }), "Typed here");
});

test("drive 19 videos picked here stay when messages change, and only the missing ones are linked", () => {
  const video = (path: string) => ({ path, name: path }) as never;
  const draft = { ...EMPTY_NEW_STORY, camera: [video("a"), video("b")] };
  assert.deepEqual(onlyTyped(draft, new Set()).camera, draft.camera);
  assert.deepEqual(cameraToLink(draft, { camera: [{ path: "a" } as never] }), [video("b")]);
  assert.equal(cameraToLink(draft, { camera: undefined }).length, 2);
  assert.deepEqual(cameraToLink(EMPTY_NEW_STORY, { camera: [] }), []);
});

test("files taken off here stay out, the ones put back go with the story, and nothing is saved when nothing changed", () => {
  const item = { attachments: [{ id: "a" }, { id: "b", leftOut: true }, { id: "c" }] } as unknown as IntakeItem;
  assert.equal(filesToLeaveOut(EMPTY_NEW_STORY, item), null);
  assert.deepEqual(filesToLeaveOut({ leftOut: { a: true } }, item), ["a", "b"]);
  assert.deepEqual(filesToLeaveOut({ leftOut: { b: false } }, item), []);
  assert.equal(filesToLeaveOut({ leftOut: { a: true, a2: true, b: true } }, { attachments: [{ id: "a", leftOut: true }] as never }), null);
  assert.equal(isLeftOut({ leftOut: { b: false } }, { id: "b", leftOut: true }), false);
  assert.deepEqual(onlyTyped({ ...EMPTY_NEW_STORY, leftOut: { a: true } }, new Set()).leftOut, { a: true });
});

test("a drive 19 video that came with the message and was taken off is unlinked only while it is on the story", () => {
  assert.deepEqual(cameraToTakeOff({ cameraOff: ["a", "z"] }, { camera: [{ path: "a" }, { path: "b" }] as never }), ["a"]);
  assert.deepEqual(cameraToTakeOff({}, { camera: [{ path: "a" }] as never }), []);
});

test("Use latest keeps the files and videos taken off here", () => {
  const item = story("a", A);
  const mine = { ...fillFromMessages(EMPTY_NEW_STORY, [item], none, item), leftOut: { f1: true }, cameraOff: ["v1"] };
  const next = refill(mine, [item], [item, story("b", B)], none).draft;
  assert.deepEqual([next.leftOut, next.cameraOff], [{ f1: true }, ["v1"]]);
  const latest = takeLatest(mine, item, story("a", A, { body: "New text." })).draft;
  assert.deepEqual([latest.leftOut, latest.cameraOff], [{ f1: true }, ["v1"]]);
});

test("a footage file taken off here stays out, one put back comes in, and another folder's choice is not used", () => {
  const footage = { path: "/CHURU/DEC/241226/GAS", leftOut: ["old.mp4"] };
  assert.equal(footageToLeaveOut({}, footage), null);
  assert.equal(footageToLeaveOut({ footageOff: { "/CHURU/DEC/241226/OTHER/1.mp4": true } }, footage), null);
  const draft = { footageOff: { "/CHURU/DEC/241226/GAS/BYTES/1.mp4": true, "/CHURU/DEC/241226/GAS/old.mp4": false } };
  assert.deepEqual(footageToLeaveOut(draft, footage), ["BYTES/1.mp4"]);
  assert.equal(isFootageOff(draft, footage, "BYTES/1.mp4"), true);
  assert.equal(isFootageOff(draft, footage, "old.mp4"), false);
  assert.equal(isFootageOff({}, footage, "old.mp4"), true);
  assert.equal(footageToLeaveOut(draft, { path: null }), null);
});

test("the new reporter's sub-district stays when the messages change or leave", () => {
  const typed = { ...EMPTY_NEW_STORY, newName: "Naya", subDistrict: { district: "JJN", name: "Khetri" } };
  const [a, b] = [story("a", A), story("b", B)];
  assert.deepEqual(refill(typed, [a, b], [a], none).draft.subDistrict, typed.subDistrict);
  assert.deepEqual(refill(typed, [a], [], none).draft.subDistrict, typed.subDistrict);
  assert.deepEqual(onlyTyped(typed, none).subDistrict, typed.subDistrict);
});

test("another reporter clears a generated or reporter-sent slug; a typed one stays; no reporter, no slug", () => {
  assert.equal(slugAfterReporter("251226_JPR_X_AV_RAM", false, true), "");
  assert.equal(slugAfterReporter("MY_SLUG", true, true), "MY_SLUG");
  assert.equal(slugAfterReporter("MY_SLUG", true, false), "");
});

test("what is missing is listed in the form's order", () => {
  assert.deepEqual(missingParts({ story: "", reporterId: "", newName: "", slug: " " }, false), ["Slug", "Story", "Reporter", "Save in folder"]);
  assert.deepEqual(missingParts({ story: "x", reporterId: "", newName: "Naya", slug: "S" }, true), []);
});

test("a story over the limit cannot be sent", () => {
  assert.match(sendProblem({ story: "x".repeat(40001), reporterId: "r1", newName: "", slug: "S" }) ?? "", /over the limit/);
});

test("an emoji-only first line is neither text nor headline, and the dropped copy is not the desk's own text", () => {
  const item = story("a", A, { headline: "🙏", body: "🙏\nबस पलटी, दस घायल" });
  const filled = fillFromMessages(EMPTY_NEW_STORY, [item], none, item);
  assert.equal(filled.story, "बस पलटी, दस घायल");
  assert.equal(wantedDraft(item.draft, filled).headline, "बस पलटी, दस घायल");
  assert.equal(takeLatest(filled, item, story("a", A, { headline: "🙏", body: "🙏\nनया पाठ" })).mine, null);
});

test("a slug cleared by the desk does not come back with a colleague's other change", () => {
  assert.equal(takeLatest(shown({ slug: "" }), story("a", A), story("a", A, { category: "Crime" })).draft.slug, "");
});

test("a story marked as having no footage says so in the panel", () => {
  const item = story("a", A, {}, { footage: { status: "none", path: null } as never });
  assert.equal(fillFromMessages(EMPTY_NEW_STORY, [item], none, item).noFootage, true);
});

test("a story looked for again since loses its no-footage mark; the desk's own X stays", () => {
  const nothing = { footage: { status: "none", path: null } as never }, found = { footage: { status: "found", path: "/Ajmer/x" } as never };
  const [was, now] = [story("a", A, {}, nothing), story("a", A, {}, found)];
  assert.ok(!unchanged(was, now));
  assert.ok(!unchanged(was, story("a", A, {}, { footage: { status: "waiting", path: null } as never })));
  const next = takeLatest(fillFromMessages(EMPTY_NEW_STORY, [was], new Set<EditedField>(), was), was, now).draft;
  assert.equal(next.noFootage, undefined);
  assert.equal(next.footagePath, "/Ajmer/x");
  const off = takeLatest(shown({ noFootage: true, footagePath: null }), story("a", A, {}, found), story("a", A, { category: "Crime" }, found)).draft;
  assert.equal(off.noFootage, true);
  assert.equal(off.footagePath, null);
});

test("a message added once more brings back only what was taken off it", () => {
  const item = story("a", A, {}, { attachments: [{ id: "f1" }, { id: "f2" }, { id: "f3", leftOut: true }] as never });
  const back = putBack(shown({ leftOut: { f2: true, other: true } }), item);
  assert.equal(back.count, 2);
  assert.deepEqual(back.draft.leftOut, { f2: false, f3: false, other: true });
  assert.equal(putBack(back.draft, item).count, 0);
});

test("a message added once more brings back its FTP footage, only while its folder is in the story", () => {
  const footage = { path: "Kota/RAID", files: [{ name: "a.mp4" }, { name: "b.mp4" }], leftOut: ["b.mp4"] };
  const item = story("a", A, {}, { attachments: [], footage } as never);
  const back = putBack(shown({ footagePath: "Kota/RAID" }), item);
  assert.equal(back.count, 1);
  assert.equal(putBack(back.draft, item).count, 0);
  assert.equal(putBack(shown({ footagePath: null }), item).count, 0);
});

test("a camera video a failed Send took off already is linked again", () => {
  const video = { path: "cam/a.mp4", name: "a.mp4" };
  const was = story("a", A, {}, { attachments: [], camera: [video] } as never);
  const now = story("a", A, {}, { attachments: [], camera: [] } as never);
  const back = putBack(shown({ cameraOff: ["cam/a.mp4"] }), now, was);
  assert.equal(back.count, 1);
  assert.deepEqual([back.draft.cameraOff, back.draft.camera], [[], [video]]);
  assert.equal(putBack(shown({ cameraOff: ["cam/a.mp4"] }), was).draft.camera?.length ?? 0, 0);
});

test("a draft whose reporter was emptied takes the reporter of a known reporter's message (owner, 26 Dec 2026)", () => {
  const empty = { ...EMPTY_NEW_STORY, story: "typed" };
  const filled = fillFromMessages(empty, [story("a", A, {}, { reporterId: "r9" })], new Set<EditedField>(["reporter", "story"]));
  assert.equal(filled.reporterId, "r9");
  const chosen = fillFromMessages({ ...empty, reporterId: "r2" }, [story("a", A, {}, { reporterId: "r9" })], new Set<EditedField>(["reporter"]));
  assert.equal(chosen.reporterId, "r2");  // one the desk chose stays
});
