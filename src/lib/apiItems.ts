// The backend's item JSON (app/serialize.py item_out) and how it becomes the desk's IntakeItem.
import { isHelperFile } from "./footageFiles";
import { API_URL } from "./api";
import { storyEntryProblem } from "./storyEntry";
import { contactKey } from "./contacts";
import { AiSuggestion, Attachment, AttachmentKind, DELIVERY_STATUSES, DeliveryStatus, DeskEvent, District, DownloadState, Footage, FOOTAGE_STATUSES, FootageFile, FootagePreviewState, FootageSearch, FootageStatus, FtpListing, IntakeItem, ITEM_KINDS, ItemKind, KindCounts, ParsedSlug, SendWarning, Priority, ReviewState, Source, Stage, ThreadMessage, BrainTags, CameraLink, CameraMatch, CameraVideo, TagSource, DistrictFlags, DistrictSuggestion, DistrictSuggestionSource, NewStoryInput } from "@/types/desk";

export interface ApiReporter {
  id: string;
  name: string;
  slug_code: string;
  city_code: string;
  district: string | null;
  /** Build 1 (contract section 3); an older backend has city_code and one email instead */
  district_code?: string | null;
  sub_district?: string | null;
  emails?: string[] | null;
  email?: string | null;
  phone?: string | null;
  /** Every number, the first one first (8 Dec 2026); an older backend has only phone */
  phones?: string[] | null;
  active?: boolean;
}

export interface ApiDistrict {
  code: string;
  name: string;
  name_hi?: string | null;
  ftp_folder?: string | null;
  places?: { folder: string; name: string }[] | null;
}

/** A video on the camera ingest drive: linked (how) or listed (match, used_by) */
export interface ApiCameraVideo {
  path: string;
  name: string;
  shown_path: string;
  dir: boolean;
  size?: number | null;
  modified?: string | null;
  match?: string | null;
  used_by?: string[] | null;
  how?: string | null;
}

export interface ApiFootage {
  status: string;
  path: string | null;
  files?: ApiFootageFile[] | null;
  bytes?: number | null;
  checked_at?: string | null;
  wait_until?: string | null;
  /** Previews made so far; missing on an older backend */
  previews?: { done?: number | null; total?: number | null } | null;
  left_out?: string[] | null;
}

export interface ApiFootageFile {
  name: string;
  size?: number | null;
  modified?: string | null;
  // Previews; all optional so an older backend still maps
  key?: string | null;
  kind?: string | null;
  width?: number | null;
  height?: number | null;
  duration_seconds?: number | null;
  /** "/items/{item_id}/footage/{key}/thumb", relative to the API */
  thumb_url?: string | null;
  /** "/items/{item_id}/footage/{key}/preview": a JPEG for photos, a 480p MP4 for videos */
  preview_url?: string | null;
  preview_state?: string | null;
}

export interface ApiParsed {
  date?: string | null;
  city_token?: string | null;
  type?: string | null;
  reporter_name?: string | null;
}

export interface ApiMedia {
  id: string;
  kind: string;
  original_name: string | null;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number | null;
  state: string;
  ftp_path: string | null;
  error: string | null;
  // Thread view; all optional so an older backend still maps
  message_id?: string | null;
  width?: number | null;
  height?: number | null;
  duration_seconds?: number | null;
  /** "/media/{id}/thumb", relative to the API */
  thumb_url?: string | null;
  /** "/media/{id}/preview": a JPEG for photos, a 480p MP4 for videos */
  preview_url?: string | null;
  /** "/media/{id}/file": a document's original */
  file_url?: string | null;
  /** Taken off the story in New story */
  left_out?: boolean;
}

