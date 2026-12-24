import { IntakeItem, mergeBlock, StoryDraft } from "@/types/desk";
import { MERGE_MAX } from "@/lib/apiItems";
import { DeskContextValue } from "@/providers/deskContext";
import { HEADLINE_MAX, headlineFromStory, STORY_MAX } from "@/lib/storyEntry";

export function selectionProblem(items: IntakeItem[]): string | null {
  if (!items.length) return "Select messages to review.";
  if (items.some((i) => i.stage !== "new" || i.mergedInto)) return "A selected story is already decided or has changed. Adjust your selection.";
  if (items.length === 1) return null;
  if (items.length > MERGE_MAX) return `Select at most ${MERGE_MAX} stories for one combined story.`;
  const blocked = items.find((i) => mergeBlock(i));
  return blocked ? `“${blocked.draft.slug || blocked.draft.headline}” ${mergeBlock(blocked)}.` : null;
}

const joined = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join("\n\n");
const time = (item: IntakeItem) => Date.parse(item.receivedAt) || 0;
const inOrder = (items: IntakeItem[]) => [...items].sort((a, b) => time(a) - time(b));

/** What Samvadia holds for these stories: one story's own draft, or what its merge makes of several (services/merge.py:
 *  the earliest story, every body in time order, the first headline there is). */
export function storedDraft(items: IntakeItem[]): StoryDraft {
  const sorted = inOrder(items);
  const first = sorted[0].draft;
  if (sorted.length === 1) return first;
  return { ...first, headline: sorted.map((i) => i.draft.headline).find((h) => h.trim()) ?? "", body: joined(sorted.map((i) => i.draft.body)) };
}

/** The story the popup opens with. The text is what Samvadia holds, untouched: a headline is never written into it.
 *  Only a story with no text at all starts from its headline or messages, since it cannot be approved empty. */
export function proposedStory(items: IntakeItem[]): IntakeItem {
  const sorted = inOrder(items);
  const stored = storedDraft(items);
  const body = stored.body.trim() ? stored.body : joined(sorted.map((i) => i.draft.headline.trim() || i.rawText));
  return { ...sorted[0], attachments: sorted.flatMap((i) => i.attachments), messages: sorted.flatMap((i) => i.messages ?? []),
    rawText: sorted.map((i) => i.rawText).filter(Boolean).join("\n\n"),
    draft: { ...stored, body, headline: stored.headline.trim() ? stored.headline : headlineFromStory(body) } };
}

const DRAFT_FIELDS = ["headline", "body", "category", "priority", "locationCode", "slug"] as const;

/** Only the fields that differ, so a save never touches what the desk did not change (an unchanged slug sent along
 *  would count as typed by hand). */
export function reviewPatch(from: StoryDraft, to: StoryDraft): Partial<StoryDraft> {
  return Object.fromEntries(DRAFT_FIELDS.filter((field) => from[field] !== to[field]).map((field) => [field, to[field]]));
}

/** What its senders edited or deleted in WhatsApp so far: the count and the story text can stay the same */
export const changesIn = (item: Pick<IntakeItem, "messages">) =>
  (item.messages ?? []).filter((m) => m.editedAt || m.deletedAt).map((m) => `${m.id}:${m.editedAt || ""}:${m.deletedAt || ""}`).sort().join("|");

/** Whether a story still reads as it did when the desk opened it */
export function sameStory(seen: IntakeItem, now: IntakeItem): boolean {
  return now.stage === seen.stage && !now.mergedInto && (now.reporterId ?? "") === (seen.reporterId ?? "")
    && Object.keys(reviewPatch(seen.draft, now.draft)).length === 0
    && (now.visualType ?? "") === (seen.visualType ?? "") && (now.footage?.path ?? "") === (seen.footage?.path ?? "")
    && now.attachments.length === seen.attachments.length && (now.messages?.length ?? 0) === (seen.messages?.length ?? 0)
    && changesIn(now) === changesIn(seen);
}

/** The desk's own edits, put on the latest copy. A field someone else changed meanwhile shows theirs. */
export function keepEdits(opened: StoryDraft, edited: StoryDraft, latest: StoryDraft): StoryDraft {
  const mine = reviewPatch(opened, edited);
  const theirs = reviewPatch(opened, latest);
  return { ...latest, ...Object.fromEntries(Object.entries(mine).filter(([field]) => !(field in theirs))) };
}

/** Remembers the persisted target before any later step can fail. No writes occur until called by Confirm. */
export async function reviewTarget(desk: Pick<DeskContextValue, "merge">, items: IntakeItem[], target: string | null, remember: (id: string) => void) {
  if (target) return target;
  if (items.length === 1) return items[0].id;
  const result = await desk.merge(items.map((i) => i.id));
  if (!result.ok || !result.targetId) throw new Error(result.message || "The stories could not be combined.");
  remember(result.targetId);
  return result.targetId;
}

export function draftProblem(draft: StoryDraft, reporterId: string, name: string) {
  if (!reporterId && !name.trim()) return "Choose a reporter.";
  if (!draft.headline.trim()) return "Add a headline.";
  if (!draft.body.trim()) return "Add story text.";
  if (draft.headline.length > HEADLINE_MAX) return `Keep the headline within ${HEADLINE_MAX} characters.`;
  if (draft.body.length > STORY_MAX) return "Keep the story within 20,000 characters.";
  return null;
}

/** One after another, with a single list reload after the last. The ones that fail stay selected. */
export async function rejectSelection(desk: Pick<DeskContextValue, "reject">, ids: string[], reason: string, note: string, tags: boolean) {
  const done: string[] = [];
  const failed: string[] = [];
  for (const [n, id] of ids.entries()) {
    const ok = await desk.reject(id, reason, note, tags, n < ids.length - 1).catch(() => false);
    (ok ? done : failed).push(id);
  }
  return { done, failed };
}
