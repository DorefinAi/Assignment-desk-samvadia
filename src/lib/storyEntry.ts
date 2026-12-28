import { District, StoryDraft } from "@/types/desk";
import { ReporterOption } from "@/providers/deskContext";
import { SUB_DISTRICTS } from "@/lib/subDistricts";

/** The backend's story types (models.STORY_TYPES). */
export const VISUAL_TYPES = [
  // No Visuals: the slug carries no type at all (owner, 26 Dec 2026)
  { value: "NONE", label: "No Visuals" },
  { value: "AV", label: "AV" },
  { value: "AVB", label: "AVB" },
  { value: "PKG", label: "PKG (package)" },
  { value: "SF", label: "SF" },
  { value: "WT", label: "WT (walkthrough)" },
  { value: "PTC", label: "PTC (piece to camera)" },
  { value: "BYTE", label: "BYTE" },
  { value: "LIVE", label: "LIVE" },
  { value: "TEXT", label: "TEXT" },
  { value: "BRIEF", label: "BRIEF" },
  { value: "121", label: "121 (one to one)" },
  { value: "VO", label: "VO (voice over)" },
  { value: "VOXPOP", label: "VOXPOP" },
  { value: "SPL", label: "SPL (special)" },
  { value: "GFX", label: "GFX" },
] as const;
export type VisualType = (typeof VISUAL_TYPES)[number]["value"];

export const HEADLINE_MAX = 160;
export const STORY_MAX = 40000;

/** Samvadia still stores a headline separately; the desk derives it from the first Story line. */
export function headlineFromStory(text: string): string {
  const lines = text.split(/\r?\n/).filter((part) => part.trim());
  // "-----" or "***" above the story is not its headline
  const line = (lines.find((part) => /[\p{L}\p{N}]/u.test(part)) ?? lines[0] ?? "").trim();
  if (line.length <= HEADLINE_MAX) return line;
  // Never cut an emoji in half: half of one cannot be saved
  const shortened = line.slice(0, HEADLINE_MAX).replace(/[\uD800-\uDBFF]$/, "");
  const space = shortened.lastIndexOf(" ");
  return (space >= 80 ? shortened.slice(0, space) : shortened).trim();
}

export function storyPatch(text: string): Pick<StoryDraft, "headline" | "body"> {
  return { headline: headlineFromStory(text), body: text };
}

/** Story text typed over an existing draft. A headline that is only the old first line follows the new one; a headline
 *  of its own (an email subject) stays, and is never written into the story (it would reach the feed). */
export function storyEdit(draft: Pick<StoryDraft, "headline" | "body">, text: string): Partial<Pick<StoryDraft, "headline" | "body">> {
  const headline = draft.headline.trim();
  return !headline || headline === headlineFromStory(draft.body) ? storyPatch(text) : { body: text };
}

/** The types a slug can carry: every one but No Visuals */
const SLUG_TYPES = new Set<string>(VISUAL_TYPES.map((t) => t.value).filter((v) => v !== "NONE"));

/** The slug without its visual type (No Visuals): the last _AV_-like part goes, the date and words stay */
export function withoutTypeInSlug(slug: string): string {
  const parts = slug.split("_");
  for (let n = parts.length - 1; n > 0; n--) {
    if (SLUG_TYPES.has(parts[n].toUpperCase())) return [...parts.slice(0, n), ...parts.slice(n + 1)].join("_");
  }
  return slug;
}

/** How many types one story can have (the backend's TYPES_MAX) */
export const TYPES_MAX = 4;

/** A story can have several types, kept joined as they stand in the slug: "AV_AVB" (owner, 28 Dec 2026) */
export const typeList = (value: string): string[] => value.split("_").filter(Boolean);

/** The types after a click in the list: No Visuals stands alone, the others keep the order they were picked in */
export function typesPicked(before: string, picked: string[]): string {
  if (picked.includes("NONE")) return before === "NONE" && picked.length > 1 ? picked.filter((type) => type !== "NONE").join("_") : "NONE";
  return picked.slice(0, TYPES_MAX).join("_");
}

