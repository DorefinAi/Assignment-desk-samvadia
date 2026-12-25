// The unsent New story draft, kept for this browser tab so a reload does not lose it (owner, 22 Dec 2026). Only in
// sessionStorage: it goes when the tab closes, and only the same person gets it back. Local files cannot be kept.
import { NamedReporter } from "@/lib/reporterNames";
import { IntakeItem } from "@/types/desk";
import { MadeSlug } from "@/lib/generateSlug";
import { EditedField, EMPTY_NEW_STORY, NewStoryDraftState, SlugParts } from "./newStoryDraft";

/** Sent on the window with a story's id: it was rejected, so it leaves the open draft */
export const DRAFT_REMOVE = "samvadia:draft-remove";

/** Whether this story is in the draft open in this tab */
export const inKeptDraft = (who: string, id: string, from?: Store | null): boolean => {
  const kept = from === undefined ? keptDraft(who) : keptDraft(who, from);
  return !!kept && (kept.target === id || kept.dropped.some((item) => item.id === id));
};

/** Signing out removes it (lib/auth.ts) */
const KEY = "samvadia.new-story";

export interface KeptDraft {
  who: string;
  draft: NewStoryDraftState;
  edited: EditedField[];
  /** The stories dropped into it, as the desk saw them: a change made meanwhile still shows as one */
  dropped: IntakeItem[];
  /** The saved story as last read back, and the files sent from here since */
  seen: IntakeItem | null;
  ownFiles: number;
  /** Drive 19 videos put on the story from here: taken off again if the desk removes them */
  linkedHere: string[];
  /** Approve was asked for on this story and its answer had not come */
  approving: string | null;
  made: (MadeSlug & { parts: SlugParts }) | null;
  /** The story already saved in Samvadia, when Send got that far */
  target: string | null;
  /** Sent again with the same story, so a lost answer never makes a second one */
  clientId: string;
  filing: string;
  /** `filing` was fixed by Send, not picked by hand */
  pinned: boolean;
  /** The desk's own text, set aside for "Put my text back" */
  mine: string | null;
  noDistrict: boolean;
  /** The reporter a dropped message names, and whether an unknown sender is saved for them */
  named?: NamedReporter | null;
  linkSender?: boolean;
  /** Local files that were waiting; they must be attached again */
  files: number;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => { try { return window.sessionStorage; } catch { return null; } };

export function keepDraft(kept: KeptDraft | null, to: Store | null = store()) {
  try {
    if (kept) to?.setItem(KEY, JSON.stringify(kept)); else to?.removeItem(KEY);
  } catch { /* storage full or switched off: the draft lives in the page only */ }
}

export function keptDraft(who: string, from: Store | null = store()): KeptDraft | null {
  try {
    const kept = JSON.parse(from?.getItem(KEY) ?? "null") as KeptDraft | null;
    if (!kept || kept.who !== who || typeof kept.draft?.story !== "string") return null;
    return { ...kept, draft: { ...EMPTY_NEW_STORY, ...kept.draft }, edited: kept.edited ?? [], dropped: kept.dropped ?? [], seen: kept.seen ?? null, ownFiles: kept.ownFiles ?? 0, linkedHere: kept.linkedHere ?? [], approving: kept.approving ?? null, made: kept.made ?? null, pinned: !!kept.pinned, mine: kept.mine ?? null, files: kept.files ?? 0 };
  } catch {
    return null;
  }
}
