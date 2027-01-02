import assert from "node:assert/strict";
import { test } from "node:test";
import { foldersOf, foldersPath, sizeText } from "./savedFolders";
import type { FtpFolder, IntakeItem } from "../types/desk";

test("the address holds only what is asked for", () => {
  assert.equal(foldersPath(null, " "), "/desk/ftp/folders");
  assert.equal(foldersPath({ day: "2027-01-01", district: "JPR" }, " bus & rail ", 50), "/desk/ftp/folders?day=2027-01-01&district=JPR&q=bus+%26+rail&offset=50");
});

test("sizes read well from nothing to terabytes", () => {
  assert.deepEqual([0, 5.25 * 1024 ** 2, 340 * 1024 ** 2, 1.2 * 1024 ** 3, 852 * 1024 ** 3, 1.8 * 1024 ** 4].map(sizeText), ["0 MB", "5.3 MB", "340 MB", "1.2 GB", "852 GB", "1.8 TB"]);
});

test("on sample data: days newest first, filtered by day, district and words", () => {
  const folder = (id: string, date: string, locationCode: string): FtpFolder => ({ id, itemId: id, slug: `S_${id}`, locationCode, date, attachmentIds: [], createdAt: `${date}T10:00:00Z` });
  const list = [folder("a", "2027-01-01", "JPR"), folder("b", "2027-01-02", "JPR"), folder("c", "2027-01-02", "TNK")];
  const ask = (filter: Parameters<typeof foldersOf>[2], words = "") => foldersOf(list, [] as IntakeItem[], filter, words, (c) => c, (f) => `/${f.slug}`);
  assert.deepEqual(ask(null).days.map((d) => [d.date, d.count, d.districts.length]), [["2027-01-02", 2, 2], ["2027-01-01", 1, 1]]);
  assert.deepEqual(ask({ day: "2027-01-02", district: "TNK" }).folders.map((f) => f.item_id), ["c"]);
  assert.deepEqual(ask(null, "s_A").folders.map((f) => f.item_id), ["a"]);
  assert.equal(ask({ day: "2027-01-02" }).total, 3); // the tree and the number stay those of everything
});
