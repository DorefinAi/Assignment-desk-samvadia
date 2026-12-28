import { Attachment, CameraVideo, Footage, IntakeItem, Priority, StoryDraft } from "@/types/desk";
import { headlineFromStory, storyEdit, storyTooLong } from "@/lib/storyEntry";
import { withoutEmoji } from "@/lib/storyText";
import { keepEdits, proposedStory, sameStory, storedDraft } from "./selectionReview";

export interface NewStoryDraftState {
  slug: string;
  story: string;
  reporterId: string;
  newName: string;
  visualType: string;
  location: string;
  category: string;
  priority: Priority;
  footagePath: string | null;
  /** The desk says there is no footage: Samvadia does not look for a folder */
  noFootage?: boolean;
  /** Videos picked on drive 19: linked to the story when it is sent, never copied */
  camera?: CameraVideo[];
  /** Files of the dropped messages taken off here (true) or put back (false), by file id */
  leftOut?: Record<string, boolean>;
  /** Paths of drive 19 videos that came with a message and were taken off here */
  cameraOff?: string[];
  /** Files of a footage folder taken off here (true) or put back (false), by full path. The drive is never changed */
  footageOff?: Record<string, boolean>;
  /** A place's folder inside the district it was picked for: another district has other places */
  place?: { district: string; folder: string };
  /** The sub-district of the reporter being added, with the district it was entered for */
  subDistrict?: { district: string; name: string };
}

export type EditedField = "slug" | "story" | "reporter" | "visualType" | "location" | "category" | "priority" | "footagePath";

export const EMPTY_NEW_STORY: NewStoryDraftState = {
  slug: "", story: "", reporterId: "", newName: "", visualType: "", location: "", category: "", priority: "normal", footagePath: null,
};

/** The panel after its messages changed: every field the desk has not edited is filled from all of them together, as
 *  Samvadia's merge will make them. `added` is the one just dropped: when the text was edited, only its text is added. */
export function fillFromMessages(current: NewStoryDraftState, items: IntakeItem[], edited: ReadonlySet<EditedField>, added?: IntakeItem): NewStoryDraftState {
  if (!items.length) return current;
  const whole = plain(proposedStory(items));
  // In time order, as the merge goes through them: with two folders, the earlier message's one is kept
  const byTime = [...items].sort((a, b) => (Date.parse(a.receivedAt) || 0) - (Date.parse(b.receivedAt) || 0));
  const first = (pick: (item: IntakeItem) => string | null | undefined) => pick(whole) || byTime.map(pick).find(Boolean) || "";
  const keep = <T,>(field: EditedField, mine: T, next: T) => (edited.has(field) ? mine : next);
  return {
    ...current,
    story: edited.has("story") ? (added ? [current.story.trimEnd(), plain(proposedStory([added])).draft.body.trim()].filter(Boolean).join("\n\n") : current.story) : whole.draft.body,
    slug: keep("slug", current.slug, first((i) => i.draft.slug)),
    // An older story of a saved sender may have no reporter yet
    // A draft whose reporter field is empty takes a known reporter's message's one, edited or not (owner, 26 Dec 2026)
    reporterId: current.reporterId || current.newName.trim() ? keep("reporter", current.reporterId, first((i) => i.reporterId) || first((i) => i.sentBy?.id))
      : first((i) => i.reporterId) || first((i) => i.sentBy?.id),
    visualType: keep("visualType", current.visualType, first((i) => i.visualType)),
    location: keep("location", current.location, first((i) => i.draft.locationCode)),
    category: keep("category", current.category, first((i) => i.draft.category)),
    priority: keep("priority", current.priority, items.map((i) => i.draft.priority).sort((a, b) => RANK[b] - RANK[a])[0]),
    footagePath: keep("footagePath", current.footagePath, first((i) => i.footage?.path) || null),
    noFootage: keep("footagePath", current.noFootage, items.some((i) => i.footage?.status === "none") && !items.some((i) => i.footage?.path)) || undefined,
  };
}
/** The story as the panel shows it: its text without emoji */
const plain = (item: IntakeItem): IntakeItem => ({ ...item, draft: { ...item.draft, body: withoutEmoji(item.draft.body) } });
const RANK: Record<Priority, number> = { normal: 0, high: 1, breaking: 2 };