export interface ApiMessage {
  id: string;
  text: string;
  subject: string | null;
  received_at: string;
  source?: Source | null;
  sender_contact?: string | null;
  /** The text with quoted reply history stripped; missing on an older backend */
  body_text?: string | null;
  /** "out" = sent by the newsroom from the WhatsApp Business app; missing (older backend) means "in" */
  direction?: "in" | "out" | null;
  /** When Samvadia took the message in; received_at stays the time the reporter sent it */
  taken_in_at?: string | null;
  /** Its sender edited or deleted it in WhatsApp; text is the new one, edits the earlier ones, oldest first */
  edited_at?: string | null;
  deleted_at?: string | null;
  edits?: { at: string | null; text: string }[] | null;
  /** The story's text does not have the new words */
  edit_left_out?: boolean | null;
  /** When Samvadia took the edit or delete in */
  changed_at?: string | null;
  /** Only on "out" messages */
  delivery_status?: DeliveryStatus | null;
  delivery_status_at?: string | null;
  /** The message this one answers: {} when Samvadia does not have it, null when it is no reply */
  reply_to?: { text?: string; kind?: string | null; direction?: string; sender_contact?: string | null } | null;
}

export interface ApiItem {
  id: string;
  source: Source;
  headline: string;
  body?: string;
  slug: string | null;
  slug_edited: boolean;
  story_type?: string | null;
  category: string | null;
  priority: Priority;
  location_code: string | null;
  sender_name: string | null;
  sender_contact: string | null;
  reporter: ApiReporter | null;
  intake_state: string;
  intake_note: string | null;
  review_state: ReviewState;
  reject_reason: string | null;
  reject_note: string | null;
  /** Desk answers only: who made the last decision, and every decision for the chat (desk_events with full=true) */
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  desk_events?: ApiDeskEvent[];
  ftp_folder: string | null;
  received_at: string;
  version: number;
  blind: boolean;
  media?: ApiMedia[];
  messages?: ApiMessage[];
  // Build 1; all optional so an older backend still maps
  reporter_slug?: string | null;
  slug_key?: string | null;
  parsed?: ApiParsed | null;
  district?: ApiDistrict | null;
  kind?: string | null;
  footage?: ApiFootage | null;
  /** Camera ingest links (full desk answers only); missing when no camera drive is connected */
  camera?: ApiCameraVideo[] | null;
  camera_note?: boolean | null;
  /** Unread messages for the signed-in user; missing on an older backend */
  unread_count?: number | null;
  /** Brain phase 1 tags (desk answers only); missing on an older backend */
  brain_tags?: ApiBrainTags | null;
  /** The suggested district and whether the desk already chose one; missing on an older backend */
  district_suggestion?: ApiDistrictSuggestion | null;
  district_decided?: boolean | null;
  /** Merge (module B): the story this one was merged into, the stories merged into this one, and how many */
  merged_into?: string | null;
  merged_from?: string[] | null;
  merged_count?: number | null;
  /** The list's time for this story: received_at, or the newest merged story's when later. The list's filters, order,
   *  before and next_before use it. Missing on an older backend. */
  list_at?: string | null;
}

/** The list's time for a row: list_at, or received_at on an older backend */
export const listTime = (r: Pick<ApiItem, "received_at" | "list_at">): string => r.list_at || r.received_at;

/** Most stories one merge takes (the backend refuses more) */
export const MERGE_MAX = 20;

/** POST /desk/items/merge. item is the full story only for callers with page.inbox. */
export interface ApiMergeReply {
  item?: ApiItem | null;
  /** The absorbed stories' ids */
  merged: string[];
}

/** POST /desk/items/{id}/unmerge */
export interface ApiUnmergeReply {
  item: ApiItem;
  restored: { id: string; review_state: ReviewState }[];
  /** What to tell the desk, e.g. "Un-merged: every story is back as it was before the merge. ..." */
  message?: string | null;
}

