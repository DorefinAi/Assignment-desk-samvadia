import { District, StoryDraft } from "@/types/desk";
import { ReporterOption } from "@/providers/deskContext";
import { SUB_DISTRICTS } from "@/lib/subDistricts";

/** The backend's story types (models.STORY_TYPES). */
export const VISUAL_TYPES = [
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
] as const;
export type VisualType = (typeof VISUAL_TYPES)[number]["value"];

export const HEADLINE_MAX = 160;
export const STORY_MAX = 20000;

/** Samvadia still stores a headline separately; the desk derives it from the first Story line. */
export function headlineFromStory(text: string): string {
  const line = text.split(/\r?\n/).find((part) => part.trim())?.trim() ?? "";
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

export function storyEntryProblem(visualType: string): string | null {
  if (visualType && !VISUAL_TYPES.some((t) => t.value === visualType)) return "Choose a listed visual type.";
  return null;
}

/** Sub-districts to suggest for a district: its places with a folder, its tehsils, and those its reporters already have */
export function subDistrictsOf(district: string, districts: Pick<District, "code" | "places">[], reporters: Pick<ReporterOption, "cityCode" | "subDistrict">[]): string[] {
  if (!district) return [];
  const names = [...(districts.find((d) => d.code === district)?.places ?? []).map((p) => p.name), ...(SUB_DISTRICTS[district] ?? []), ...reporters.filter((r) => r.cityCode === district).map((r) => r.subDistrict ?? "")];
  const seen = new Map(names.map((name) => name.trim()).filter(Boolean).reverse().map((name) => [name.toLocaleLowerCase(), name]));
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
