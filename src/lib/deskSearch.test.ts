import assert from "node:assert/strict";
import { test } from "node:test";
import { hindiKey, latinKey, searchFor, searchText } from "./deskSearch";

const finds = (query: string, ...parts: string[]) => searchFor(query)(searchText(parts));

test("the same place or word in both scripts has one key", () => {
  for (const [latin, hindi] of [["kota", "कोटा"], ["Jaipur", "जयपुर"], ["udaipur", "उदयपुर"], ["Rajasthan", "राजस्थान"], ["police", "पुलिस"], ["modi", "मोदी"],
    ["chittorgarh", "चित्तौड़गढ़"], ["jodhpur", "जोधपुर"], ["ajmer", "अजमेर"], ["mumbai", "मुंबई"], ["singh", "सिंह"], ["jhunjhunu", "झुंझुनू"], ["sikar", "सीकर"], ["sharma", "शर्मा"], ["chaudhary", "चौधरी"]])
    assert.equal(latinKey(latin), hindiKey(hindi), `${latin} ${hindi}`);
});

test("search finds a story in the other script, both ways", () => {
  assert.ok(finds("kota", "कोटा में पुलिस की कार्रवाई"));
  assert.ok(finds("कोटा", "", "281226_KOTA_POLICE_AV_RAM"));
  assert.ok(finds("kota police", "कोटा में पुलिस की कार्रवाई"));
  assert.ok(finds("Rituraj कोटा", "Rituraj Sharma", "कोटा"));
  assert.ok(finds("chittorgarh", "चित्तौड़गढ़".normalize("NFC")));
});

test("what was found before still is, and unlike words are not", () => {
  assert.ok(finds("ota", "Kota news"));
  assert.ok(finds("कार्र", "पुलिस की कार्रवाई"));
  assert.ok(finds("  ", "anything"));
  assert.ok(!finds("kota", "जयपुर में बैठक"));
  assert.ok(!finds("jaipur", "Kota police"));
  assert.ok(!finds("a", "जयपुर"));
  assert.ok(!finds("kar", "मांग करने लगे"));
  assert.ok(!finds("kota police", "Kota news", "police"), "English words apart, as before");
});