/** The backend's merge refusals (409 detail.code), in the desk's words when its own message is missing */
const MERGE_REFUSALS: Record<string, string> = {
  stale: "One of these stories changed meanwhile. They have been reloaded; check them and merge again.",
  different_sender: "Only stories from the same sender can be merged.",
  decided: "One of these stories is already approved or rejected.",
  already_merged: "One of these stories is already part of another story.",
  collecting: "One of these stories is still receiving messages. Wait a moment and try again.",
  on_ftp: "One of these stories is already on the FTP.",
  not_merged: "This story is not a merge any more. It has been reloaded.",
  held: "One of these stories is on hold. Approve or reject it on its own.",
  sent_back: "One of these stories was sent back to the reporter. Approve or reject it on its own.",
  has_duplicates: "One of these stories has a possible duplicate waiting for the desk. Settle that first, then merge.",
};

/** A merge / un-merge 409: its code and the message to show */
export function mergeRefusal(detail: unknown, fallback: string): { code: string | null; message: string } {
  const d = detail && typeof detail === "object" ? (detail as { code?: unknown; message?: unknown }) : null;
  const code = typeof d?.code === "string" ? d.code : null;
  const message = typeof d?.message === "string" && d.message.trim() ? d.message : (code && MERGE_REFUSALS[code]) || fallback;
  return { code, message };
}

export interface ApiDistrictSuggestion {
  code: string;
  name?: string | null;
  name_hi?: string | null;
  source?: string | null;
  reason?: string | null;
}

const SUGGESTION_SOURCES: DistrictSuggestionSource[] = ["dateline", "start_code", "slug", "text", "sender_usual"];

/** undefined when the field is missing (older backend: the line stays hidden), null when the backend has none */
export function toDistrictSuggestion(s: ApiDistrictSuggestion | null | undefined): DistrictSuggestion | null | undefined {
  if (s === undefined) return undefined;
  if (!s || typeof s.code !== "string" || !s.code) return null;
  return {
    code: s.code,
    name: s.name || s.code,
    nameHi: s.name_hi ?? null,
    source: SUGGESTION_SOURCES.find((x) => x === s.source) ?? null,
    reason: (s.reason ?? "").trim(),
  };
}

/** GET /desk/meta "district": null when an older backend sends none (both pieces hidden) */
export function toDistrictFlags(d: { suggest?: boolean | null; at_approve?: boolean | null; no_district?: boolean | null } | null | undefined): DistrictFlags | null {
  if (!d || typeof d !== "object") return null;
  return { suggest: !!d.suggest, atApprove: !!d.at_approve, noDistrict: d.no_district !== false };
}

/** A 409 from approve whose detail is {code: "district_needed", message, suggestion} */
export function districtNeeded(detail: unknown): { message: string; suggestion: DistrictSuggestion | null } | null {
  if (!detail || typeof detail !== "object" || (detail as { code?: unknown }).code !== "district_needed") return null;
  const d = detail as { message?: unknown; suggestion?: ApiDistrictSuggestion | null };
  return { message: typeof d.message === "string" ? d.message : "Pick a district for this story first.", suggestion: toDistrictSuggestion(d.suggestion ?? null) ?? null };
}

/** Each story with who sent it: the reporter whose number or address it came from, whoever the story's reporter is. The same
 *  object comes back while nothing changed, so a card that did not change is not drawn again. */
export function withSenders(items: IntakeItem[], reporters: { id: string; name: string; contacts?: string[] }[], done: WeakMap<IntakeItem, { by: string; item: IntakeItem }>): IntakeItem[] {
  if (!reporters.length) return items; // not loaded yet
  const owners = new Map(reporters.flatMap((r) => (r.contacts ?? []).map((contact) => [contact, r] as const)));
  return items.map((item) => {
    if ((item.source !== "whatsapp" && item.source !== "outlook") || !item.sender.contact) return item;
    const owner = owners.get(contactKey(item.sender.contact)) ?? null;
    const by = `${owner?.id ?? ""}|${owner?.name ?? ""}`;
    const had = done.get(item);
    if (had?.by === by) return had.item;
    const name = owner?.name ?? item.senderShown ?? item.sender.contact;
    const next: IntakeItem = { ...item, sentBy: { id: owner?.id ?? null }, sender: { ...item.sender, name, role: owner ? "Reporter" : item.source === "outlook" ? "Press release" : "Unknown sender" } };
    done.set(item, { by, item: next });
    return next;
  });
}

