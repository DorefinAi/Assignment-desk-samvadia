// Data model for the assignment desk intake flow:
// WhatsApp / Outlook message -> media download -> review + AI suggestions -> approve
// -> FTP folder (slug) -> RSS feed entry that Octopus pulls.

/** portal: filed by a reporter in the reporter app */
export type Source = "whatsapp" | "outlook" | "portal" | "desk";

export type Stage = "new" | "rejected" | "filing" | "filed" | "published";

/** The backend's review_state (app/models.py REVIEW_STATES) */
export type ReviewState = "pending" | "approved" | "rejected" | "held" | "sent_back" | "duplicate" | "merged";

/** A merged story lives on inside another one (its merge target); the desk never shows it as a card of its own */
export const isMergedAway = (item: { reviewState?: ReviewState; mergedInto?: string | null }) => item.reviewState === "merged" || !!item.mergedInto;

/** Why a story can't go into a merge, in the desk's words; null when it can. Mirrors the backend's 409 codes
 *  (decided, collecting, on_ftp); the backend checks again and has the last word. */
export function mergeBlock(item: Pick<IntakeItem, "stage" | "reviewState" | "intakeState" | "mergedInto">): string | null {
  if (isMergedAway(item)) return "is already part of another story";
  if (item.stage === "published" || item.intakeState === "on_ftp" || item.intakeState === "uploading") return "is already on the FTP";
  if (item.stage !== "new") return "is already decided";
  // Held and sent back are from before the desk had only Approve and Reject (owner, 2 Dec 2026): approve or reject
  // them on their own (review D6; the backend would still take them)
  if (item.reviewState === "held") return "is on hold; approve or reject it on its own";
  if (item.reviewState === "sent_back") return "was sent back to the reporter; approve or reject it on its own";
  if (item.intakeState === "collecting") return "is still receiving messages";
  return null;
}

/** Waiting for the desk to decide: new or held. A sent-back story waits on the reporter, so badges leave it out
 *  (it still lists under "To review", so the desk can find it). */
export const needsDecision = (item: { stage: Stage; reviewState?: ReviewState }) =>
  item.stage === "new" && item.reviewState !== "sent_back";

export type Priority = "normal" | "high" | "breaking";

export type AttachmentKind = "video" | "image" | "audio" | "document";

export type DownloadState = "downloading" | "downloaded" | "failed";

export interface Attachment {
  id: string;
  /** File name as it arrived from WhatsApp / Outlook */
  fileName: string;
  kind: AttachmentKind;
  sizeMb: number;
  state: DownloadState;
  /** 0-100 while downloading */
  progress: number;
  /** The message it came with; null or missing puts it under the first message */
  messageId?: string | null;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  /** Small still for the chat grid; full URL. Without it the file shows as a row, not a tile. */
  thumbUrl?: string | null;
  /** Viewer copy: a JPEG for photos, a 480p MP4 for videos; full URL */
  previewUrl?: string | null;
  /** A document's original (PDF, Word, Excel), to read or download; full URL */
  fileUrl?: string | null;
  /** Where the original sits on the FTP, once it is there */
  ftpPath?: string | null;
  /** The desk took it off the story: it stays with its message and is not saved with the story */
  leftOut?: boolean;
}

/** One WhatsApp message or one email in the story's thread */
export interface ThreadMessage {
  id: string;
  source: Source;
  /** Phone number or email address; empty when the backend left it out */
  senderContact: string;
  /** As received, quoted reply history included */
  text: string;
  /** The new part only (quoted history stripped); same as text when nothing was stripped */
  bodyText: string;
  subject?: string | null;
  receivedAt: string;
  /** "out" = a reply the newsroom sent from its WhatsApp Business phone; missing means "in" */
  direction?: "in" | "out";
  /** When Samvadia took the message in (receivedAt is when the reporter sent it); null when unknown */
  takenInAt?: string | null;
  /** When its sender edited it in WhatsApp: text is the new one, earlierTexts what it said before, oldest first */
  editedAt?: string | null;
  earlierTexts?: string[];
  /** The story's text does not have the new words: the desk had changed it, or it was decided already */
  editLeftOut?: boolean;
  /** When Samvadia took the edit or delete in; empty on the ones put right on 24 Dec 2026 */
  changedAt?: string | null;
  /** When its sender deleted it in WhatsApp; the text stays here */
  deletedAt?: string | null;
  /** WhatsApp delivery state of a newsroom reply; null on the reporter's messages and when unknown */
  deliveryStatus?: DeliveryStatus | null;
  /** When that delivery state was reached */
  deliveryStatusAt?: string | null;
  /** The message this one answers; null: no reply */
  replyTo?: QuotedMessage | null;
}

