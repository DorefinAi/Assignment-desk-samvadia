// Turns an item into what ThreadView draws, WhatsApp style: date dividers, the desk's own actions in time
// order, and groups of messages from one sender. Inside a group, back-to-back photos and videos (also
// from media-only messages) merge into one album whose captions are joined. Pure functions, memoised by
// ThreadView.
import { Attachment, DeskEvent, IntakeItem, isOutgoing, ThreadMessage } from "@/types/desk";

/** A text bubble: one message's words (and its file rows) */
export interface TextBlock {
  type: "text";
  key: string;
  message: ThreadMessage;
  files: Attachment[];
  /** The email's subject, shown only when it changes partway through the thread */
  subjectChange: string | null;
}

/** An album bubble: photos and videos from one or more messages in a row */
export interface AlbumBlock {
  type: "album";
  key: string;
  tiles: Attachment[];
  /** Documents and other files that came with the media */
  files: Attachment[];
  /** The messages' texts, joined with " · " (WhatsApp captions); empty for email */
  caption: string;
  /** Time of the last message in the album */
  at: string;
  /** That last message: its taken-in time and delivery ticks show with the album's time */
  message: ThreadMessage;
  /** All of its messages */
  messages: ThreadMessage[];
}

export type Block = TextBlock | AlbumBlock;

export interface MessageGroup {
  type: "group";
  key: string;
  senderContact: string;
  source: ThreadMessage["source"];
  /** An email reply (any email after the first) */
  reply: boolean;
  blocks: Block[];
}

export type ThreadRow = { type: "day"; key: string; label: string } | { type: "event"; event: DeskEvent } | MessageGroup;

export interface Thread {
  rows: ThreadRow[];
  /** Every tile across the thread, in time order; the viewer pages through these */
  viewable: Attachment[];
}

/** Messages this close together from one sender share a group */
const GROUP_GAP_MS = 10 * 60000;

/** A photo or video that can sit in an album and open in the viewer */
export const isTile = (a: Attachment) => (a.kind === "image" || a.kind === "video") && !!a.thumbUrl && a.state === "downloaded";

const PREFIX = /^\s*((re|fwd?|fw|aw|wg)\s*(\[\d+\])?\s*:\s*)+/i;
/** "Re: Fwd: Subject" and "subject" are the same conversation */
export const normaliseSubject = (s: string | null | undefined) => (s ?? "").replace(PREFIX, "").trim().toLowerCase();

const time = (iso: string) => new Date(iso).getTime() || 0;

/** "Today", "Yesterday" or "17 Oct 2026" */
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** What a thread is built from: the parts of an item that change what the chat shows */
export type ThreadSource = Pick<IntakeItem, "id" | "source" | "subject" | "rawText" | "receivedAt" | "messages" | "attachments" | "deskEvents"> & { senderContact: string };

/** The reporter's messages in the item, or one made from rawText for an older backend that sends none. The
 *  newsroom's own replies are not part of the story card: they stand on the chat wall (buildTimeline). */
export function threadMessages(item: ThreadSource): ThreadMessage[] {
  const incoming = (item.messages ?? []).filter((m) => !isOutgoing(m));
  if (incoming.length > 0) return incoming.sort((a, b) => time(a.receivedAt) - time(b.receivedAt));
  return [{ id: `${item.id}-text`, source: item.source, senderContact: item.senderContact, text: item.rawText, bodyText: item.rawText, subject: item.subject ?? null, receivedAt: item.receivedAt }];
}

