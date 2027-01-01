"use client";

// What every desk screen reads and calls. Two providers fill it: the demo one (sample data, the default)
// and the backend one (NEXT_PUBLIC_API_URL set). Screens never know which one they have.
import { Notice, NoticeTone } from "@/lib/notices";
import { createContext, useContext } from "react";
import { ActivityEntry, CameraList, CameraLook, CameraQuery, ApproveOptions, ApproveOutcome, CreateStoryResult, NewStoryInput, District, DistrictChoice, DistrictFlags, EventChoice, FeedEntry, FetchRun, Footage, FootageSearch, FootageSearchQuery, FtpFolder, FtpListing, InboxFilters, IntakeItem, KindCounts, MergeOutcome, StoryDraft, TagChoices, TagEdit, TagName, TagSaveResult } from "@/types/desk";
import { Access, Role } from "@/lib/rbac";
import { DeskUser } from "@/data/users";
import type { EditUserInput, NewUserInput } from "@/lib/userAdmin";


/** What one click on Refresh brought in */
export interface RefreshResult {
  whatsapp: number;
  outlook: number;
  /** Feed entries Octopus has read since the last refresh */
  octopus: number;
}

/** A reporter the desk can pick for a story from an unknown sender */
export interface SaveSenderInput {
  /** The message; Samvadia takes the number or address from it */
  itemId: string;
  reporterId: string | null;
  name: string;
  districtCode: string;
  subDistrict: string;
  /** Saved along with a story being sent: no notice of its own */
  quiet?: boolean;
}

export { contactKey } from "@/lib/contacts";

export interface ReporterOption {
  id: string;
  name: string;
  cityCode: string;
  subDistrict?: string;
  slugCode: string;
  /** Their saved numbers (digits) and addresses (lower case) */
  contacts?: string[];
}

export interface StoryCopy {
  item: IntakeItem;
  version: number;
}

export interface DeskContextValue {
  items: IntakeItem[];
  folders: FtpFolder[];
  feed: FeedEntry[];
  runs: FetchRun[];
  activity: ActivityEntry[];
  reviewer: string;
  role: Role;
  /** What the signed-in person may open and do (from /me with the backend, role defaults on demo data) */
  access: Access;
  users: DeskUser[];
  /** Reporters for the picker; empty on demo data */
  reporters: ReporterOption[];
  /** True when the desk reads and writes the real backend */
  live: boolean;
  /** Last thing the backend refused or failed, in plain words; null when all is well */
  /** The desk's toasts, oldest first */
  notices: Notice[];
  dismissNotice: (id: number) => void;
  setUserRole: (userId: string, role: Role) => void;
  /** Make a login (users page). Resolves to an error to show, or null when made. */
  addUser: (input: NewUserInput) => Promise<string | null>;
  /** Change a login's name, username, email or role. Error or null. */
  updateUser: (userId: string, input: EditUserInput) => Promise<string | null>;
  /** Remove (false: it cannot sign in and is signed out everywhere) or restore (true) a login. Error or null. */
  setUserActive: (userId: string, active: boolean) => Promise<string | null>;
  /** Give a login a new password; it is signed out everywhere. One's own needs the current one, and this desk stays
   *  signed in. Error or null. */
  resetUserPassword: (userId: string, password: string, current?: string) => Promise<string | null>;
  refresh: () => RefreshResult;
  /** Save the popup's edits before Approve: only the fields given. `expected` is what the story must still hold; when it
   *  holds something else, nothing is saved. Resolves to the story as saved, or null (the notice says why). */
  /** The story as the server has it now, with its version; found even when the filters hide it. Throws with the reason. */
  readStory: (id: string) => Promise<StoryCopy>;
  /** Save on top of exactly that version: a story changed since is refused, never overwritten. Throws with the reason. */
  saveStory: (id: string, version: number, patch: Partial<StoryDraft>, extra?: { reporterId?: string; visualType?: string | null }) => Promise<StoryCopy>;
  /** Create and select a real reporter from an inline name. Throws when Samvadia did not save it. */
  ensureReporter: (name: string, districtCode: string, subDistrict: string) => Promise<ReporterOption>;
  /** Save who a message is from: a reporter from the list, or a new one. Resolves to an error to show, or null when done. */
  saveSender: (input: SaveSenderInput) => Promise<string | null>;
  /** The files that stay out of a story (all of them; the others go with it). Resolves to an error, or null when done. */
  leaveOut: (itemId: string, fileIds: string[]) => Promise<string | null>;
  /** The files of this footage folder that stay out of the story; nothing on the drive changes */
  leaveOutFootage: (itemId: string, path: string, names: string[]) => Promise<string | null>;
  updateDraft: (id: string, patch: Partial<StoryDraft>) => void;
  resetSlug: (id: string) => void;
  /** Build the slug of a story that has a reporter but no slug yet (rules + trained model); the editor asks once on open */
  generateSlug: (id: string) => void;
  setReporter: (id: string, reporterId: string) => void;
  applyAi: (id: string, part: "headline" | "body" | "all") => void;
  cycleAiHeadline: (id: string) => void;
  /** district: what the desk picked in the Approve district dialog. Resolves to "district_needed" when the backend
   *  wants a district first (the card then opens the dialog). */
  approve: (id: string, district?: DistrictChoice, options?: ApproveOptions) => Promise<ApproveOutcome>;
  /** Merge whole stories of one sender into one (the earliest is kept; the others' messages and files move to it).
   *  Resolves with the message to show; a refusal (409) reloads what changed and says why. */
  merge: (ids: string[]) => Promise<MergeOutcome>;
  /** Put a merge target's stories back as they arrived; edits made after the merge are lost. Undecided targets only. */
  unmerge: (id: string) => Promise<MergeOutcome>;
  /** The backend's district switches; null when it sends none (no suggestion line, no district step at Approve) */
  districtFlags: DistrictFlags | null;
  /** Set the story's district (code), or "no district" (null: the files go to Vartamaan_DND). Resolves to an error,
   *  or null when saved. */
  setDistrict: (id: string, code: string | null) => Promise<string | null>;
  /** Every district the desk can pick (GET /desk/locations, with Hindi names where known); null when they did not load */
  districtChoices: () => Promise<District[] | null>;
  /** tagsConfirmed: the desk ticked "Tags are right", so the decision carries a complete training label */
  /** more: another reject follows at once, so the list is reloaded after that one instead */
  reject: (id: string, reason: string, note?: string, tagsConfirmed?: boolean, more?: boolean) => Promise<boolean>;
  /** Change story tags and/or mark them right unchanged (each becomes "human"). Resolves to an error, or null. */
  setTags: (id: string, edit: TagEdit, confirm?: TagName[]) => Promise<TagSaveResult>;
  /** The backend's BRAIN_TAGS_UI_ENABLED: show the tag row and the Reject tick. False on demo data. */
  tagsUi: boolean;
  /** The tag choices (beats, urgency, sensitivity); null without the backend */
  tagChoices: () => Promise<TagChoices | null>;
  /** Existing events for the story's Event tag (its district's recent ones, or by name); null when they did not load */
  eventChoices: (id: string, q?: string) => Promise<EventChoice[] | null>;
  reopen: (id: string) => void;
  retryDownload: (itemId: string, attachmentId: string) => void;
  renameFolder: (folderId: string, slug: string, locationCode: string) => string | null;
  pushFeedUpdate: (itemId: string) => void;
  setFeedLive: (entryId: string, live: boolean) => void;

