import assert from "node:assert/strict";
import { test } from "node:test";
import { addNotice, Notice, NOTICES_MAX, NoticeTone } from "./notices";

const add = (list: Notice[], id: number, tone: NoticeTone, text = `t${id}`) => addNotice(list, { id, text, tone });
const ids = (list: Notice[]) => list.map((one) => one.id);

test("toasts line up in order, and an error stays when others come", () => {
  assert.deepEqual(ids(add(add(add([], 1, "error"), 2, "success"), 3, "warning")), [1, 2, 3]);
});

test("the same text again is one toast, at the end", () => {
  assert.deepEqual(ids(add(add(add([], 1, "warning", "same"), 2, "success"), 3, "warning", "same")), [2, 3]);
});

test("too many: the oldest that fades goes, an error never does", () => {
  let list = add(add([], 1, "error"), 2, "success");
  for (let id = 3; id <= NOTICES_MAX + 1; id++) list = add(list, id, "attention");
  assert.deepEqual(ids(list), [1, 3, 4, 5, 6]);
  assert.deepEqual(ids(add(list, 7, "error")), [1, 3, 4, 5, 6, 7]);
});
