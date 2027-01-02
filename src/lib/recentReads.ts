// What a page read a moment ago. Going back to a page, a tab or a filter shows that instead of asking Samvadia again:
// the server is one PC behind a tunnel, and nothing much changes in a minute. In memory only, never across sign-ins.
export interface Recent { data: unknown; answer: number; at: number }

export const FRESH_MS = 60_000;
const MOST = 60;

/** How long an answer is good for; may depend on what it says */
export type Fresh = number | ((data: unknown) => number);

const reads = new Map<string, Recent>();
let changes = 0;

/** Goes up with every change made on this desk: an answer asked for before one is not kept after it */
export const changesSoFar = () => changes;
/** This desk changed something (lib/api): what was read before may be out of date */
export function forgetReads() {
  changes += 1;
  reads.clear();
}

export function recentRead(key: string, now: number, fresh: Fresh = FRESH_MS): Recent | null {
  const read = reads.get(key);
  return read && now - read.at < (typeof fresh === "function" ? fresh(read.data) : fresh) && now >= read.at ? read : null;
}

export function rememberRead(key: string, data: unknown, answer: number, now: number, askedAfter = changes) {
  if (askedAfter !== changes) return;
  reads.delete(key);
  reads.set(key, { data, answer, at: now });
  if (reads.size > MOST) reads.delete(reads.keys().next().value!); // the oldest
}
