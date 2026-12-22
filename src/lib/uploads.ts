// Sending the desk's own files (New story > Attach) to the backend in parts. The Cloudflare tunnel takes at most
// 100 MB in one request, so a file goes up in parts of 50 MiB (the backend says the exact size):
//   POST /desk/items/{item_id}/uploads {filename, size, content_type} -> {upload_id, part_size, parts, parts_done}
//   PUT  /desk/uploads/{upload_id}/parts/{n}  (raw bytes)            -> {n}
//   GET  /desk/uploads/{upload_id}                                    -> {upload_id, parts, parts_done, state}
//   POST /desk/uploads/{upload_id}/complete                           -> {media_id} | 409 {missing: [...]}
//   DELETE /desk/uploads/{upload_id}
// Pure: every request goes through the injected UploadHttp, so this file is unit-tested without a browser or server
// (uploads.test.ts). The real one, with the session cookie and CSRF header, is in deskUploadHttp.ts.

/** The file endings the backend takes (photos, videos, audio, documents) */
export const UPLOAD_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "mp4", "mov", "m4v", "3gp", "mkv", "avi", "webm", "mts", "mp3", "m4a", "aac", "wav", "ogg", "opus", "amr", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt"] as const;

/** For the file picker's accept list */
export const UPLOAD_ACCEPT = UPLOAD_EXTENSIONS.map((e) => `.${e}`).join(",");

/** Part size when the backend leaves it out */
export const DEFAULT_PART_SIZE = 50 * 1024 * 1024;
/** Parts are numbered from 1 */
export const FIRST_PART = 1;
/** A part is tried this many more times after it first fails */
export const PART_RETRIES = 3;
/** Waits between those tries */
export const RETRY_BACKOFF_MS = [1000, 3000, 8000];
/** A part with no progress for this long is given up (never a limit on the total time) */
export const STALL_MS = 90_000;

export const fileExtension = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

export const isAllowedFile = (name: string) => (UPLOAD_EXTENSIONS as readonly string[]).includes(fileExtension(name));

/** What to say about files the desk can't attach, in plain words */
export function refusedFilesMessage(names: string[]): string | null {
  if (names.length === 0) return null;
  const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");
  return `${names.length === 1 ? "This file was" : "These files were"} not added: ${shown}. Only photos, videos, audio and documents (PDF, Word, Excel, PowerPoint, text) can be attached.`;
}

/** 1.4 MB, 820 KB */
export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** What the backend says about an upload. parts_done is the list of parts it has; a count is read as parts 1..n. */
export interface UploadInfo {
  upload_id: string;
  part_size?: number | null;
  parts: number;
  parts_done?: number[] | number | null;
  state?: string | null;
}

/** A refusal from the backend: its status, the sentence to show, and Retry-After (seconds) when it sent one */
export class UploadHttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public detail: unknown = undefined,
    public retryAfter: number | null = null
  ) {
    super(message);
  }
}