/** The message a reply answers, shown above it. `found` false: Samvadia does not have it */
export interface QuotedMessage {
  found: boolean;
  text: string;
  kind: string | null;
  fromNewsroom: boolean;
  senderContact: string;
}

export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";
export const DELIVERY_STATUSES: DeliveryStatus[] = ["sent", "delivered", "read", "failed"];

/** A reply the newsroom sent: shown in the chat, never part of the story's text, counts or previews */
export const isOutgoing = (m: Pick<ThreadMessage, "direction">) => m.direction === "out";

/** Something the desk did to the story, shown between the messages at the time it happened */
export interface DeskEvent {
  id: string;
  at: string;
  kind: "sent_back" | "rejected" | "held" | "note" | "approved" | "duplicate" | "reopened";
  /** Who did it */
  by?: string;
  text: string;
}

export interface Sender {
  name: string;
  /** Phone number for WhatsApp, email address for Outlook */
  contact: string;
  role: "Reporter" | "Stringer" | "Press release" | "Agency" | "Unknown sender";
}

export interface AiFlag {
  kind: "duplicate" | "verify" | "missing_media" | "location";
  text: string;
}

export interface AiSuggestion {
  headlines: string[];
  summary: string;
  body: string;
  category: string;
  locationCode: string;
  priority: Priority;
  /** English keywords the slug is built from */
  keywords: string[];
  confidence: number;
  flags: AiFlag[];
}

export interface StoryDraft {
  headline: string;
  body: string;
  category: string;
  locationCode: string;
  priority: Priority;
  slug: string;
  /** True once someone types their own slug; stops it being regenerated */
  slugEdited: boolean;
}