/** The warnings of a 409 check_first refusal, or null when it is something else */
export function checkFirst(detail: unknown): SendWarning[] | null {
  if (!detail || typeof detail !== "object" || (detail as { code?: unknown }).code !== "check_first") return null;
  const problems = (detail as { problems?: unknown }).problems;
  const found = Array.isArray(problems) ? problems.filter((p): p is SendWarning => typeof p?.code === "string" && typeof p?.message === "string") : [];
  return found.length ? found : null;
}

type ApiTagSource = TagSource | string | null;
export interface ApiBrainTags {
  reporter: { id: string | null; source: ApiTagSource };
  district: { code: string | null; confidence: string | null; sub_location: string | null; source: ApiTagSource };
  beat: { value: string | null; source: ApiTagSource };
  event: { id: string | null; name: string | null; source: ApiTagSource };
  entities: { value: string[] | null; source: ApiTagSource };
  urgency: { value: string | null; source: ApiTagSource };
  sensitivity: { value: string | null; source: ApiTagSource };
  complete: boolean;
}

const src = (s: ApiTagSource): TagSource => (s === "rule" || s === "ai" || s === "human" ? s : null);

export function toBrainTags(t: ApiBrainTags | null | undefined): BrainTags | undefined {
  if (!t) return undefined;
  return {
    reporter: { id: t.reporter?.id ?? null, source: src(t.reporter?.source) },
    district: { code: t.district?.code ?? null, confidence: t.district?.confidence ?? null, subLocation: t.district?.sub_location ?? null, source: src(t.district?.source) },
    beat: { value: t.beat?.value ?? null, source: src(t.beat?.source) },
    event: { id: t.event?.id ?? null, name: t.event?.name ?? null, source: src(t.event?.source) },
    entities: { value: t.entities?.value ?? [], source: src(t.entities?.source) },
    urgency: { value: t.urgency?.value ?? null, source: src(t.urgency?.source) },
    sensitivity: { value: t.sensitivity?.value ?? null, source: src(t.sensitivity?.source) },
    complete: !!t.complete,
  };
}

/** GET /desk/items. kind_counts only comes from a build 1 backend. */
export interface ApiItemList {
  items: ApiItem[];
  kind_counts?: Partial<KindCounts> | null;
  /** Per review state, with the same filters */
  counts?: Record<string, number> | null;
}

export function toKindCounts(raw: Partial<KindCounts> | null | undefined): KindCounts | null {
  if (!raw || typeof raw !== "object") return null;
  return { story: raw.story ?? 0, press_release: raw.press_release ?? 0, day_plan: raw.day_plan ?? 0, not_a_story: raw.not_a_story ?? 0 };
}

export function toDistrict(d: ApiDistrict | null | undefined): District | null {
  if (!d || typeof d.code !== "string") return null;
  return { code: d.code, name: d.name || d.code, nameHi: d.name_hi ?? null, ftpFolder: d.ftp_folder ?? null, ...(d.places?.length ? { places: d.places } : {}) };
}

function toParsed(p: ApiParsed | null | undefined): ParsedSlug | null {
  if (!p) return null;
  const parsed = { date: p.date ?? null, cityToken: p.city_token ?? null, type: p.type ?? null, reporterName: p.reporter_name ?? null };
  return Object.values(parsed).some((v) => v !== null) ? parsed : null;
}

/** Media links come relative to the API. They are cookie-authenticated, so they go straight into <img>/<video>. */
const mediaUrl = (path: string | null | undefined) => (!path ? null : /^(https?:|data:|blob:)/.test(path) ? path : API_URL + path);
const num = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);

const FOOTAGE_KINDS = ["image", "video", "other"] as const;
const PREVIEW_STATES: FootagePreviewState[] = ["pending", "done", "failed", "skipped", "expired"];

