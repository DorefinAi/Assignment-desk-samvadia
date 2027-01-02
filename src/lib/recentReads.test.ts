import assert from "node:assert/strict";
import { test } from "node:test";
import { changesSoFar, forgetReads, FRESH_MS, recentRead, rememberRead } from "./recentReads";

test("an answer is used again for a minute, then asked anew", () => {
  rememberRead("me /desk/profile", { approved: 3 }, 7, 1000);
  assert.deepEqual(recentRead("me /desk/profile", 1000 + FRESH_MS - 1), { data: { approved: 3 }, answer: 7, at: 1000 });
  assert.equal(recentRead("me /desk/profile", 1000 + FRESH_MS), null);
  assert.equal(recentRead("somebody else /desk/profile", 1001), null);
  assert.ok(recentRead("me /desk/profile", 1000 + FRESH_MS, FRESH_MS * 5)); // what changes slowly may be kept longer
});

test("only the latest answers are kept", () => {
  for (let n = 0; n < 80; n++) rememberRead(`k${n}`, n, n, 5000);
  assert.equal(recentRead("k0", 5000), null);
  assert.equal(recentRead("k79", 5000)?.data, 79);
});

test("a change made here forgets what was read, also an answer that was on its way", () => {
  rememberRead("board", 5, 1, 1000);
  const asked = changesSoFar();
  forgetReads(); // a story was approved
  assert.equal(recentRead("board", 1001), null);
  rememberRead("board", 5, 2, 1002, asked); // counted before the approval
  assert.equal(recentRead("board", 1003), null);
  rememberRead("board", 6, 3, 1004);
  assert.equal(recentRead("board", 1005)?.data, 6);
});

test("how long an answer is good for may depend on it", () => {
  const fresh = (data: unknown) => ((data as { connected: boolean }).connected ? 5000 : 0);
  rememberRead("drive", { connected: false }, 1, 1000);
  assert.equal(recentRead("drive", 1000, fresh), null);
  rememberRead("drive", { connected: true }, 2, 1000);
  assert.ok(recentRead("drive", 5999, fresh));
});
