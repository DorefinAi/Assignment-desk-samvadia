// npm test: the New story upload logic, against a fake backend (no browser, no server).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cancelUpload, cancelUploadsQuietly, doneParts, isAllowedFile, isRefusal, JOIN_POLL_MS, missingParts, partRange, refusedFilesMessage, sendPart, STALL_MS, UploadAborted, uploadFile, UploadHttp, UploadHttpError, UploadInfo, UploadPhase } from "./uploads";

type Call = { method: string; path: string; body?: unknown };
type Answer<T> = T | Error;

/** A fake backend. Each queue gives its answers in order, then its default:
 *  parts[n]: errors for part n's next tries (then success); gets: GET /desk/uploads answers; completes: complete's
 *  answers (then {media_id: "M1"}). stallOn: that part never makes progress. The clock moves only by sleep. */
function fakeHttp(opts: { post?: Partial<UploadInfo>; gets?: Answer<UploadInfo & { media_id?: string }>[]; parts?: Record<number, Error[]>; completes?: Answer<{ media_id?: string; state?: string }>[]; stallOn?: number } = {}) {
  const calls: Call[] = [];
  const puts: { n: number; size: number }[] = [];
  const sleeps: number[] = [];
  const parts: Record<number, Error[]> = Object.fromEntries(Object.entries(opts.parts ?? {}).map(([k, v]) => [k, [...v]]));
  const gets = [...(opts.gets ?? [])];
  const completes = [...(opts.completes ?? [])];
  let clock = 0;
  const give = <T>(a: Answer<T>): Promise<T> => (a instanceof Error ? Promise.reject(a) : Promise.resolve(a));
  const http: UploadHttp = {
    async json<T>(method: string, path: string, body?: unknown): Promise<T> {
      calls.push({ method, path, body });
      if (method === "POST" && path.endsWith("/uploads")) return { upload_id: "U1", part_size: 10, parts: 3, parts_done: [], ...opts.post } as T;
      if (method === "GET") return give(gets.length ? gets.shift()! : { upload_id: "U1", parts: 3, parts_done: [] }) as Promise<T>;
      if (path.endsWith("/complete")) return give(completes.length ? completes.shift()! : { media_id: "M1" }) as Promise<T>;
      return {} as T;
    },
    putPart(path, bytes, onProgress, signal) {
      const n = Number(path.split("/").pop());
      if (opts.stallOn === n) return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
      const err = parts[n]?.shift();
      if (err) return Promise.reject(err);
      onProgress(bytes.size / 2);
      puts.push({ n, size: bytes.size });
      return Promise.resolve();
    },
    sleep: (ms) => {
      sleeps.push(ms);
      clock += ms;
      return Promise.resolve();
    },
    now: () => clock,
    setTimer(fn) {
      // A stalled part: fire its watchdog at once
      if (opts.stallOn !== undefined) queueMicrotask(fn);
      return 1;
    },
    clearTimer() {},
  };
  return { http, calls, puts, sleeps };
}

const file = (size: number, name = "clip.mp4") => Object.assign(new Blob([new Uint8Array(size)], { type: "video/mp4" }), { name });
const signal = () => new AbortController().signal;
const net = () => new Error("network");
const http = (status: number, msg = `HTTP ${status}`, detail?: unknown, retryAfter: number | null = null) => new UploadHttpError(status, msg, detail, retryAfter);

test("only photo, video, audio and document endings are allowed", () => {
  assert.ok(isAllowedFile("A.JPG"));
  assert.ok(isAllowedFile("clip.mts"));
  assert.ok(isAllowedFile("voice.opus"));
  assert.ok(isAllowedFile("Press note.PDF"));
  assert.ok(isAllowedFile("story.docx"));
  assert.ok(!isAllowedFile("macro.docm"));
  assert.ok(!isAllowedFile("page.html"));
  assert.ok(!isAllowedFile("noending"));
  assert.match(refusedFilesMessage(["a.exe"]) ?? "", /Only photos, videos, audio and documents/);
  assert.equal(refusedFilesMessage([]), null);
});

test("parts cover the file exactly, the last one short", () => {
  assert.deepEqual(partRange(1, 10, 25), [0, 10]);
  assert.deepEqual(partRange(3, 10, 25), [20, 25]);
});

test("parts_done as a list or as a count", () => {
  assert.deepEqual([...doneParts({ parts_done: [1, 3] })], [1, 3]);
  assert.deepEqual([...doneParts({ parts_done: 2 })], [1, 2]);
  assert.equal(doneParts({ parts_done: null }).size, 0);
});

test("which answers are not tried again on their own", () => {
  assert.ok(isRefusal(http(413)));
  assert.ok(isRefusal(http(429)));
  assert.ok(isRefusal(http(507)));
  assert.ok(!isRefusal(http(408)));
  assert.ok(!isRefusal(http(500)));
  assert.ok(!isRefusal(net()));
});

