// What a dropped message's text loses and gains on its way into the Story field (owner, 25 Dec 2026).

const EMOJI = /[\u{1F1E6}-\u{1F1FF}]{1,2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*/gu;
const KEYCAP = /([0-9#*])\uFE0F?\u20E3/g;
/** Signs Unicode counts as emoji but a story needs */
const SIGNS: Record<string, string> = { "‼": "!!", "⁉": "!?" };
/** ©, arrows, ☎ and ✔ say something in a story: they stay */
const KEPT = /^[©®™☎✔\u2190-\u21FF\u27A1\u2934\u2935\u2B05-\u2B07]/;
const hasWords = (line: string) => /[\p{L}\p{N}]/u.test(line);

/** WhatsApp's *bold* and ~strike~ marks around words (owner, 26 Dec 2026: "* Cordial Invitation *" once its emoji went).
 *  _italic_ stays: slugs are written with _. */
const MARKS = /(^|[\s(\[])([*~])\s*([^*~\n]*?[^\s*~])\s*\2(?=$|[\s.,!?:;)\]\u0964-])/gu;
const withoutMarks = (line: string) => line.replace(MARKS, "$1$3").replace(MARKS, "$1$3");

/** The text without emoji, and without WhatsApp's bold and strike marks. A line that held nothing else goes too; Hindi
 *  joiners, digits and every other line stay as sent. */
export function withoutEmoji(text: string): string {
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const plain = line.replace(KEYCAP, "$1").replace(EMOJI, (sign) => SIGNS[sign.charAt(0)] ?? (KEPT.test(sign) ? sign.charAt(0) : "\u0000"));
    if (plain === line) { lines.push(withoutMarks(line)); continue; }
    if (!hasWords(plain)) continue;
    // The gap the emoji leaves is closed; spaces elsewhere are not touched
    lines.push(withoutMarks(plain.replace(/\uFE0F/g, "").replace(/^(?:\s*\u0000)+\s*/, "").replace(/\s*(?:\u0000\s*)+$/, "").replace(/ *(?:\u0000 *)+/g, " ")));
  }
  return lines.join("\n");
}

export const SHORT_WORDS = 5;
/** So few words that something is probably missing ("Update") */
export const isShortStory = (text: string) => text.trim() !== "" && text.trim().split(/\s+/).filter(hasWords).length < SHORT_WORDS;