export function buildThread(item: ThreadSource): Thread {
  const messages = threadMessages(item);
  const ids = new Set(messages.map((m) => m.id));
  // A file sent with a newsroom reply is not the reporter's: the reply's own text ("[Photo sent] ...") stands for it
  const replies = new Set((item.messages ?? []).filter(isOutgoing).map((m) => m.id));
  // Media with no (or an unknown) message goes under the first message
  const byMessage = new Map<string, Attachment[]>();
  for (const a of item.attachments) {
    if (a.messageId && replies.has(a.messageId)) continue;
    const key = a.messageId && ids.has(a.messageId) ? a.messageId : messages[0].id;
    const list = byMessage.get(key);
    if (list) list.push(a);
    else byMessage.set(key, [a]);
  }

  // Messages and desk events in time order; an event at the same moment as a message comes after it
  const timed: ({ at: number; message: ThreadMessage } | { at: number; event: DeskEvent })[] = [
    ...messages.map((message) => ({ at: time(message.receivedAt), message })),
    ...(item.deskEvents ?? []).map((event) => ({ at: time(event.at), event })),
  ];
  timed.sort((a, b) => a.at - b.at);

  const rows: ThreadRow[] = [];
  const now = new Date();
  let lastDay = "";
  let group: MessageGroup | null = null;
  let groupEnd = 0;
  // The header shows the thread's subject; a bubble only shows one that differs from the one before
  let subject = normaliseSubject(item.subject ?? messages[0].subject);

  for (const entry of timed) {
    const day = new Date(entry.at).toDateString();
    if (day !== lastDay) {
      lastDay = day;
      group = null;
      rows.push({ type: "day", key: day, label: dayLabel(new Date(entry.at).toISOString(), now) });
    }
    if ("event" in entry) {
      group = null;
      rows.push({ type: "event", event: entry.event });
      continue;
    }

    const m = entry.message;
    const email = m.source === "outlook";
    // Each email is its own document, so it always starts a group; WhatsApp groups a sender's burst
    if (!group || email || group.senderContact !== m.senderContact || entry.at - groupEnd > GROUP_GAP_MS) {
      group = { type: "group", key: m.id, senderContact: m.senderContact, source: m.source, reply: email && m.id !== messages[0].id, blocks: [] };
      rows.push(group);
    }
    groupEnd = entry.at;

    const media = byMessage.get(m.id) ?? [];
    const tiles = media.filter(isTile);
    const files = media.filter((a) => !isTile(a));
    const own = normaliseSubject(m.subject);
    const subjectChange = email && own && own !== subject ? (m.subject ?? null) : null;
    if (own) subject = own;
    const words = m.bodyText.trim();

    // Email: the text bubble first, its photos and videos as an album under it.
    // WhatsApp: a message with media is album + caption; one without is a text bubble.
    if (email || tiles.length === 0) {
      if (words || files.length || subjectChange || m.text.trim() !== words || tiles.length === 0) {
        group.blocks.push({ type: "text", key: m.id, message: m, files, subjectChange });
      }
      if (tiles.length) addAlbum(group, { type: "album", key: `${m.id}-album`, tiles, files: [], caption: "", at: m.receivedAt, message: m, messages: [m] }, email);
    } else {
      addAlbum(group, { type: "album", key: `${m.id}-album`, tiles, files, caption: words, at: m.receivedAt, message: m, messages: [m] }, email);
    }
  }

  const viewable: Attachment[] = [];
  for (const row of rows) if (row.type === "group") for (const b of row.blocks) if (b.type === "album") viewable.push(...b.tiles);
  return { rows, viewable };
}

/** WhatsApp merges back-to-back media into the album before it; email keeps each message's album apart */
function addAlbum(group: MessageGroup, album: AlbumBlock, email: boolean) {
  const last = group.blocks[group.blocks.length - 1];
  if (!email && last?.type === "album") {
    last.tiles.push(...album.tiles);
    last.files.push(...album.files);
    last.caption = [last.caption, album.caption].filter(Boolean).join(" · ");
    last.at = album.at;
    last.message = album.message;
    last.messages.push(...album.messages);
    return;
  }
  group.blocks.push(album);
}

/** One row of a sender's chat wall: a story card, or the newsroom's replies sent in a row (one bubble each) */
export type TimelineEntry =
  | { type: "story"; key: string; item: IntakeItem; day: string | null }
  | { type: "replies"; key: string; itemId: string; messages: ThreadMessage[]; day: string | null };

/** A sender's stories (any order) with the newsroom's replies standing between them, in time order. A reply comes
 *  after the card of the story it belongs to, and after any later story that began before it was sent. Replies in
 *  a row (same day, under GROUP_GAP_MS apart, nothing between) share one entry. `day` is set on the first entry of
 *  each day: "Today", "Yesterday" or a date. */
