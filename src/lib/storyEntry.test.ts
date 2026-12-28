import { test } from "node:test";
import assert from "node:assert/strict";
import { subDistrictsOf } from "./storyEntry";
import { SUB_DISTRICTS } from "./subDistricts";

test("sub-districts: the district's places and what its reporters have, each once, no other district's", () => {
  const districts = [{ code: "MP", places: [{ folder: "CHIRAWA", name: "Chirawa" }, { folder: "PILANI", name: "Pilani" }] }, { code: "HR" }];
  const reporters = [{ cityCode: "MP", subDistrict: "chirawa " }, { cityCode: "MP", subDistrict: "Khetri" }, { cityCode: "HR", subDistrict: "Beawar" }, { cityCode: "MP" }];
  assert.deepEqual(subDistrictsOf("MP", districts, reporters), ["Chirawa", "Khetri", "Pilani"]);
  assert.deepEqual(subDistrictsOf("HR", districts, reporters), ["Beawar"]);
  assert.deepEqual(subDistrictsOf("", districts, reporters), []);
});

test("sub-districts: a district's own tehsils, with a folder place or a reporter's spelling of one listed once", () => {
  const jjn = subDistrictsOf("JJN", [{ code: "JJN", places: [{ folder: "SINGHANA", name: "Singhana" }, { folder: "PILANI", name: "Pilani" }] }], [{ cityCode: "JJN", subDistrict: "khetri" }]);
  assert.deepEqual(jjn, [...SUB_DISTRICTS.JJN, "Singhana"].sort((a, b) => a.localeCompare(b)));
  assert.ok(subDistrictsOf("AJM", [], []).includes("Kekri"));
});

test("sub-districts: every list has names, each once, none longer than the box takes", () => {
  assert.equal(Object.keys(SUB_DISTRICTS).length, 44);
  for (const [code, names] of Object.entries(SUB_DISTRICTS)) {
    assert.ok(names.length > 0 && names.every((name) => name === name.trim() && name.length > 0 && name.length <= 80), code);
    assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length, code);
  }
});

test("several types: picked like tags, and the slug follows (owner, 28 Dec 2026)", async () => {
  const { slugWithTypes: slug, storyEntryProblem: problem, typesPicked: pick } = await import("./storyEntry");
  assert.equal(pick("AV", ["AV", "AVB"]), "AV_AVB");
  assert.equal(pick("AV_AVB", ["AV", "AVB", "NONE"]), "NONE");
  assert.equal(pick("NONE", ["NONE", "PKG"]), "PKG");
  assert.equal(pick("AV", []), "");
  assert.equal(slug("281226_JPR_BUS_AV_RAM", "AV", "AV_AVB", ["Ram Lal", "RAM"]), "281226_JPR_BUS_AV_AVB_RAM");
  assert.equal(slug("281226_JPR_BUS_AV_AVB_RAM", "AV_AVB", "AVB", ["Ram Lal", "RAM"]), "281226_JPR_BUS_AVB_RAM");
  assert.equal(slug("281226_JPR_BUS_AV_AVB_RAM", "AV_AVB", "NONE", ["Ram Lal", "RAM"]), "281226_JPR_BUS_RAM");
  assert.equal(slug("281226_jpr_bus_av_ram", "", "PKG_GFX", []), "281226_jpr_bus_pkg_gfx_ram");
  assert.equal(slug("281226_JPR_BUS_RAM", "", "AV", ["Ram Lal", "RAM"]), "281226_JPR_BUS_AV_RAM");
  assert.equal(slug("281226_JPR_BUS", "NONE", "AV", ["Ram Lal", "RAM"]), "281226_JPR_BUS_AV");
  assert.equal(slug("281226_JPR_PM_LIVE_RAM", "", "AV", ["Ram Lal", "RAM"]), "281226_JPR_PM_LIVE_AV_RAM");
  const two = ["Subhash Trivedi Trivedi", "SUBHASH"];
  assert.equal(slug("281226_PAL_BUS_SUBHASH_TRIVEDI", "NONE", "AV", two), "281226_PAL_BUS_AV_SUBHASH_TRIVEDI");
  assert.equal(slug("281226_JPR_PM_LIVE_AV_RAM", "", "PKG", ["Ram Lal", "RAM"]), "281226_JPR_PM_LIVE_PKG_RAM");
  assert.equal(slug("281226_JPR_BUS_AV_AVB_RAM", "AV", "NONE", ["Ram Lal", "RAM"]), "281226_JPR_BUS_RAM");
  assert.equal(slug("281226_JPR_BUS_AV_VO", "AV", "PKG", ["Rituraj Sharma", "VO"]), "281226_JPR_BUS_PKG_VO");
  assert.equal(slug("", "", "AV", ["Ram Lal", "RAM"]), "");
  for (const good of ["", "NONE", "AV", "AV_AVB", "VO_VOXPOP_SPL_GFX"]) assert.equal(problem(good), null, good);
  for (const bad of ["AV_AV", "AV_NONE", "AV_", "XYZ", "AV_AVB_PKG_VO_GFX"]) assert.ok(problem(bad), bad);
});

test("No Visuals takes the type out of any slug, and only the type (owner, 26 Dec 2026)", async () => {
  const { withoutTypeInSlug, VISUAL_TYPES: types } = await import("./storyEntry");
  assert.equal(types[0].value, "NONE");
  assert.equal(types[0].label, "No Visuals");
  assert.equal(withoutTypeInSlug("261226_JPR_BUS_HADSA_AV_RAM"), "261226_JPR_BUS_HADSA_RAM");
  assert.equal(withoutTypeInSlug("261226_jpr_live_mela_avb_ram"), "261226_jpr_live_mela_ram");
  assert.equal(withoutTypeInSlug("261226_JPR_BUS_HADSA_RAM"), "261226_JPR_BUS_HADSA_RAM");
});