  // --- Build 1 ---
  /** Inbox list filters; the backend applies them to `items` */
  filters: InboxFilters;
  setFilters: (patch: Partial<InboxFilters>) => void;
  /** Items per kind for the current time window; null when the backend doesn't send it (selector hidden) */
  kindCounts: KindCounts | null;
  /** Stories waiting for a decision today, whatever the filters show; null when the list itself says it */
  toReview: number | null;
  /** Older stories are still arriving behind the newest ones (API only) */
  historyLoading?: boolean;
  /** Why the list is not complete: the older stories failed to load, or there are more than the desk reads; else null */
  historyProblem?: "failed" | "too_many" | null;
  /** Why the story list could not be read; null once it has been (API only) */
  listError?: string | null;
  /** Districts for the filter and the folder picker; empty when the backend has none (filter hidden) */
  districts: District[];
  /** Run the footage matcher now */
  recheckFootage: (id: string) => Promise<void>;
  /** Set (or clear, with null) the footage folder by hand, or say there is none (it is then not looked for). Resolves to an
   *  error message, or null when saved. */
  setFootage: (id: string, path: string | null, none?: boolean) => Promise<string | null>;
  /** Read-only FTP listing for the folder picker */
  browseFtp: (path: string) => Promise<FtpListing>;
  /** Read-only search of one district's folders around the story's dates */
  searchFootage: (id: string, query: FootageSearchQuery) => Promise<FootageSearch>;
  /** Camera ingest: likely videos for a story, and linked ones gone from the drive */
  cameraLook: (id: string) => Promise<CameraLook>;
  /** Camera ingest: a day's videos for the picker */
  cameraVideos: (id: string, query: CameraQuery) => Promise<CameraList>;
  /** Put a camera video on a story, or take it off. Resolves to an error message, or null when saved. */
  setCamera: (id: string, path: string, on: boolean) => Promise<string | null>;
  /** New story: make a story the desk typed (POST /desk/items). The story joins the list at once. */
  createStory: (input: NewStoryInput) => Promise<CreateStoryResult>;
  /** Camera ingest: a day's videos, for a story that does not exist yet (New story) */
  hasCamera: boolean;
  cameraVideosNew: (query: CameraQuery) => Promise<CameraList>;
  /** The files of a folder (or one file) picked for a story not made yet, with their previews as they are made */
  footageOf: (path: string, refresh?: boolean) => Promise<Footage>;
  /** Read-only search of one district's folders around today, for a story that does not exist yet (New story) */
  searchFootageNew: (query: FootageSearchQuery) => Promise<FootageSearch>;
  /** Show a result the desk asked for (e.g. "Story created") as the desk notice */
  /** Returns the toast's id, to take it back with dismissNotice */
  announce: (text: string, tone?: NoticeTone) => number;
  /** Clear the story's unread badge for this user (optimistic; restored quietly if the backend refuses) */
  markRead: (id: string) => void;
  /** Put the unread badge back on the story for this user */
  markUnread: (id: string) => void;
}

export const DeskContext = createContext<DeskContextValue | null>(null);

export function useDesk() {
  const ctx = useContext(DeskContext);
  if (!ctx) throw new Error("useDesk must be used inside DeskProvider");
  return ctx;
}
