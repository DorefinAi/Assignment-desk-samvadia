import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSlug, typedSlugText } from "./slug";

test("a reporter's own slug is left exactly as it is", () => {
  for (const slug of ["221226_Jpr_Bus_Hadsa_avb_Younus", "BUS_HADSA", `221226_JPR_${"LONG_".repeat(20)}AV_RAM`]) assert.equal(cleanSlug(slug), slug);
});

test("signs and spaces become one underscore, none at the ends", () => {
  assert.equal(cleanSlug("22-12 Jpr  bus__hadsa_"), "22_12_Jpr_bus_hadsa");
});

test("only English can be typed in a slug: Hindi goes and is said, signs become _", () => {
  assert.deepEqual(typedSlugText("TEST SLUG a/b"), { slug: "TEST_SLUG_a_b", dropped: false });
  assert.deepEqual(typedSlugText("test_हिंदीab"), { slug: "test_ab", dropped: true });
  assert.deepEqual(typedSlugText("हिंदी"), { slug: "", dropped: true });
});