function toFootageFile(x: ApiFootageFile, folder: string | null): FootageFile {
  return {
    name: x.name,
    bytes: x.size ?? 0,
    modified: x.modified ?? null,
    // The full path when the backend sends no key: two folders can each hold a "1.mp4"
    key: x.key || (folder ? `${folder.replace(/\/+$/, "")}/${x.name}` : x.name),
    kind: FOOTAGE_KINDS.find((k) => k === x.kind),
    width: num(x.width),
    height: num(x.height),
    durationSec: num(x.duration_seconds),
    thumbUrl: mediaUrl(x.thumb_url),
    previewUrl: mediaUrl(x.preview_url),
    previewState: PREVIEW_STATES.find((p) => p === x.preview_state) ?? null,
  };
}

export function toFootage(f: ApiFootage | null | undefined): Footage | undefined {
  if (!f || !FOOTAGE_STATUSES.includes(f.status as FootageStatus)) return undefined;
  const files = (f.files ?? []).filter((x) => !isHelperFile(x.name)).map((x) => toFootageFile(x, f.path ?? null));
  const total = f.previews?.total;
  return {
    status: f.status as FootageStatus,
    path: f.path ?? null,
    files,
    bytes: f.bytes ?? files.reduce((sum, x) => sum + x.bytes, 0),
    checkedAt: f.checked_at ?? null,
    waitUntil: f.wait_until ?? null,
    previews: typeof total === "number" ? { done: Math.min(f.previews?.done ?? 0, total), total } : null,
    ...(f.left_out?.length ? { leftOut: f.left_out } : {}),
  };
}

/** GET /desk/ftp/browse; entry sizes come as "size" */
export function toFtpListing(raw: { path: string; entries?: { name: string; dir: boolean; size?: number | null; modified?: string | null }[] }): FtpListing {
  return { path: raw.path, entries: (raw.entries ?? []).map((e) => ({ name: e.name, dir: !!e.dir, bytes: e.size ?? null, modified: e.modified ?? null })) };
}

export function toFootageSearch(raw: { total?: number; results?: { name: string; path: string; dir: boolean; size?: number | null; modified?: string | null }[] }): FootageSearch {
  const results = (raw.results ?? []).map((e) => ({ name: e.name, path: e.path, dir: !!e.dir, bytes: e.dir ? null : (e.size ?? null), modified: e.modified ?? null }));
  return { total: raw.total ?? results.length, results };
}

const CAMERA_MATCHES: CameraMatch[] = ["name", "slug", "named", "likely", "maybe"];

export function toCameraVideo(v: ApiCameraVideo): CameraVideo {
  return { path: v.path, name: v.name, shownPath: v.shown_path, dir: !!v.dir, bytes: v.size ?? null, modified: v.modified ?? null,
    match: CAMERA_MATCHES.find((m) => m === v.match) ?? null, usedBy: v.used_by ?? [] };
}

const toCameraLink = (v: ApiCameraVideo): CameraLink => ({ ...toCameraVideo(v), how: v.how === "name" || v.how === "slug" ? v.how : "desk" });

/** Footage endpoints answer with the full item, bare or as {item} like the other actions */
export const itemOf = (res: ApiItem | { item: ApiItem }): ApiItem => ("item" in res && res.item ? res.item : (res as ApiItem));

/** The desk's reject reasons, as the backend's reason codes. "Other" (or anything unknown) goes as "other" with the note. */
const REJECT_CODES: Record<string, string> = {
  "Duplicate of another story": "duplicate",
  "Not news / advertising": "not_newsworthy",
  "Already covered": "duplicate",
  "Can't verify": "unverified",
  "Visuals not usable": "no_visuals",
};
/** Every backend reject code (alembic 0005); the first five use the desk dialog's wording */
const REJECT_LABELS: Record<string, string> = {
  duplicate: "Duplicate of another story",
  not_newsworthy: "Not news / advertising",
  unverified: "Can't verify",
  no_visuals: "Visuals not usable",
  other: "Other",
  pr_puff: "Release / event, no news value",
  routine_event: "Routine diary event",
  incomplete: "Missing quote / key facts",
  wrong_beat: "Not our coverage area",
  too_late: "Missed the slot / stale",
  legal_risk: "Legal risk",
  communal_risk: "Communally sensitive",
  quality: "Copy unusable",
};

