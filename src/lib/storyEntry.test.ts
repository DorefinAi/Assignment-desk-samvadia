import { test } from "node:test";
import assert from "node:assert/strict";
import { subDistrictsOf } from "./storyEntry";

test("sub-districts: the district's places and what its reporters have, each once, no other district's", () => {
  const districts = [{ code: "JJN", places: [{ folder: "CHIRAWA", name: "Chirawa" }, { folder: "PILANI", name: "Pilani" }] }, { code: "AJM" }];
  const reporters = [{ cityCode: "JJN", subDistrict: "chirawa " }, { cityCode: "JJN", subDistrict: "Khetri" }, { cityCode: "AJM", subDistrict: "Beawar" }, { cityCode: "JJN" }];
  assert.deepEqual(subDistrictsOf("JJN", districts, reporters), ["Chirawa", "Khetri", "Pilani"]);
  assert.deepEqual(subDistrictsOf("AJM", districts, reporters), ["Beawar"]);
  assert.deepEqual(subDistrictsOf("", districts, reporters), []);
});
