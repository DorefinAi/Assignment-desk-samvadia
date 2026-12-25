// Which folder a New story goes to, and the draft that survives a reload
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveFolder } from "./saveFolder";
import { inKeptDraft, keepDraft, keptDraft, KeptDraft } from "./draftKeep";
import { EMPTY_NEW_STORY } from "./newStoryDraft";

const baran = { code: "BRN", name: "Baran" } as never;
const base = { picked: "", location: "", story: baran, reporterChanged: false, reporter: "BRN" };

test("the desk's pick, then a changed Location, then the story's own district, then the reporter's", () => {
  assert.equal(saveFolder({ ...base, picked: "JPR", location: "KOT" }).code, "JPR");
  assert.equal(saveFolder({ ...base, location: "KOT" }).code, "KOT");
  assert.equal(saveFolder(base).code, "BRN");
  assert.equal(saveFolder({ ...base, story: null, reporter: "TNK" }).code, "TNK");
});
test("another reporter picked: their district, not the old one's", () => {
  assert.equal(saveFolder({ ...base, reporterChanged: true, reporter: "TNK" }).code, "TNK");
});
test("nothing known: no folder is guessed", () => {
  assert.equal(saveFolder({ ...base, story: null, reporter: "" }).code, "");
});

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const kept: KeptDraft = { who: "Asha", draft: { ...EMPTY_NEW_STORY, story: "Fire" }, edited: ["story"], dropped: [{ id: "a" } as never], seen: null, ownFiles: 0, linkedHere: ["v"], approving: null, made: null, pinned: false, mine: null, target: null, clientId: "c1", filing: "KOT", noDistrict: false, files: 2 };

test("a kept draft comes back whole, only for the same person, and is gone once cleared", () => {
  const m = memory();
  keepDraft(kept, m);
  assert.deepEqual(keptDraft("Asha", m), kept);
  assert.equal(keptDraft("Ravi", m), null);
  keepDraft(null, m);
  assert.equal(keptDraft("Asha", m), null);
});
test("a broken or missing copy is ignored, and full storage does not stop the desk", () => {
  assert.equal(keptDraft("Asha", { ...memory(), getItem: () => "{oops" }), null);
  assert.doesNotThrow(() => keepDraft(kept, { ...memory(), setItem: () => { throw new Error("full"); } }));
});

test("after a first Send saved the reporter, the folder that was on screen stays", () => {
  const first = saveFolder({ ...base, reporterChanged: true, reporter: "TNK" }).code;
  assert.equal(saveFolder({ ...base, picked: first, reporterChanged: false }).code, "TNK");
});

test("the reporter emptied: no folder, unless one is picked", () => {
  assert.equal(saveFolder({ ...base, cleared: true }).code, "");
  assert.equal(saveFolder({ ...base, cleared: true, picked: "JPR" }).code, "JPR");
});
test("a message in the open draft is known as such", () => {
  const m = memory();
  assert.equal(inKeptDraft("Asha", "a", m), false);
  keepDraft(kept, m);
  assert.equal(inKeptDraft("Asha", "a", m), true);
  assert.equal(inKeptDraft("Asha", "b", m), false);
});
