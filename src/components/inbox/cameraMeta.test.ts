import assert from "node:assert/strict";
import test from "node:test";
import { cameraDetails, otherDay, takeTurn, videoSize, lookAgainMs } from "./cameraMeta";
import { toCameraVideo } from "../../lib/apiItems";

test("sizes read as MB or GB, a card as a folder", () => {
  assert.equal(videoSize(48 * 1024 ** 3), "48.0 GB");
  assert.equal(videoSize(300 * 1024 ** 2), "300 MB");
  assert.equal(cameraDetails({ path: "2026/DECEMBER/22 DEC/CARD", modified: null, dir: true, bytes: null }), "In 22 DEC · Folder of clips");
});

test("the day before and after cross a month", () => {
  assert.equal(otherDay("2026-12-01", -1), "2026-11-30");
  assert.equal(otherDay("2026-12-31", 1), "2027-01-01");
});

test("an unknown match from the server is no match", () => {
  const raw = { path: "a", name: "a", shown_path: "a", dir: false };
  assert.equal(toCameraVideo({ ...raw, match: "new" }).match, null);
  assert.equal(toCameraVideo({ ...raw, match: "named" }).match, "named");
});

test("pictures are asked for one at a time, and a cancelled one is skipped", async () => {
  const ran: string[] = [];
  let first = () => {};
  takeTurn((done) => { ran.push("a"); first = done; });
  const cancel = takeTurn((done) => { ran.push("b"); done(); });
  takeTurn((done) => { ran.push("c"); done(); });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(ran, ["a"]);
  cancel();
  first();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(ran, ["a", "c"]);
});

test("looked for every 3 minutes for 10 minutes, then every 15 up to 4 hours", () => {
  const min = 60_000;
  assert.deepEqual([0, 9, 10, 239, 240].map((m) => lookAgainMs(m * min)), [3 * min, 3 * min, 15 * min, 15 * min, null]);
});