/** Plain words as well ("PM_LIVE"): not taken for the type of a slug that no type was picked for */
const WORD_TYPES = new Set(["LIVE", "TEXT", "BRIEF", "BYTE", "121"]);

/** How many parts at the end of a slug name its reporter: the full name, its first words, or the code */
function namedAtEnd(upper: string[], names: string[]): number {
  const runs = names.map((name) => [...new Set(name.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean))]);
  for (let n = Math.min(4, upper.length - 1); n > 0; n--) {
    const end = upper.slice(-n);
    if (runs.some((words) => words.length >= n && end.every((part, i) => part === words[i]))) return n;
  }
  return 0;
}

/** A slug typed by hand or by the reporter, with its types changed to the ones picked now. One without a type gets them
 *  before the reporter's name, or at its end. reporter: their name and code. */
export function slugWithTypes(slug: string, before: string, now: string, reporter: string[]): string {
  if (!slug) return slug;
  const parts = slug.split("_");
  const upper = parts.map((part) => part.toUpperCase());
  const old = before === "NONE" ? [] : typeList(before);
  const next = now === "NONE" ? [] : typeList(now);
  const plainType = (part: string) => SLUG_TYPES.has(part) && !WORD_TYPES.has(part);
  const last = parts.length - namedAtEnd(upper, reporter); // a reporter whose code is VO is not a type
  let at = -1, end = -1;
  if (old.length) for (let n = last - old.length; n > 0 && at < 0; n--) if (old.every((type, i) => upper[n + i] === type)) { at = n; end = n + old.length; }
  if (at < 0) for (let n = last - 1; n > 0 && at < 0; n--) if (plainType(upper[n])) { at = n; end = n + 1; }
  if (at < 0) {
    if (now === "NONE") return withoutTypeInSlug(slug);
    at = end = last;
  } else { // types side by side are one block: AV_AVB
    while (at > 1 && plainType(upper[at - 1])) at--;
    while (end < last && plainType(upper[end])) end++;
  }
  const small = slug === slug.toLowerCase() && slug !== slug.toUpperCase();
  parts.splice(at, end - at, ...next.map((type) => (small ? type.toLowerCase() : type)));
  return parts.join("_");
}

/** A reporter code accepted by Samvadia: 2–16 ASCII letters/digits, unique among loaded reporters. */
export function reporterCode(name: string, reporters: Pick<ReporterOption, "slugCode">[]): string {
  const cleaned = name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const base = (cleaned.length >= 2 ? cleaned : "REP").slice(0, 16);
  const taken = new Set(reporters.map((r) => r.slugCode.toUpperCase()));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = String(n);
    const candidate = `${base.slice(0, 16 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Why the story is too long to send, null when it is not. It is never cut (owner, 25 Dec 2026) */
export function storyTooLong(text: string): string | null {
  const over = text.length - STORY_MAX;
  return over > 0 ? `The story is ${over.toLocaleString("en-IN")} ${over === 1 ? "character" : "characters"} over the limit of ${STORY_MAX.toLocaleString("en-IN")}. Nothing was cut; shorten it to send.` : null;
}

export function storyEntryProblem(visualType: string): string | null {
  const types = typeList(visualType);
  const listed = types.every((type) => SLUG_TYPES.has(type)) && new Set(types).size === types.length && types.length <= TYPES_MAX && types.join("_") === visualType;
  if (visualType && visualType !== "NONE" && !listed) return "Choose a listed visual type.";
  return null;
}

/** Sub-districts to suggest for a district: its places with a folder, its tehsils, and those its reporters already have */
export function subDistrictsOf(district: string, districts: Pick<District, "code" | "places">[], reporters: Pick<ReporterOption, "cityCode" | "subDistrict">[]): string[] {
  if (!district) return [];
  const names = [...(districts.find((d) => d.code === district)?.places ?? []).map((p) => p.name), ...(SUB_DISTRICTS[district] ?? []), ...reporters.filter((r) => r.cityCode === district).map((r) => r.subDistrict ?? "")];
  const seen = new Map(names.map((name) => name.trim()).filter(Boolean).reverse().map((name) => [name.toLocaleLowerCase(), name]));
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