export interface IntakeItem {
  id: string;
  source: Source;
  sender: Sender;
  /** WhatsApp group or chat name */
  chat?: string;
  /** Outlook subject line */
  subject?: string;
  receivedAt: string;
  /** Where the story sits in the list and its time filters: received_at, or the newest story merged into it when that
   *  is later (backend list_at). Missing on demo data and an older backend, which use receivedAt. */
  listAt?: string;
  /** Every message's text joined, for search and the editor */
  rawText: string;
  attachments: Attachment[];
  /** The messages in the story; missing on an older backend, which then shows rawText as one message */
  messages?: ThreadMessage[];
  /** Desk decisions with a time (backend desk_events, or the demo data) */
  deskEvents?: DeskEvent[];
  ai: AiSuggestion;
  /** Which of ai.headlines the AI panel is showing */
  aiHeadlineIndex: number;
  draft: StoryDraft;
  /** Visual type returned by Samvadia; independent of file kinds. */
  visualType?: string | null;
  stage: Stage;
  /** Backend only: held and sent_back show as stage "new", duplicate as "rejected"; this tells them apart */
  reviewState?: ReviewState;
  rejectReason?: string;
  reviewedBy?: string;
  folderId?: string;
  /** Backend only: why the story is waiting on the desk, e.g. "Unknown sender: pick a reporter to build the slug." */
  intakeNote?: string;
  /** Backend only: the matched reporter; empty for an unknown sender */
  reporterId?: string;
  /** Who sent the message, by its number or address in the reporter list (id null: nobody there has it). The reporter of
   *  the story can be another person; the chat always stays with the sender. Missing: not known, the reporter counts */
  sentBy?: { id: string | null };
  /** The name WhatsApp or the mail shows for the sender */
  senderShown?: string;
  /** The name saved in the reporter list; sender.name is what WhatsApp or the mail shows */
  reporterName?: string;
  /** Backend only: shadow-mode item; the AI suggestions stay hidden for it */
  blind?: boolean;
  /** The backend left out the story text, files and messages (only sent to people who can open the inbox) */
  partial?: boolean;
  /** Build 1 backend only. Each is missing on an older backend, and the UI piece that shows it stays hidden. */
  reporterSlug?: string | null;
  parsed?: ParsedSlug | null;
  district?: District | null;
  kind?: ItemKind;
  footage?: Footage;
  /** Videos on the camera ingest drive; undefined when the backend has no camera drive */
  camera?: CameraLink[];
  /** The message mentions camera ingest */
  cameraNote?: boolean;
  /** Messages in the story the signed-in user hasn't read; 0 once read. Missing when the reply said nothing
   *  about it (action replies), which keeps whatever count the desk already has. */
  unreadCount?: number;
  /** When the desk decided it last */
  reviewedAt?: string | null;
  /** Brain phase 1: the 7 story tags and who set each; missing on an older backend (the tag row stays hidden) */
  brainTags?: BrainTags;
  /** The district the backend would file the story under, with why; null when it has none, missing on an older
   *  backend (the suggestion line stays hidden) */
  districtSuggestion?: DistrictSuggestion | null;
  /** The desk already chose a district, or chose "no district" (Vartamaan_DND); missing on an older backend */
  districtDecided?: boolean;
  /** Backend only: intake_state (collecting, needs_desk, ready, uploading, on_ftp, ftp_failed); missing on demo data */
  intakeState?: string;
  /** Merge (module B): the story this one was merged into; null or missing when it stands on its own */
  mergedInto?: string | null;
  /** On a merge target: the stories merged into it (oldest first); empty or missing when none */
  mergedFrom?: string[];
  /** How many stories were merged into this one; 0 when none */
  mergedCount?: number;
}

/** What a merge or un-merge did: the message (the provider also shows it as the desk notice), whether it went
 *  through, and after a merge the story the others went into (the screen moves focus there) */
export type MergeOutcome = { ok: true; message: string; targetId?: string } | { ok: false; message: string };

/** Where a suggested district came from */
export type DistrictSuggestionSource = "dateline" | "start_code" | "slug" | "text" | "sender_usual";

export interface DistrictSuggestion {
  code: string;
  name: string;
  nameHi: string | null;
  /** Unknown values from a newer backend are kept as null */
  source: DistrictSuggestionSource | null;
  /** Short English reason, e.g. "dateline लाखेरी" */
  reason: string;
}

/** The backend's district switches (GET /desk/meta "district"); null on an older backend, which hides both pieces */
export interface DistrictFlags {
  /** Show the suggested district on the story */
  suggest: boolean;
  /** Approve asks for a district when the story has none */
  atApprove: boolean;
  /** "No district" (Vartamaan_DND) may be chosen; false: every story is saved in a district's own folder */
  noDistrict: boolean;
}

/** What the desk picked at Approve: a district, or "no district" (the files go to Vartamaan_DND) */
export type DistrictChoice = { code: string } | { noDistrict: true };

/** Something the desk should know before a story goes to Octopus; it can still be sent */
export interface SendWarning { code: string; message: string }
/** `place`: a place's folder inside the district's. `confirmed`: the warnings already read, by code */
export interface ApproveOptions { place?: string | null; confirmed?: string[];
  /** The story's version as last read: refused when it changed since */
  version?: number }

/** How an approve went: done, refused because the story needs a district first (409 district_needed), or failed
 *  (the desk notice says why) */
export type ApproveOutcome = { status: "done" } | { status: "district_needed"; message: string; suggestion: DistrictSuggestion | null } | { status: "check_first"; problems: SendWarning[] } | { status: "failed"; /** Why Samvadia refused it */ message?: string };