export interface UploadHttp {
  /** JSON request; rejects with UploadHttpError (status and the backend's sentence) on a refusal. A 202 resolves with
   *  its body like a 200. */
  json<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T>;
  /** Raw bytes; onProgress gets the bytes of this part sent so far. Rejects with UploadHttpError on a refusal, any
   *  other error on the network, and stops when signal aborts. */
  putPart(path: string, bytes: Blob, onProgress: (loaded: number) => void, signal: AbortSignal): Promise<void>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/** "sending" while parts go up; "joining" while the backend puts the parts together after complete */
export type UploadPhase = "sending" | "joining";

export interface UploadCallbacks {
  /** Bytes of the file the backend has, this part's progress included */
  onProgress?: (sent: number, total: number) => void;
  /** The upload id as soon as it exists, so a Retry or Remove can use it; null when an old one was dropped */
  onUploadId?: (uploadId: string | null) => void;
  onPhase?: (phase: UploadPhase) => void;
}

export class UploadAborted extends Error {
  constructor() {
    super("The upload was stopped.");
  }
}

/** The parts the backend already has */
export function doneParts(info: Pick<UploadInfo, "parts_done">): Set<number> {
  const d = info.parts_done;
  if (Array.isArray(d)) return new Set(d.filter((n) => Number.isInteger(n)));
  if (typeof d === "number" && d > 0) return new Set(Array.from({ length: d }, (_, i) => i + FIRST_PART));
  return new Set();
}

/** Every part number, in order */
export const allParts = (parts: number) => Array.from({ length: Math.max(0, parts) }, (_, i) => i + FIRST_PART);

/** Where part n starts and ends in the file */
export function partRange(n: number, partSize: number, size: number): [number, number] {
  const start = (n - FIRST_PART) * partSize;
  return [Math.min(start, size), Math.min(start + partSize, size)];
}

/** "Busy" answers (503 with Retry-After) waited out on one part before it counts as failed */
export const MAX_BUSY_WAITS = 60;
/** After complete is cut off (5xx, 524, network) or answers 202: ask how it is going this often, for this long */
export const JOIN_POLL_MS = 3000;
export const JOIN_WAIT_MS = 15 * 60_000;
/** complete is asked again at most this often while the backend still says the upload is open */
const MAX_COMPLETES = 3;

/** Not tried again on its own: the same request would get the same answer. 408 and 5xx are tried again; 429 (too many
 *  open uploads) and 507 (disk full) fail at once with the backend's sentence, and the desk's Retry tries later. */
export const isRefusal = (err: unknown) => err instanceof UploadHttpError && ((err.status >= 400 && err.status < 500 && err.status !== 408) || err.status === 507);

/** Lost on the way rather than refused: a network error, a 5xx, or Cloudflare's 524 */
const isCutOff = (err: unknown) => !(err instanceof UploadHttpError) || err.status >= 500;

/** One part, with PART_RETRIES more tries and a backoff between them. A try is stopped only when it shows no
 *  progress for STALL_MS. A refusal is not tried again. A 503 with Retry-After is waited out and does not count as a try. */
export async function sendPart(http: UploadHttp, uploadId: string, n: number, bytes: Blob, onLoaded: (loaded: number) => void, signal: AbortSignal): Promise<void> {
  let lastError: unknown = null;
  let busyWaits = 0;
  let wait = 0;
  for (let attempt = 0; attempt <= PART_RETRIES; attempt++) {
    if (signal.aborted) throw new UploadAborted();
    if (wait > 0) {
      onLoaded(0);
      await http.sleep(wait, signal);
      if (signal.aborted) throw new UploadAborted();
    }
    const tryAbort = new AbortController();
    const stopTry = () => tryAbort.abort();
    signal.addEventListener("abort", stopTry);
    let stalled = false;
    let timer: unknown = null;
    const watch = () => {
      if (timer !== null) http.clearTimer(timer);
      timer = http.setTimer(() => {
        stalled = true;
        tryAbort.abort();
      }, STALL_MS);
    };
    watch();
    try {
      await http.putPart(`/desk/uploads/${encodeURIComponent(uploadId)}/parts/${n}`, bytes, (loaded) => {
        watch();
        onLoaded(loaded);
      }, tryAbort.signal);
      onLoaded(bytes.size);
      return;
    } catch (err) {
      if (signal.aborted) throw new UploadAborted();
      if (err instanceof UploadHttpError && err.status === 503 && err.retryAfter !== null && busyWaits < MAX_BUSY_WAITS) {
        // The backend is busy and said when to come back: not a failed try
        busyWaits++;
        attempt--;
        wait = Math.max(0, err.retryAfter) * 1000;
        lastError = err;
        continue;
      }
      if (isRefusal(err)) throw err;
      lastError = stalled ? new Error("The connection stopped moving for 90 seconds.") : err;
      wait = RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)];
    } finally {
      if (timer !== null) http.clearTimer(timer);
      signal.removeEventListener("abort", stopTry);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("A part of the file could not be sent.");
}

type FileLike = Blob & { name: string; type: string };

/** POST /desk/items/{item_id}/uploads: the backend opens the upload record (New story does this for every file right
 *  after Create, before any part goes up) */
export const startUpload = (http: UploadHttp, itemId: string, file: FileLike) =>
  http.json<UploadInfo>("POST", `/desk/items/${encodeURIComponent(itemId)}/uploads`, { filename: file.name, size: file.size, content_type: file.type || "application/octet-stream" });

/** The upload is gone on the backend (cancelled, or 404): a Retry starts a fresh one */
const isGone = (err: unknown) => err instanceof UploadHttpError && err.status === 404;

/** Start an upload, or pick one up again (Retry): sends only the parts the backend does not have, then completes
 *  it. existing: the id of an upload made before (asked about first), or its record straight from startUpload.
 *  Resolves to the backend's media_id (null when the backend only said "done"). Rejects with UploadAborted when
 *  signal aborts, else with the error to show; the upload id stays valid for a Retry. */
export async function uploadFile(http: UploadHttp, itemId: string, file: FileLike, signal: AbortSignal, existing: string | UploadInfo | null = null, cb: UploadCallbacks = {}): Promise<{ mediaId: string | null; uploadId: string }> {
  const total = file.size;
  let info: UploadInfo | null = typeof existing === "object" ? existing : null;
  if (typeof existing === "string") {
    try {
      const got = await http.json<UploadInfo>("GET", `/desk/uploads/${encodeURIComponent(existing)}`);
      info = got.state === "cancelled" ? null : { ...got, upload_id: got.upload_id || existing };
    } catch (err) {
      if (!isGone(err)) throw err;
      info = null;
    }
    if (!info) cb.onUploadId?.(null);
  }
  if (!info) info = await startUpload(http, itemId, file);
  const uploadId = info.upload_id;
  cb.onUploadId?.(uploadId);
  if (info.state === "done") {
    cb.onProgress?.(total, total);
    return { mediaId: null, uploadId };
  }
  if (info.state === "joining") return { mediaId: await joinWait(http, uploadId, signal, cb), uploadId };

  cb.onPhase?.("sending");
  const partSize = info.part_size && info.part_size > 0 ? info.part_size : DEFAULT_PART_SIZE;
  const parts = info.parts > 0 ? info.parts : Math.ceil(total / partSize);
  const have = doneParts(info);
  const partBytes = (n: number) => {
    const [a, b] = partRange(n, partSize, total);
    return b - a;
  };

  let doneBytes = allParts(parts).filter((n) => have.has(n)).reduce((sum, n) => sum + partBytes(n), 0);
  cb.onProgress?.(doneBytes, total);

  const send = async (n: number) => {
    const [a, b] = partRange(n, partSize, total);
    await sendPart(http, uploadId, n, file.slice(a, b), (loaded) => cb.onProgress?.(Math.min(total, doneBytes + loaded), total), signal);
    doneBytes += b - a;
    cb.onProgress?.(Math.min(total, doneBytes), total);
  };

  for (const n of allParts(parts)) {
    if (have.has(n)) continue;
    await send(n);
  }

  let resent = false;
  for (;;) {
    try {
      const done = await complete(http, uploadId);
      if (done.media_id) return { mediaId: done.media_id, uploadId };
      // 202: the backend is joining the parts in the background
      return { mediaId: await joinWait(http, uploadId, signal, cb), uploadId };
    } catch (err) {
      if (err instanceof UploadAborted) throw err;
      const missing = missingParts(err);
      if (missing && !resent) {
        // The backend lost some parts: send those once more, then complete again
        resent = true;
        for (const n of missing) {
          doneBytes = Math.max(0, doneBytes - partBytes(n));
          await send(n);
        }
        continue;
      }
      // Cut off on the way (Cloudflare gives up after 100 s with a 524): the join may still be running
      if (!missing && isCutOff(err)) return { mediaId: await joinWait(http, uploadId, signal, cb), uploadId };
      throw err;
    }
  }
}

const complete = (http: UploadHttp, uploadId: string) => http.json<{ media_id?: string | null; state?: string | null }>("POST", `/desk/uploads/${encodeURIComponent(uploadId)}/complete`);

/** Ask how the join is going every JOIN_POLL_MS until the backend says "done" (the file is on the story), for up to
 *  JOIN_WAIT_MS. An upload still open (the complete never arrived) is completed again, a few times at most. */
export async function joinWait(http: UploadHttp, uploadId: string, signal: AbortSignal, cb: UploadCallbacks = {}): Promise<string | null> {
  cb.onPhase?.("joining");
  const until = http.now() + JOIN_WAIT_MS;
  let completes = 0;
  for (;;) {
    if (signal.aborted) throw new UploadAborted();
    await http.sleep(JOIN_POLL_MS, signal);
    if (signal.aborted) throw new UploadAborted();
    let info: (UploadInfo & { media_id?: string | null }) | null = null;
    try {
      info = await http.json<UploadInfo & { media_id?: string | null }>("GET", `/desk/uploads/${encodeURIComponent(uploadId)}`);
    } catch (err) {
      if (isRefusal(err)) throw err;
      // A network blip or a 5xx while asking: ask again on the next round
    }
    const state = info?.state ?? null;
    if (state === "done") return info?.media_id ?? null;
    if (state === "cancelled" || state === "failed") throw new Error(state === "cancelled" ? "The upload was cancelled on the server. Retry to send the file again." : "The server could not put the file together. Retry to send it again.");
    if (info && state !== "joining" && completes < MAX_COMPLETES) {
      completes++;
      try {
        const done = await complete(http, uploadId);
        if (done.media_id) return done.media_id;
      } catch (err) {
        if (missingParts(err)) throw new Error("Some parts of the file did not reach the server. Retry to send them.");
        if (isRefusal(err)) throw err;
      }
    }
    if (http.now() >= until) throw new Error("The server took more than 15 minutes to put the file together. Retry to check again.");
  }
}

/** A 409 from complete: the parts the backend is missing, or null for any other error */
export function missingParts(err: unknown): number[] | null {
  if (!(err instanceof UploadHttpError) || err.status !== 409) return null;
  const d = err.detail as { missing?: unknown } | null | undefined;
  const list = d && typeof d === "object" && Array.isArray(d.missing) ? d.missing : null;
  return list ? list.filter((n): n is number => Number.isInteger(n)) : null;
}

export type CancelOutcome = { removed: true } | { removed: false; onStory: boolean; message: string };

/** DELETE /desk/uploads/{id} (Remove on a file). A 404 means it is gone already. A 409 means the file is already on the
 *  story: the row stays and says so. Anything else keeps the row with the error. */
export async function cancelUpload(http: UploadHttp, uploadId: string): Promise<CancelOutcome> {
  try {
    await http.json("DELETE", `/desk/uploads/${encodeURIComponent(uploadId)}`);
    return { removed: true };
  } catch (err) {
    if (err instanceof UploadHttpError && err.status === 404) return { removed: true };
    if (err instanceof UploadHttpError && err.status === 409) return { removed: false, onStory: true, message: err.message || "This file is already on the story." };
    return { removed: false, onStory: false, message: err instanceof Error ? err.message : "The file could not be removed." };
  }
}

/** Closing the dialog: free every unfinished upload on the server at once. Fire-and-forget; nothing to show. */
export function cancelUploadsQuietly(http: UploadHttp, uploadIds: string[]): void {
  for (const id of uploadIds) void http.json("DELETE", `/desk/uploads/${encodeURIComponent(id)}`).catch(() => undefined);
}