test("a new upload sends every part in order, then completes", async () => {
  const { http: h, calls, puts } = fakeHttp();
  const progress: number[] = [];
  const out = await uploadFile(h, "item 1", file(25), signal(), null, { onProgress: (s) => progress.push(s) });
  assert.deepEqual(out, { mediaId: "M1", uploadId: "U1" });
  assert.deepEqual(calls[0], { method: "POST", path: "/desk/items/item%201/uploads", body: { filename: "clip.mp4", size: 25, content_type: "video/mp4" } });
  assert.deepEqual(puts, [{ n: 1, size: 10 }, { n: 2, size: 10 }, { n: 3, size: 5 }]);
  assert.equal(calls.at(-1)?.path, "/desk/uploads/U1/complete");
  assert.equal(progress.at(-1), 25);
});

test("an upload record made at Create is used as it is, with no second POST or GET", async () => {
  const { http: h, calls } = fakeHttp();
  await uploadFile(h, "i", file(25), signal(), { upload_id: "U9", part_size: 10, parts: 3, parts_done: [] });
  assert.ok(!calls.some((c) => c.path.endsWith("/uploads") || c.method === "GET"));
  assert.equal(calls.at(-1)?.path, "/desk/uploads/U9/complete");
});

test("Retry asks what the backend has and sends only the missing parts", async () => {
  const { http: h, calls, puts } = fakeHttp({ gets: [{ upload_id: "U1", part_size: 10, parts: 3, parts_done: [1, 3] }] });
  await uploadFile(h, "i", file(25), signal(), "U1");
  assert.equal(calls[0].method, "GET");
  assert.deepEqual(puts.map((p) => p.n), [2]);
});

test("Retry on a cancelled or vanished upload starts a fresh one", async () => {
  for (const gone of [{ upload_id: "OLD", parts: 3, state: "cancelled" }, http(404, "No such upload")]) {
    const { http: h, calls, puts } = fakeHttp({ gets: [gone] });
    const ids: (string | null)[] = [];
    const out = await uploadFile(h, "i", file(25), signal(), "OLD", { onUploadId: (u) => ids.push(u) });
    assert.equal(out.uploadId, "U1");
    assert.deepEqual(ids, [null, "U1"]);
    assert.ok(calls.some((c) => c.method === "POST" && c.path.endsWith("/uploads")));
    assert.equal(puts.length, 3);
  }
});

test("Retry on an upload already done sends nothing", async () => {
  const { http: h, puts, calls } = fakeHttp({ gets: [{ upload_id: "U1", parts: 3, state: "done" }] });
  await uploadFile(h, "i", file(25), signal(), "U1");
  assert.equal(puts.length, 0);
  assert.ok(!calls.some((c) => c.path.endsWith("/complete")));
});

test("a part that fails on the network or with 408 is tried again, up to three more times", async () => {
  const { http: h, puts } = fakeHttp({ parts: { 2: [net(), http(408), net()] } });
  await uploadFile(h, "i", file(25), signal());
  assert.deepEqual(puts.map((p) => p.n), [1, 2, 3]);
});

test("a part failing four times gives up, keeping the upload id", async () => {
  const { http: h } = fakeHttp({ parts: { 2: [net(), net(), net(), net()] } });
  let id: string | null = "";
  await assert.rejects(uploadFile(h, "i", file(25), signal(), null, { onUploadId: (u) => (id = u) }), /network/);
  assert.equal(id, "U1");
});

test("503 Busy with Retry-After is waited out and does not use up the tries", async () => {
  const busy = () => http(503, "Busy", undefined, 7);
  const { http: h, puts, sleeps } = fakeHttp({ parts: { 1: [busy(), busy(), busy(), busy(), busy(), net()] } });
  await uploadFile(h, "i", file(25), signal());
  assert.deepEqual(puts.map((p) => p.n), [1, 2, 3]);
  assert.equal(sleeps.filter((ms) => ms === 7000).length, 5);
});

test("refusals (413, 429 too many uploads, 507 disk full) are not tried again and keep the backend's sentence", async () => {
  for (const [status, msg] of [[413, "Too big for the desk."], [429, "Too many open uploads."], [507, "The server disk is full."]] as const) {
    const { http: h, puts } = fakeHttp({ parts: { 1: [http(status, msg)] } });
    await assert.rejects(uploadFile(h, "i", file(25), signal()), new RegExp(msg.replace(".", "\\.")));
    assert.equal(puts.length, 0);
  }
});