/** Who set a tag: code (rule), the model (ai), or the desk, which changed or confirmed it (human) */
export type TagSource = "rule" | "ai" | "human" | null;
export const TAG_NAMES = ["reporter", "district", "beat", "event", "entities", "urgency", "sensitivity"] as const;
export type TagName = (typeof TAG_NAMES)[number];

export interface BrainTags {
  reporter: { id: string | null; source: TagSource };
  district: { code: string | null; confidence: string | null; subLocation: string | null; source: TagSource };
  beat: { value: string | null; source: TagSource };
  event: { id: string | null; name: string | null; source: TagSource };
  entities: { value: string[]; source: TagSource };
  urgency: { value: string | null; source: TagSource };
  sensitivity: { value: string | null; source: TagSource };
  /** Every tag confirmed or edited by the desk */
  complete: boolean;
}

/** What the desk may change (PATCH /desk/items/{id}); event_name starts a new event in the story's district */
export interface TagEdit {
  beat?: string | null;
  event_id?: string | null;
  event_name?: string;
  entities?: string[];
  urgency?: string | null;
  sensitivity?: string | null;
  district_code?: string | null;
}

/** What a tag save did: the error to show, and stale when someone else saved first (the story is being reloaded) */
export interface TagSaveResult {
  error: string | null;
  stale: boolean;
}

/** An event the desk can put a story under (GET /desk/items/{id}/events): the district's recent ones */
export interface EventChoice {
  id: string;
  name: string;
  districtCode: string | null;
  lastSeen: string | null;
}

/** The tag choices from GET /desk/meta */
export interface TagChoices {
  /** BRAIN_TAGS_UI_ENABLED: off, the desk shows no tag row and no "Tags are right" tick */
  tagsUi: boolean;
  beats: string[];
  urgency: string[];
  sensitivity: string[];
  maxEntities: number;
}

// --- Build 1: reporter slug, district, kind and FTP footage --------------------------------------

export type ItemKind = "story" | "press_release" | "day_plan" | "not_a_story";
export const ITEM_KINDS: ItemKind[] = ["story", "press_release", "day_plan", "not_a_story"];
export type KindCounts = Record<ItemKind, number>;

/** What the backend read out of the reporter's slug; every field may be null */
export interface ParsedSlug {
  date: string | null;
  cityToken: string | null;
  /** AV, AVB, PKG, SPL, WT, 121, PTC, GFX, VOXPOP */
  type: string | null;
  reporterName: string | null;
}

export interface District {
  code: string;
  name: string;
  nameHi?: string | null;
  /** Only from GET /desk/districts */
  ftpFolder?: string | null;
  /** Places with a folder of their own inside the district's; only from GET /desk/districts */
  places?: { folder: string; name: string }[];
}

export type FootageStatus = "not_checked" | "waiting" | "found" | "not_found" | "manual" | "none";
export const FOOTAGE_STATUSES: FootageStatus[] = ["not_checked", "waiting", "found", "not_found", "manual", "none"];

/** How far the backend has got with a footage file's viewer copy; null on an older backend */
/** expired: the clip was made but has since been cleared away (only the still is left) */
export type FootagePreviewState = "pending" | "done" | "failed" | "skipped" | "expired";

export interface FootageFile {
  name: string;
  bytes: number;
  modified: string | null;
  // Previews; all optional so an older backend (names and sizes only) still works
  /** Stable id of the file inside the folder; the file's full FTP path when the backend sends none */
  key?: string;
  kind?: "image" | "video" | "other";
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  /** Small still for the tile; full URL */
  thumbUrl?: string | null;
  /** Viewer copy: a JPEG for photos, a 480p MP4 for videos; full URL */
  previewUrl?: string | null;
  previewState?: FootagePreviewState | null;
}

export interface Footage {
  status: FootageStatus;
  path: string | null;
  files: FootageFile[];
  bytes: number;
  checkedAt: string | null;
  waitUntil: string | null;
  /** Previews made so far; missing on an older backend */
  previews?: { done: number; total: number } | null;
  /** Names of files the desk took off the story; the files stay on the drive */
  leftOut?: string[];
}

