import { test } from "node:test";
import assert from "node:assert/strict";
import { isHelperFile } from "./footageFiles";

test("the editing software's own files are not footage", () => {
  for (const name of ["a.mp4.ewc2", "A.MP4.EWC2", "x.ese2", "Thumbs.db", "desktop.ini", ".DS_Store", ".nomedia"]) assert.equal(isHelperFile(name), true, name);
  for (const name of ["a.mp4", "ewc2.mp4", "note.pdf", "BYTES/b.jpg"]) assert.equal(isHelperFile(name), false, name);
});