/** What the story should be, on top of what Samvadia holds. An email's own subject stays its headline; only a headline
 *  that was the old first line follows the new text. An empty slug changes nothing. */
export function wantedDraft(stored: StoryDraft, draft: NewStoryDraftState): StoryDraft {
  const text = stored.body === draft.story ? {} : storyEdit(stored, draft.story);
  const next = { ...stored, ...text, locationCode: draft.location || stored.locationCode, category: draft.category, priority: draft.priority, slug: draft.slug.trim() || stored.slug };
  const headline = withoutEmoji(next.headline);
  return /[\p{L}\p{N}]/u.test(headline) ? { ...next, headline } : { ...next, headline: headlineFromStory(draft.story) };
}

/** Why Send is not possible yet */
export function sendProblem(draft: Pick<NewStoryDraftState, "story" | "reporterId" | "newName" | "slug">): string | null {
  if (!draft.story.trim()) return "Add Story text; visuals alone are not a story.";
  if (!draft.reporterId && !draft.newName.trim()) return "Choose a reporter.";
  if (!draft.slug.trim()) return "Press Generate or type a slug.";
  return storyTooLong(draft.story);
}

/** What a story still needs before it can be sent, in the order of the form */
export function missingParts(draft: Pick<NewStoryDraftState, "story" | "reporterId" | "newName" | "slug">, folder: boolean): string[] {
  return [
    !draft.slug.trim() && "Slug", !draft.story.trim() && "Story", !draft.reporterId && !draft.newName.trim() && "Reporter", !folder && "Save in folder",
  ].filter((part): part is string => !!part);
}

/** The slug once the reporter is another one: one the desk typed stays, any other goes (owner, 25 Dec 2026). Without a
 *  reporter there is no slug at all. */
export function slugAfterReporter(slug: string, typed: boolean, hasReporter: boolean): string {
  return hasReporter && typed ? slug : "";
}

/** The server's merge rule: one reporter on every story or, when none has a reporter, one number or address. */
export function sameSender(items: IntakeItem[]): boolean {
  const reporters = new Set(items.map((i) => i.reporterId ?? ""));
  if (reporters.size > 1 || !reporters.has("")) return reporters.size === 1;
  const contacts = new Set(items.map((i) => (i.sender.contact ?? "").trim().toLowerCase()));
  return items.length === 1 || (contacts.size === 1 && !contacts.has(""));
}

/** Whether the server's copy still is what the desk is working on. `own` = files this panel uploaded since `known` was
 *  read: those are expected, any other new file is someone else's. */
export const unchanged = (known: IntakeItem, now: IntakeItem, own = 0) =>
  now.attachments.length === known.attachments.length + own && sameStory({ ...known, attachments: now.attachments }, now)
  && (known.footage?.status === "none") === (now.footage?.status === "none");

/** The story a merge should have made of these messages: the first one's details with every text. Without a slug of its
 *  own, whatever Samvadia made is right. */
export function mergedAs(items: IntakeItem[], now: IntakeItem): IntakeItem {
  const pieces = storedDraft(items);
  const { visualType, attachments, messages } = proposedStory(items);
  return { ...now, visualType, attachments, messages, draft: { ...now.draft, ...pieces, body: pieces.body.trim() === now.draft.body.trim() ? now.draft.body : pieces.body,
    headline: pieces.headline.trim() === now.draft.headline.trim() ? now.draft.headline : pieces.headline, slug: pieces.slug || now.draft.slug } };
}

/** The server's copy changed: show it, with the desk's edits kept except where the same field changed there too.
 *  `mine` is the desk's own text when it is no longer the one shown, so it can be put back. */
