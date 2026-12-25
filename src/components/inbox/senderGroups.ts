
// One conversation per saved reporter across WhatsApp and Outlook. Unknown contacts stay separate by
// channel: the frontend never guesses that a phone number and an email address belong together.
import { IntakeItem, isMergedAway, Source } from "@/types/desk";

export interface SenderGroup {
  key: string;
  /** Their stories, newest first. */
  items: IntakeItem[];
  latest: IntakeItem;
  unread: number;
  /** The newest list time (list_at) of its stories: where the chat sits in the list. */
  at: number;
  /** Every channel Samvadia associates with this reporter, independent of the active source filter. */
  sources: Source[];
}

/** The chat a story is in: its sender's, whoever the story's reporter is (owner, 25 Dec 2026) */
const personOf = (i: IntakeItem) => (i.sentBy ? i.sentBy.id : i.reporterId);
export const senderKey = (i: IntakeItem) => personOf(i)
  ? `reporter:${personOf(i)!.trim().toLowerCase()}`
  : `${i.source}:${(i.sender.contact || i.sender.name).trim().toLowerCase()}`;

/** Keep following the open story when a new reporter assignment moves it to that reporter's chat. */
export function activeSenderKey(items: IntakeItem[], selectedId: string | null, selectedKey: string | null): string | null {
  const followed = selectedId ? items.find((i) => i.id === selectedId) : null;
  return followed ? senderKey(followed) : selectedKey;
}

const time = (iso: string) => new Date(iso).getTime() || 0;
const SOURCE_ORDER: Source[] = ["whatsapp", "outlook", "portal", "desk"];

/** Groups items (any order) by reporter/contact; groups come newest first by their latest list time. */
export function groupBySender(items: IntakeItem[]): SenderGroup[] {
  const map = new Map<string, IntakeItem[]>();
  for (const item of items) {
    // A story merged into another one lives inside its merge target, never as a card of its own.
    if (isMergedAway(item)) continue;
    const key = senderKey(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  const groups: SenderGroup[] = [];
  for (const [key, list] of map) {
    list.sort((a, b) => time(b.receivedAt) - time(a.receivedAt));
    const at = Math.max(...list.map((item) => time(item.listAt || item.receivedAt)));
    const sources = SOURCE_ORDER.filter((source) => list.some((item) => item.source === source));
    groups.push({ key, items: list, latest: list[0], unread: list.reduce((n, item) => n + (item.unreadCount ?? 0), 0), at, sources });
  }
  return groups.sort((a, b) => b.at - a.at);
}