/** "Reason: note". The label is left out when the note already says it, or when the reason is just "other". */
export function rejectText(code: string | null | undefined, note: string | null | undefined): string {
  const label = REJECT_LABELS[code ?? "other"] ?? code ?? "Other";
  const text = (note ?? "").trim();
  if (!text) return label;
  if ((code ?? "other") === "other" || text.startsWith(label)) return text;
  return `${label}: ${text}`;
}

export interface ApiDeskEvent {
  id: string;
  action: string;
  at: string;
  by: string | null;
  reject_reason: string | null;
  note: string | null;
  duplicate_of?: string | null;
}

const EVENT_KIND: Record<string, DeskEvent["kind"]> = {
  approve: "approved", reject: "rejected", hold: "held", needs_more: "sent_back", duplicate: "duplicate", reopen: "reopened",
};

export function toDeskEvent(e: ApiDeskEvent): DeskEvent {
  const kind = EVENT_KIND[e.action] ?? "note";
  return { id: e.id, at: e.at, kind, by: e.by ?? undefined, text: kind === "rejected" ? rejectText(e.reject_reason, e.note) : (e.note ?? "") };
}

export function rejectBody(reason: string, note = ""): { reason: string; note?: string } {
  const code = REJECT_CODES[reason];
  if (!code) return { reason: "other", note: note || (reason === "Other" ? undefined : reason) };
  // "Already covered" shares the duplicate code, so its label goes into the note
  const label = reason === "Already covered" ? reason : "";
  return { reason: code, note: [label, note].filter(Boolean).join(": ") || undefined };
}

/** No AI model yet: an empty suggestion, which hides every sparkle. */
export const NO_AI: AiSuggestion = { headlines: [], summary: "", body: "", category: "", locationCode: "", priority: "normal", keywords: [], confidence: 0, flags: [] };

const KINDS: AttachmentKind[] = ["video", "image", "audio", "document"];

// in_storage and on_ftp are both "we have the file"; link_only (a OneDrive link) counts as not downloaded
const DOWNLOAD_STATE: Record<string, DownloadState> = { in_storage: "downloaded", on_ftp: "downloaded", downloading: "downloading", awaiting_upload: "downloading" };

function toAttachment(m: ApiMedia): Attachment {
  return {
    id: m.id,
    fileName: m.original_name || m.file_name || `${m.kind} file`,
    kind: KINDS.includes(m.kind as AttachmentKind) ? (m.kind as AttachmentKind) : "document",
    sizeMb: (m.size_bytes ?? 0) / (1024 * 1024),
    state: DOWNLOAD_STATE[m.state] ?? "failed",
    progress: 0,
    messageId: m.message_id ?? null,
    width: num(m.width),
    height: num(m.height),
    durationSec: num(m.duration_seconds),
    thumbUrl: mediaUrl(m.thumb_url),
    previewUrl: mediaUrl(m.preview_url),
    fileUrl: mediaUrl(m.file_url),
    ftpPath: m.ftp_path ?? null,
    leftOut: !!m.left_out,
  };
}