export function takeLatest(draft: NewStoryDraftState, known: IntakeItem, now: IntakeItem): { draft: NewStoryDraftState; mine: string | null } {
  // Compared as the panel shows them: a text that only lost its emoji is not the desk's own
  const [was, is] = [plain(known).draft, plain(now).draft];
  const next = keepEdits(was, wantedDraft(was, draft), is);
  const theirs = <T,>(mine: T, was: T, is: T) => (is !== was ? is : mine);
  // Marked as having no footage, and looked for again since (Re-fetch on its card)
  const reopened = known.footage?.status === "none" && !!now.footage && now.footage.status !== "none";
  return {
    draft: {
      ...draft, story: next.body, slug: draft.slug.trim() || is.slug !== was.slug ? next.slug : "", location: next.locationCode, category: next.category, priority: next.priority,
      // A new reporter typed here stays the desk's choice: the picker shows that name
      reporterId: draft.newName ? draft.reporterId : draft.reporterId === (known.reporterId ?? "") ? now.reporterId ?? "" : draft.reporterId,
      visualType: theirs(draft.visualType, known.visualType ?? "", now.visualType ?? ""),
      noFootage: reopened ? undefined : draft.noFootage,
      footagePath: draft.noFootage && !reopened ? null : theirs(draft.footagePath, known.footage?.path ?? null, now.footage?.path ?? null),
    },
    mine: draft.story !== was.body && next.body !== draft.story ? draft.story : null,
  };
}

/** The dropped messages are now `next` (some changed, some gone). What the desk set itself stays as in takeLatest;
 *  everything else is filled again from the messages still here, so nothing of a removed one is left behind. */
export function refill(draft: NewStoryDraftState, was: IntakeItem[], next: IntakeItem[], edited: ReadonlySet<EditedField>): { draft: NewStoryDraftState; mine: string | null } {
  if (!next.length) return { draft: onlyTyped(draft, edited), mine: null };
  const merged = takeLatest(draft, proposedStory(was), proposedStory(next));
  const filled = fillFromMessages(draft, next, edited);
  const own = <K extends keyof NewStoryDraftState>(field: EditedField, key: K) => (edited.has(field) ? merged.draft[key] : filled[key]);
  return {
    mine: merged.mine,
    draft: {
      slug: own("slug", "slug"), story: merged.draft.story, reporterId: own("reporter", "reporterId"), newName: draft.newName,
      visualType: own("visualType", "visualType"), location: own("location", "location"), category: own("category", "category"),
      priority: own("priority", "priority"), footagePath: own("footagePath", "footagePath"), noFootage: own("footagePath", "noFootage"), camera: draft.camera, leftOut: draft.leftOut, cameraOff: draft.cameraOff,
      footageOff: draft.footageOff, place: draft.place, subDistrict: draft.subDistrict,
    },
  };
}

/** Videos picked here that the story does not have yet: linked when it is sent */
export const cameraToLink = (draft: Pick<NewStoryDraftState, "camera">, item: Pick<IntakeItem, "camera">): CameraVideo[] =>
  (draft.camera ?? []).filter((video) => !item.camera?.some((link) => link.path === video.path));

/** The message is added once more: what was taken off it comes back, by each file's own id (owner, 28 Dec 2026).
 *  `was`: the message as it was added. A Send that failed half way may have taken its camera video off already: it is linked again */
export function putBack(draft: NewStoryDraftState, item: IntakeItem, was: IntakeItem = item): { draft: NewStoryDraftState; count: number } {
  const files = item.attachments.filter((file) => isLeftOut(draft, file)).map((file) => file.id);
  const videos = [...(item.camera ?? []), ...(was.camera ?? [])];
  const cameras = (draft.cameraOff ?? []).filter((path) => videos.some((video) => video.path === path));
  const again = (was.camera ?? []).filter((video) => cameras.includes(video.path) && !item.camera?.some((link) => link.path === video.path) && !draft.camera?.some((pick) => pick.path === video.path));
  // Its FTP folder's files too, while that folder is the one in the story
  const { footage } = item;
  const ftp = footage?.path && footage.path === draft.footagePath ? (footage.files ?? []).filter((file) => isFootageOff(draft, footage, file.name)).map((file) => inFolder(footage.path ?? "", file.name)) : [];
  return {
    draft: { ...draft, leftOut: { ...draft.leftOut, ...Object.fromEntries(files.map((id) => [id, false])) }, footageOff: { ...draft.footageOff, ...Object.fromEntries(ftp.map((path) => [path, false])) }, cameraOff: draft.cameraOff?.filter((path) => !cameras.includes(path)), ...(again.length > 0 && { camera: [...(draft.camera ?? []), ...again] }) },
    count: files.length + cameras.length + ftp.length,
  };
}