export function buildTimeline(stories: IntakeItem[], now = new Date()): TimelineEntry[] {
  type Row = { at: number; order: number; kind: 0 | 1; sent: number; item: IntakeItem; message?: ThreadMessage };
  const sorted = [...stories].sort((a, b) => time(a.receivedAt) - time(b.receivedAt));
  const rows: Row[] = [];
  sorted.forEach((item, order) => {
    const start = time(item.receivedAt);
    rows.push({ at: start, order, kind: 0, sent: start, item });
    for (const m of item.messages ?? []) {
      if (!isOutgoing(m)) continue;
      // Never above its own story's card, even if the clocks disagree
      rows.push({ at: Math.max(time(m.receivedAt), start), order, kind: 1, sent: time(m.receivedAt), item, message: m });
    }
  });
  // Same moment: the earlier story's rows first, a card before its own replies, replies in the order they were sent
  rows.sort((a, b) => a.at - b.at || a.order - b.order || a.kind - b.kind || a.sent - b.sent);

  const out: TimelineEntry[] = [];
  let lastDay = "";
  let lastAt = 0;
  for (const row of rows) {
    const day = new Date(row.at).toDateString();
    const label = day !== lastDay ? dayLabel(new Date(row.at).toISOString(), now) : null;
    const prev = out[out.length - 1];
    if (row.message) {
      if (prev?.type === "replies" && !label && row.at - lastAt <= GROUP_GAP_MS) prev.messages.push(row.message);
      else out.push({ type: "replies", key: `reply-${row.message.id}`, itemId: row.item.id, messages: [row.message], day: label });
    } else {
      out.push({ type: "story", key: row.item.id, item: row.item, day: label });
    }
    lastDay = day;
    lastAt = row.at;
  }
  return out;
}

/** How many messages the reporter sent; the newsroom's own replies are not counted */
export const incomingCount = (messages: ThreadMessage[] | undefined) => (messages ?? []).filter((m) => !isOutgoing(m)).length;

/** Header counts: the reporter's messages, photos, videos and other files */
export function threadCounts(item: Pick<IntakeItem, "messages" | "attachments">) {
  let photos = 0;
  let videos = 0;
  let files = 0;
  for (const a of item.attachments) {
    if (a.kind === "image") photos++;
    else if (a.kind === "video") videos++;
    else files++;
  }
  return { messages: incomingCount(item.messages), photos, videos, files };
}

/** "2:05", or "1:02:05" past an hour */
export function duration(sec: number | null | undefined) {
  if (!sec || sec < 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/** A reporter's message Samvadia took in this long after it was sent shows "Taken in HH:MM" (e.g. it waited
 *  at the Cloudflare edge while the office PC was off) */
export const TAKEN_IN_LATE_MS = 60_000;

/** The taken-in time worth showing on a reporter's message, or null when there was no real delay */
export function takenInLate(m: Pick<ThreadMessage, "direction" | "receivedAt" | "takenInAt">): string | null {
  if (isOutgoing(m) || !m.takenInAt) return null;
  const sent = Date.parse(m.receivedAt);
  const taken = Date.parse(m.takenInAt);
  return Number.isFinite(sent) && Number.isFinite(taken) && taken - sent > TAKEN_IN_LATE_MS ? m.takenInAt : null;
}

export const clockTime =(iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

export const fileExt = (name: string) => name.split(".").pop()?.toUpperCase() ?? "";

/** "86 MB", "2.4 MB", "340 KB" */
export const sizeLabel = (mb: number) => (mb >= 10 ? `${Math.round(mb)} MB` : mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(mb * 1024))} KB`);

/** "1 photo", "2 photos" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The time at the top of a story's card: its first message from the reporter */
export function cardTime(item: Pick<IntakeItem, "messages" | "receivedAt">): string {
  const sent = (item.messages ?? []).filter((m) => !isOutgoing(m)).map((m) => m.receivedAt);
  return sent.length ? sent.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a)) : item.receivedAt;
}