function toMessage(m: ApiMessage, item: ApiItem): ThreadMessage {
  const text = m.text ?? "";
  return {
    id: m.id,
    source: m.source ?? item.source,
    senderContact: m.sender_contact ?? item.sender_contact ?? "",
    text,
    bodyText: m.body_text?.trim() ? m.body_text : text,
    subject: m.subject,
    receivedAt: m.received_at,
    direction: m.direction === "out" ? "out" : "in",
    takenInAt: m.taken_in_at || null,
    editedAt: m.edited_at || null,
    deletedAt: m.deleted_at || null,
    earlierTexts: (m.edits ?? []).map((e) => e.text),
    editLeftOut: !!m.edit_left_out,
    changedAt: m.changed_at || null,
    // An unknown value from a newer backend shows no ticks rather than wrong ones
    deliveryStatus: m.delivery_status && DELIVERY_STATUSES.includes(m.delivery_status) ? m.delivery_status : null,
    deliveryStatusAt: m.delivery_status_at || null,
    replyTo: m.reply_to ? { found: typeof m.reply_to.text === "string", text: m.reply_to.text ?? "", kind: m.reply_to.kind ?? null, fromNewsroom: m.reply_to.direction === "out", senderContact: m.reply_to.sender_contact ?? "" } : null,
  };
}

function toStage(item: ApiItem): Stage {
  // A duplicate is a kind of reject; held and sent back are still the desk's to decide
  if (item.review_state === "rejected" || item.review_state === "duplicate") return "rejected";
  // Merged into another story: never decidable on its own (the list hides it; this is the fallback)
  if (item.review_state === "merged") return "rejected";
  if (item.review_state === "pending" || item.review_state === "held" || item.review_state === "sent_back") return "new";
  // Approved: in the feed once the files are on FTP
  return item.intake_state === "on_ftp" ? "published" : "filing";
}

export function toIntakeItem(item: ApiItem): IntakeItem {
  // The reporter's messages only: the newsroom's own replies show in the chat but are never the story's text
  const messages = (item.messages ?? []).filter((m) => m.direction !== "out");
  // The new part of each message; quoted history would repeat the earlier ones
  const rawText = messages.map((m) => m.body_text || m.text).filter(Boolean).join("\n\n") || item.body || "";
  const known = !!item.reporter;
  return {
    id: item.id,
    source: item.source,
    sender: {
      name: item.reporter?.name || item.sender_name || item.sender_contact || "Unknown sender",
      contact: item.sender_contact ?? "",
      role: known ? "Reporter" : item.source === "outlook" ? "Press release" : "Unknown sender",
    },
    subject: item.source === "outlook" ? (messages.find((m) => m.subject)?.subject ?? item.headline) : undefined,
    receivedAt: item.received_at,
    listAt: listTime(item),
    rawText,
    attachments: (item.media ?? []).map(toAttachment),
    messages: item.messages ? item.messages.map((m) => toMessage(m, item)) : undefined,
    ai: NO_AI,
    aiHeadlineIndex: 0,
    draft: {
      headline: item.headline,
      body: item.body ?? "",
      category: item.category ?? "",
      locationCode: item.location_code ?? "",
      priority: item.priority,
      slug: item.slug ?? "",
      slugEdited: item.slug_edited,
    },
    stage: toStage(item),
    reviewState: item.review_state,
    rejectReason:
      item.review_state === "rejected" ? rejectText(item.reject_reason, item.reject_note)
      : item.review_state === "duplicate" ? rejectText("duplicate", item.reject_note)
      : undefined,
    reviewedBy: item.reviewed_by ?? undefined,
    deskEvents: item.desk_events?.map(toDeskEvent),
    folderId: item.ftp_folder ? item.id : undefined,
    intakeNote: item.intake_note ?? undefined,
    reporterId: item.reporter?.id,
    reporterName: item.reporter?.name,
    senderShown: item.sender_name || item.sender_contact || undefined,
    visualType: item.story_type ?? null,
    blind: item.blind,
    reporterSlug: item.reporter_slug ?? null,
    parsed: toParsed(item.parsed),
    district: toDistrict(item.district),
    kind: ITEM_KINDS.includes(item.kind as ItemKind) ? (item.kind as ItemKind) : undefined,
    footage: toFootage(item.footage),
    camera: Array.isArray(item.camera) ? item.camera.map(toCameraLink) : undefined,
    cameraNote: !!item.camera_note,
    // Only a number from the API changes the badge; an action reply without the field leaves it as it is
    reviewedAt: item.reviewed_at || null,
    unreadCount: typeof item.unread_count === "number" ? Math.max(0, item.unread_count) : undefined,
    partial: item.body === undefined || item.media === undefined,
    brainTags: toBrainTags(item.brain_tags),
    districtSuggestion: toDistrictSuggestion(item.district_suggestion),
    districtDecided: typeof item.district_decided === "boolean" ? item.district_decided : undefined,
    intakeState: item.intake_state,
    mergedInto: item.merged_into ?? null,
    mergedFrom: Array.isArray(item.merged_from) ? item.merged_from : [],
    mergedCount: typeof item.merged_count === "number" ? Math.max(0, item.merged_count) : Array.isArray(item.merged_from) ? item.merged_from.length : 0,
  };
}