/** One row of GET /desk/ftp/browse */
export interface FtpEntry {
  name: string;
  dir: boolean;
  bytes: number | null;
  modified: string | null;
}

export interface FtpListing {
  path: string;
  entries: FtpEntry[];
}

/** One match from GET /desk/items/{id}/footage/search */
export interface FootageHit extends FtpEntry {
  path: string;
}

export interface FootageSearch {
  /** Everything that matched; `results` may hold fewer */
  total: number;
  results: FootageHit[];
}

// --- Camera ingest (23 Dec 2026): videos stay on the camera drive, the story keeps links --------------
export type CameraMatch = "name" | "slug" | "named" | "likely" | "maybe";

export interface CameraVideo {
  path: string;
  name: string;
  /** The address an editor can open */
  shownPath: string;
  /** A camera card: a folder of clips */
  dir: boolean;
  bytes: number | null;
  modified: string | null;
  match: CameraMatch | null;
  /** Slugs of the other stories it is already on */
  usedBy: string[];
}

export interface CameraLink extends CameraVideo {
  /** name / slug: attached by itself; desk: picked */
  how: "name" | "slug" | "desk";
}

export interface CameraLook {
  suggestions: CameraVideo[];
  /** Linked paths that are no longer on the drive */
  missing: string[];
}

export interface CameraList {
  day: string;
  total: number;
  results: CameraVideo[];
}

export interface CameraQuery {
  q: string;
  /** YYYY-MM-DD; null for the story's own day */
  day: string | null;
  days: number;
  unused: boolean;
  fresh?: boolean;
}

export interface FootageSearchQuery {
  q: string;
  /** Days before and after the story's dates, 0-7 */
  days: number;
  /** District code; null for the story's own */
  district: string | null;
  /** Read the FTP again instead of the backend's cached listings */
  fresh?: boolean;
}

/** Inbox time window. Custom times are IST wall-clock values ("2026-10-27T09:30"). */
export type RangePreset = "any" | "1h" | "today" | "24h" | "custom";

export interface InboxFilters {
  range: RangePreset;
  customFrom: string;
  customTo: string;
  kind: ItemKind;
  /** District code, or null for every district */
  district: string | null;
}

export const DEFAULT_FILTERS: InboxFilters = { range: "any", customFrom: "", customTo: "", kind: "story", district: null };

export interface FtpFolder {
  id: string;
  itemId: string;
  slug: string;
  locationCode: string;
  /** yyyy-mm-dd */
  date: string;
  /** Attachment ids copied into the folder, in order */
  attachmentIds: string[];
  createdAt: string;
  updatedAt?: string;
  /** Where the files really are on the newsroom drive */
  path?: string;
}

export interface FeedEntry {
  id: string;
  itemId: string;
  folderId: string;
  publishedAt: string;
  updatedAt?: string;
  live: boolean;
  /** Set when Octopus has read the entry since it last changed */
  pulledAt?: string;
}

export interface FetchRun {
  id: string;
  source: Source | "octopus";
  at: string;
  added: number;
  titles: string[];
}

export interface ActivityEntry {
  id: string;
  at: string;
  text: string;
  tone: "info" | "success" | "error";
}

/** New story (WhatsApp groups the API can't read): what the desk typed. Sent as POST /desk/items. */
export interface NewStoryInput {
  /** Made once per open dialog, so a double click never makes two stories */
  clientId: string;
  reporterId: string;
  /** Optional visual type selected in New story; saved through the existing edit endpoint. */
  visualType?: string | null;
  headline: string;
  body: string;
  districtCode: string | null;
  category: string | null;
  priority: Priority;
  /** null: the backend builds it from the reporter, place and headline */
  slug: string | null;
  /** A footage folder picked on the newsroom drive */
  footagePath: string | null;
  /** The story has no footage: it is not looked for */
  noFootage?: boolean;
}

export type CreateStoryResult = { ok: true; id: string } | { ok: false; error: string; /** Made, but not finished: carry on with this one */ id?: string };
