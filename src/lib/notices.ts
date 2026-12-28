// The desk's toasts, one under the other in the order they came (owner, 28 Dec 2026): a new one never replaces another

/** error and attention stay until closed or put right: the desk has to act on them */
export type NoticeTone = "warning" | "success" | "error" | "attention";
export interface Notice {
  id: number;
  text: string;
  tone: NoticeTone;
}

export const NOTICES_MAX = 5;
export const staysUp = (tone: NoticeTone) => tone === "error" || tone === "attention";

/** The same text again moves to the end and starts afresh. Too many: the oldest that would fade by itself goes;
 *  one that stays up is never pushed out */
export function addNotice(list: Notice[], next: Notice): Notice[] {
  const all = [...list.filter((one) => one.text !== next.text), next];
  while (all.length > NOTICES_MAX) {
    const fading = all.findIndex((one) => one.id !== next.id && !staysUp(one.tone));
    if (fading < 0) break;
    all.splice(fading, 1);
  }
  return all;
}