/** A write response or list row without body/media/messages (caller can't open the inbox) must not wipe
 *  what is already known about the story: keep the earlier copy's values for whatever was left out. */
export function keepDetail(next: ApiItem, prev: ApiItem | undefined): ApiItem {
  if (!prev) return next;
  return { ...next, story_type: next.story_type !== undefined ? next.story_type : prev.story_type, body: next.body ?? prev.body, media: next.media ?? prev.media, messages: next.messages ?? prev.messages, desk_events: next.desk_events ?? prev.desk_events, brain_tags: next.brain_tags ?? prev.brain_tags,
    // null is an answer ("no suggestion"); only a reply that leaves the field out keeps the earlier one
    district_suggestion: next.district_suggestion !== undefined ? next.district_suggestion : prev.district_suggestion,
    // [] is an answer (taken off); only a reply that leaves it out keeps the earlier links
    camera: next.camera !== undefined ? next.camera : prev.camera,
    camera_note: next.camera_note ?? prev.camera_note,
    district_decided: next.district_decided ?? prev.district_decided,
    // [] is an answer (un-merged); only a reply that leaves the field out keeps the earlier list
    merged_from: next.merged_from !== undefined ? next.merged_from : prev.merged_from,
    merged_count: next.merged_count !== undefined ? next.merged_count : prev.merged_count,
    // A single-story reply may leave list_at out: the list's time stays (review F5)
    list_at: next.list_at ?? prev.list_at };
}

/** POST /desk/items: the New story dialog's fields, as the backend names them */
export function newStoryBody(s: NewStoryInput) {
  const blank = (v: string | null) => (v && v.trim() ? v.trim() : null);
  return {
    client_id: s.clientId,
    reporter_id: s.reporterId,
    headline: s.headline.trim(),
    body: s.body,
    district_code: blank(s.districtCode),
    category: blank(s.category),
    priority: s.priority,
    slug: blank(s.slug),
    footage_path: blank(s.footagePath),
    ...(s.noFootage ? { no_footage: true } : {}),
  };
}


/** Create is idempotent by client_id; types use the already-supported, versioned edit endpoint before uploads. */
export async function createStoryItem(
  input: NewStoryInput,
  request: (path: string, options: { method: "POST" | "PATCH"; body: object }) => Promise<ApiItem | { item: ApiItem }>,
  onSaved: (item: ApiItem) => void = () => {},
): Promise<ApiItem> {
  const problem = storyEntryProblem(input.visualType ?? "");
  if (problem) throw new Error(problem);
  const item = itemOf(await request("/desk/items", { method: "POST", body: newStoryBody(input) }));
  onSaved(item);
  if (!input.visualType || item.story_type === input.visualType) return item;
  try {
    const updated = itemOf(await request(`/desk/items/${item.id}`, {
      method: "PATCH", body: { version: item.version, story_type: input.visualType },
    }));
    onSaved(updated);
    if (updated.story_type !== input.visualType) throw new Error("Samvadia did not confirm the selected visual type.");
    return updated;
  } catch (err) {
    throw new Error(`The story was created, but its visual type was not saved. Try again to finish the same story. ${err instanceof Error ? err.message : ""}`.trim());
  }
}
