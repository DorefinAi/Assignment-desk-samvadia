import { IntakeItem, isOutgoing } from "@/types/desk";

export interface ChangeAfter { key: string; item: IntakeItem; what: "Edited" | "Deleted" }

/** Approved stories whose reporter edited or deleted a message after the approval, newest first, one line per story.
 *  The story in Octopus stays as it was sent (owner, 24 Dec 2026); the desk is only told. */
export function changedAfterApproval(items: IntakeItem[], closed: string[]): ChangeAfter[] {
  const time = (iso: string) => new Date(iso).getTime() || 0;
  const out: (ChangeAfter & { at: number })[] = [];
  for (const item of items) {
    if (item.reviewState !== "approved" || !item.reviewedAt) continue;
    let last: (ChangeAfter & { at: number }) | null = null;
    for (const m of item.messages ?? []) {
      if (isOutgoing(m) || !m.changedAt) continue;
      const at = time(m.changedAt);
      if (at > time(item.reviewedAt) && at > (last?.at ?? 0)) last = { key: `${m.id}:${m.changedAt}`, item, what: m.deletedAt ? "Deleted" : "Edited", at };
    }
    if (last && !closed.includes(last.key)) out.push(last);
  }
  return out.sort((a, b) => b.at - a.at).map(({ key, item, what }) => ({ key, item, what }));
}
