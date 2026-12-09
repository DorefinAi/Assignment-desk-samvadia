// One row per sender per channel in the intake list. A sender is the matched reporter when the backend knows
// them, else their phone number or email address. WhatsApp and Outlook from one person stay separate chats.
import { IntakeItem, isMergedAway } from "@/types/desk";

export interface SenderGroup {
  key: string;
  /** Their stories, newest first */
  items: IntakeItem[];
  latest: IntakeItem;
  unread: number;
  /** The newest list time (list_at) of its stories: where the chat sits in the list */
  at: number;
}

export const senderKey = (i: IntakeItem) => `${i.source}:${(i.reporterId ? `r${i.reporterId}` : i.sender.contact || i.sender.name).trim().toLowerCase()}`;

const time = (iso: string) => new Date(iso).getTime() || 0;

/** Groups items (any order) by sender; groups come newest first, by their latest story */
export function groupBySender(items: IntakeItem[]): SenderGroup[] {
  const map = new Map<string, IntakeItem[]>();
  for (const i of items) {
    // A story merged into another one lives inside its merge target, never as a card of its own
    if (isMergedAway(i)) continue;
    const k = senderKey(i);
    const list = map.get(k);
    if (list) list.push(i);
    else map.set(k, [i]);
  }
  const groups: SenderGroup[] = [];
  for (const [key, list] of map) {
    // In the chat, stories keep the order they arrived in; the chat itself is placed by its newest list time
    list.sort((a, b) => time(b.receivedAt) - time(a.receivedAt));
    const at = Math.max(...list.map((i) => time(i.listAt || i.receivedAt)));
    groups.push({ key, items: list, latest: list[0], unread: list.reduce((n, i) => n + (i.unreadCount ?? 0), 0), at });
  }
  return groups.sort((a, b) => b.at - a.at);
}
