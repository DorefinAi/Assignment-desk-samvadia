import assert from "node:assert/strict";
import { test } from "node:test";
import { didText, duration, logPath, ordinal } from "./people";

test("times and places in words", () => {
  assert.deepEqual([0, 45, 60, 190, 47 * 60, 3 * 1440].map(duration), ["0 min", "45 min", "1 hr", "3 hr 10 min", "47 hr", "3 days"]);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"]);
});

test("an action the desk does not know is still readable", () => {
  assert.equal(didText("decision.approve"), "approved");
  assert.equal(didText("item.something_new"), "something new");
});

test("the log's address holds only the filters in use, and its place safely", () => {
  assert.equal(logPath({ person: "", kind: "", from: "", to: "" }), "/admin/log");
  const path = logPath({ person: "u1", kind: "stories", from: "2027-01-01", to: "" }, "2027-01-02T01:00:00+05:30|2|7");
  const q = new URLSearchParams(path.split("?")[1]);
  assert.deepEqual([q.get("user_id"), q.get("kind"), q.get("from"), q.get("to"), q.get("before")], ["u1", "stories", "2027-01-01", null, "2027-01-02T01:00:00+05:30|2|7"]);
});
