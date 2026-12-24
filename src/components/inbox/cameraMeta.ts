import { CameraMatch, CameraVideo } from "@/types/desk";
import { istStamp } from "@/lib/ist";

export const MATCH_LABEL: Record<CameraMatch, string> = {
  name: "Named in the message",
  slug: "Named with the slug",
  named: "Fits the ingest note",
  likely: "Same reporter and story words",
  maybe: "Weak match",
};

export function videoSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

/** "In 22 DEC · 22 Dec, 14:05 · 1.6 GB", or "Folder of clips" for a camera card. The day folder tells two copies apart. */
export function cameraDetails(v: Pick<CameraVideo, "path" | "modified" | "dir" | "bytes">): string {
  const folder = v.path.split("/").at(-2);
  return [folder ? `In ${folder}` : "", v.modified ? istStamp(new Date(v.modified).getTime()) : "", v.dir ? "Folder of clips" : v.bytes !== null ? videoSize(v.bytes) : ""].filter(Boolean).join(" · ");
}

/** The day before or after "2026-12-22" */
export function otherDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

// The server makes one picture at a time: ask for them one by one, so a long list never queues up there
let tail: Promise<void> = Promise.resolve();
/** Waits for its turn, then runs. done() lets the next one go; a turn is given up after 20 s. */
export function takeTurn(run: (done: () => void) => void): () => void {
  let cancelled = false;
  let release: () => void = () => {};
  tail = tail.then(() => cancelled ? undefined : new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 20_000);
    release = () => { clearTimeout(timer); resolve(); };
    run(release);
  }));
  return () => { cancelled = true; release(); };
}

const MINUTE = 60_000;
/** Nothing found yet: how long until the next look, for a story this old (as the server looks for FTP footage). Null: no
 *  more looks by itself; Re-fetch starts over. */
export const lookAgainMs = (age: number): number | null => (age < 10 * MINUTE ? 3 * MINUTE : age < 240 * MINUTE ? 15 * MINUTE : null);
