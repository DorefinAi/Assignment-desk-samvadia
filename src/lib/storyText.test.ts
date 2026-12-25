// Emoji leave a dropped story, everything else stays; short and too-long stories are said, never cut
import { test } from "node:test";
import assert from "node:assert/strict";
import { isShortStory, withoutEmoji } from "./storyText";
import { headlineFromStory, STORY_MAX, storyEntryProblem, storyTooLong } from "./storyEntry";

test("emoji go, and a line that held nothing else goes with them", () => {
  assert.equal(withoutEmoji("🙏\nजयपुर में आग 🔥 लगी\n👨‍👩‍👧 🇮🇳\nदमकल पहुंची 👍🏽"), "जयपुर में आग लगी\nदमकल पहुंची");
  assert.equal(withoutEmoji("🙏"), "");
});
test("Hindi joiners, digits, signs, blank lines and spaces are left alone", () => {
  for (const text of ["क्‍या श्री‌मान", "10 * 2 # 5", "© 2026 ™", "जयपुर↔दिल्ली", "सेंसेक्स ↗ 500", "☎ 0141", "☎", "एक\n\nदो", "  A  B  ", "-----"]) assert.equal(withoutEmoji(text), text);
  assert.equal(withoutEmoji("1️⃣ पहला"), "1 पहला");
});
test("the headline is the first line with words in it", () => {
  assert.equal(headlineFromStory("-----\n***\nबस पलटी"), "बस पलटी");
});
test("a very short story is said", () => {
  assert.equal(isShortStory("Update"), true);
  assert.equal(isShortStory(""), false);
  assert.equal(isShortStory("जयपुर में बस पलटी, दस घायल"), false);
});
test("over 40,000 characters: how many over, nothing cut", () => {
  assert.equal(STORY_MAX, 40000);
  assert.equal(storyTooLong("x".repeat(40000)), null);
  assert.match(storyTooLong("x".repeat(40459)) ?? "", /459 characters over/);
  assert.equal(typeof storyEntryProblem, "function");
});

test("WhatsApp's bold and strike marks go; a sum, a separator and a slug's _ stay (owner, 26 Dec 2026)", () => {
  assert.equal(withoutEmoji("*🙏 Cordial Invitation 🙏*"), "Cordial Invitation");
  assert.equal(withoutEmoji("*जयपुर* में ~पुराना~ बयान"), "जयपुर में पुराना बयान");
  assert.equal(withoutEmoji("5*3=15\n* * *\n251226_JPR_X_AV_RAM"), "5*3=15\n* * *\n251226_JPR_X_AV_RAM");
});