/** Is this file staying out of the story? The desk's own choice, or what Samvadia has */
export const isLeftOut = (draft: Pick<NewStoryDraftState, "leftOut">, file: Pick<Attachment, "id" | "leftOut">) => draft.leftOut?.[file.id] ?? !!file.leftOut;

/** The files to leave out of the story, when that is not what Samvadia has yet; null when it is */
export function filesToLeaveOut(draft: Pick<NewStoryDraftState, "leftOut">, item: Pick<IntakeItem, "attachments">): string[] | null {
  const differs = item.attachments.some((file) => isLeftOut(draft, file) !== !!file.leftOut);
  return differs ? item.attachments.filter((file) => isLeftOut(draft, file)).map((file) => file.id) : null;
}

const inFolder = (path: string, name: string) => `${path.replace(/\/+$/, "")}/${name}`;
export const isFootageOff = (draft: Pick<NewStoryDraftState, "footageOff">, footage: Pick<Footage, "path" | "leftOut">, name: string) =>
  draft.footageOff?.[inFolder(footage.path ?? "", name)] ?? !!footage.leftOut?.includes(name);

/** The names in the story's footage folder that stay out of it, when that is not what Samvadia has yet; null when it is */
export function footageToLeaveOut(draft: Pick<NewStoryDraftState, "footageOff">, footage: Pick<Footage, "path" | "leftOut"> | null | undefined): string[] | null {
  if (!footage?.path) return null;
  const had = footage.leftOut ?? [];
  const start = inFolder(footage.path, "");
  const names = new Set(had);
  for (const [path, off] of Object.entries(draft.footageOff ?? {})) {
    if (!path.startsWith(start)) continue;
    if (off) names.add(path.slice(start.length)); else names.delete(path.slice(start.length));
  }
  return names.size === had.length && had.every((name) => names.has(name)) ? null : [...names].sort();
}

/** Drive 19 videos on the story that the desk took off here */
export const cameraToTakeOff = (draft: Pick<NewStoryDraftState, "cameraOff">, item: Pick<IntakeItem, "camera">): string[] =>
  (item.camera ?? []).map((link) => link.path).filter((path) => draft.cameraOff?.includes(path));

/** Everything the desk set itself, and nothing that came from messages that have left the panel */
export function onlyTyped(draft: NewStoryDraftState, edited: ReadonlySet<EditedField>): NewStoryDraftState {
  const keep = <K extends keyof NewStoryDraftState>(field: EditedField, key: K) => (edited.has(field) ? draft[key] : EMPTY_NEW_STORY[key]);
  return {
    slug: keep("slug", "slug"), story: keep("story", "story"), reporterId: keep("reporter", "reporterId"), newName: draft.newName,
    visualType: keep("visualType", "visualType"), location: keep("location", "location"), category: keep("category", "category"),
    priority: keep("priority", "priority"), footagePath: keep("footagePath", "footagePath"), noFootage: keep("footagePath", "noFootage"), camera: draft.camera,
    leftOut: draft.leftOut, cameraOff: draft.cameraOff, footageOff: draft.footageOff, place: draft.place, subDistrict: draft.subDistrict,
  };
}

/** What a generated slug was made from, apart from the story's words */
export type SlugParts = Pick<NewStoryDraftState, "reporterId" | "location" | "visualType"> & { /** The code of a reporter being added, and their name */ newReporter?: string; newName?: string };

/** The slug shown is the generated one, but the reporter, location or type is no longer the one in it */
export const slugOutdated = (made: { slug: string; parts: SlugParts } | null, draft: SlugParts & { slug: string }): boolean =>
  !!made && made.slug === draft.slug
  && (made.parts.reporterId !== draft.reporterId || made.parts.location !== draft.location || made.parts.visualType !== draft.visualType
    || (made.parts.newReporter ?? "") !== (draft.newReporter ?? "") || (made.parts.newName ?? "") !== (draft.newName ?? ""));

/** The text a slug is made from: an email's subject counts as well, as the headline the story will have */
export function slugText(items: IntakeItem[], draft: NewStoryDraftState): string {
  const headline = items.length ? wantedDraft(proposedStory(items).draft, draft).headline.trim() : "";
  return headline && !draft.story.includes(headline) ? `${headline}\n${draft.story}` : draft.story;
}
