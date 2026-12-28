// Search across scripts (owner, 28 Dec 2026): "kota" finds कोटा and कोटा finds "kota". Both are brought to one rough
// sound key: the plain "a" goes, e/i and o/u count as one, sh/s, w/v, ph/f and z/j too. Spellings differ, so a few still miss.

const SOUND: Record<string, string> = {
  अ: "", आ: "", इ: "i", ई: "i", उ: "u", ऊ: "u", ऋ: "ri", ए: "i", ऐ: "i", ऑ: "u", ओ: "u", औ: "u", ऍ: "i",
  "ा": "", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "i", "ै": "i", "ॅ": "i", "ॉ": "u", "ो": "u", "ौ": "u",
  "ं": "n", "ँ": "n",
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "ch", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "f", ब: "b", भ: "bh", म: "m", य: "i", र: "r", ल: "l", ळ: "l", व: "v",
  श: "s", ष: "s", स: "s", ह: "h", "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};
const HINDI = /[\u0900-\u0963\u0966-\u097F]+/g;
const LATIN = /[a-z]+/g;

/** What both scripts share: m before a lip sound is written ं in Hindi, and a doubled letter counts once */
const settle = (key: string) => key.replace(/m(?=[pbf])/g, "n").replace(/ngh/g, "nh").replace(/(.)\1+/g, "$1");

export function hindiKey(word: string): string {
  // NFD keeps the dot of ड़ and ढ़ apart, however it was typed
  const text = word.normalize("NFD").replace(/ड\u093C/g, "र").replace(/ढ\u093C/g, "रह").replace(/ज्ञ/g, "ग्य").replace(/\u093C/g, "");
  let key = "";
  for (const letter of text) key += SOUND[letter] ?? "";
  return settle(key);
}

export function latinKey(word: string): string {
  return settle(word.toLowerCase()
    .replace(/c(?=[eiy])/g, "s").replace(/([^aeiou])e$/, (all, before: string) => (word.length > 3 ? before : all)) // police, but not "de"
    .replace(/chh/g, "ch").replace(/c(?!h)/g, "k").replace(/sh/g, "s").replace(/ph/g, "f")
    .replace(/x/g, "ks").replace(/q/g, "k").replace(/w/g, "v").replace(/z/g, "j")
    .replace(/a/g, "").replace(/[ey]/g, "i").replace(/o/g, "u"));
}

const keys = (text: string, script: RegExp, key: (word: string) => string) => ` ${(text.match(script) ?? []).map(key).join(" ")}`;

export interface SearchText { low: string; /** Sound keys of its Hindi and its English words, made when first needed */ hindi?: string; latin?: string }
export const searchText = (parts: (string | null | undefined)[]): SearchText => ({ low: parts.map((part) => part ?? "").join("\n").toLowerCase() });

/** Whether the text holds what was typed, as typed or in the other script (from the start of a word) */
export function searchFor(query: string): (text: SearchText) => boolean {
  const typed = query.trim().toLowerCase();
  if (!typed) return () => true;
  const words = typed.split(/\s+/).map((word) => {
    const hindi = /[\u0900-\u097F]/.test(word);
    const key = hindi ? hindiKey(word) : /^[a-z]+$/.test(word) ? latinKey(word) : "";
    // A shorter key ("kar" is kr) starts too many words
    return { word, hindi, key: key.length > 2 ? ` ${key}` : "" };
  });
  const mixed = words.some((one) => one.hindi) && words.some((one) => !one.hindi);
  const other = ({ hindi, key }: (typeof words)[number], text: SearchText) => !!key && (hindi
    ? (text.latin ??= keys(text.low, LATIN, latinKey))
    : (text.hindi ??= keys(text.low, HINDI, hindiKey))).includes(key);
  return (text) => text.low.includes(typed)
    || ((mixed || words.some((one) => other(one, text))) && words.every((one) => text.low.includes(one.word) || other(one, text)));
}