test("complete's 409 resends the missing parts once, then completes again", async () => {
  const { http: h, calls, puts } = fakeHttp({ completes: [http(409, "Missing parts", { missing: [2] })] });
  const out = await uploadFile(h, "i", file(25), signal());
  assert.equal(out.mediaId, "M1");
  assert.deepEqual(puts.map((p) => p.n), [1, 2, 3, 2]);
  assert.equal(calls.filter((c) => c.path.endsWith("/complete")).length, 2);
});

test("complete cut off by Cloudflare (524) waits for the join: 'joining' then 'done' counts as sent", async () => {
  const { http: h, sleeps } = fakeHttp({
    completes: [http(524)],
    gets: [{ upload_id: "U1", parts: 3, state: "joining" }, { upload_id: "U1", parts: 3, state: "joining" }, { upload_id: "U1", parts: 3, state: "done", media_id: "M7" }],
  });
  const phases: UploadPhase[] = [];
  const out = await uploadFile(h, "i", file(25), signal(), null, { onPhase: (p) => phases.push(p) });
  assert.equal(out.mediaId, "M7");
  assert.deepEqual(phases, ["sending", "joining"]);
  assert.deepEqual(sleeps, [JOIN_POLL_MS, JOIN_POLL_MS, JOIN_POLL_MS]);
});

test("a 202 from complete (no media_id yet) and a network error both wait for the join", async () => {
  for (const first of [{ state: "joining" }, net()]) {
    const { http: h } = fakeHttp({ completes: [first], gets: [{ upload_id: "U1", parts: 3, state: "done" }] });
    const out = await uploadFile(h, "i", file(25), signal());
    assert.equal(out.mediaId, null);
  }
});

test("a complete that never arrived (still open) is asked again while waiting", async () => {
  const { http: h, calls } = fakeHttp({ completes: [net()], gets: [{ upload_id: "U1", parts: 3, state: "open" }] });
  const out = await uploadFile(h, "i", file(25), signal());
  assert.equal(out.mediaId, "M1");
  assert.equal(calls.filter((c) => c.path.endsWith("/complete")).length, 2);
});

test("the join is given up after 15 minutes", async () => {
  const joining = { upload_id: "U1", parts: 3, state: "joining" };
  const { http: h } = fakeHttp({ completes: [http(524)], gets: Array.from({ length: 400 }, () => joining) });
  await assert.rejects(uploadFile(h, "i", file(25), signal()), /15 minutes/);
});

test("Retry on an upload still joining goes straight to waiting", async () => {
  const { http: h, puts } = fakeHttp({ gets: [{ upload_id: "U1", parts: 3, state: "joining" }, { upload_id: "U1", parts: 3, state: "done" }] });
  await uploadFile(h, "i", file(25), signal(), "U1");
  assert.equal(puts.length, 0);
});

test("missingParts reads only a 409 with a list", () => {
  assert.deepEqual(missingParts(http(409, "x", { missing: [1, 4] })), [1, 4]);
  assert.equal(missingParts(http(409, "x", "other")), null);
  assert.equal(missingParts(new Error("x")), null);
});

test("a part with no progress is stopped by the watchdog and counts as a failed try", async () => {
  const { http: h } = fakeHttp({ stallOn: 1 });
  assert.ok(STALL_MS >= 90_000);
  await assert.rejects(sendPart(h, "U1", 1, new Blob([new Uint8Array(4)]), () => {}, signal()), /90 seconds/);
});

test("stopping the upload rejects with UploadAborted", async () => {
  const { http: h } = fakeHttp();
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(sendPart(h, "U1", 1, new Blob([new Uint8Array(4)]), () => {}, ctl.signal), (e) => e instanceof UploadAborted);
});

test("Remove: gone (also 404) hides the file; 409 keeps it with the backend's sentence", async () => {
  const base = fakeHttp().http;
  const answering = (err: Error | null): UploadHttp => ({ ...base, json: <T,>() => (err ? Promise.reject(err) : Promise.resolve({} as T)) });
  assert.deepEqual(await cancelUpload(answering(null), "U1"), { removed: true });
  assert.deepEqual(await cancelUpload(answering(http(404)), "U1"), { removed: true });
  assert.deepEqual(await cancelUpload(answering(http(409, "This file is already on the story.")), "U1"), { removed: false, onStory: true, message: "This file is already on the story." });
  const other = await cancelUpload(answering(net()), "U1");
  assert.equal(other.removed, false);
});

test("closing sends DELETE for every unfinished upload and never throws", async () => {
  const { http: h, calls } = fakeHttp();
  const failing: UploadHttp = { ...h, json: <T,>(method: "GET" | "POST" | "DELETE", path: string) => (calls.push({ method, path }), Promise.reject(net()) as Promise<T>) };
  cancelUploadsQuietly(failing, ["A", "B"]);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["DELETE /desk/uploads/A", "DELETE /desk/uploads/B"]);
});
