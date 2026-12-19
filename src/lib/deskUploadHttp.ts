"use client";

// The real UploadHttp for lib/uploads.ts: the same API base, session cookie and CSRF header as api(), and
// XMLHttpRequest for the parts, since fetch gives no upload progress.
import { API_URL } from "./api";
import { clearSession, readSession, refreshMe } from "./auth";
import { UploadHttp, UploadHttpError } from "./uploads";

/** The backend's sentence from a refusal body; the body itself when it is not FastAPI's {detail} (409 {missing}) */
function refusal(status: number, body: unknown, retryAfterHeader: string | null = null): UploadHttpError {
  const b = body && typeof body === "object" ? (body as { detail?: unknown }) : null;
  const detail = b && "detail" in b ? b.detail : body;
  // Cloudflare's own pages (502, 524) are HTML, not the backend's sentence
  let text = status === 524 || status === 502 ? "The server took too long to answer." : `Request failed (${status}).`;
  if (typeof detail === "string" && detail.trim()) text = detail;
  else if (Array.isArray(detail) && detail[0]?.msg) text = String(detail[0].msg);
  else if (detail && typeof detail === "object" && typeof (detail as { message?: unknown }).message === "string") text = (detail as { message: string }).message;
  if (status === 401) clearSession();
  if (status === 403) void refreshMe();
  return new UploadHttpError(status, text, detail, retryAfter(retryAfterHeader));
}

/** Retry-After in seconds (a number, or an HTTP date); null when missing or unreadable */
function retryAfter(header: string | null): number | null {
  if (!header) return null;
  const n = Number(header);
  if (Number.isFinite(n)) return Math.max(0, n);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

function headers(method: string): Record<string, string> {
  const out: Record<string, string> = {};
  const csrf = readSession()?.csrf;
  if (method !== "GET" && csrf) out["X-CSRF"] = csrf;
  return out;
}

export const deskUploadHttp: UploadHttp = {
  async json<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
    const h = headers(method);
    if (body !== undefined) h["Content-Type"] = "application/json";
    const res = await fetch(API_URL + path, { method, credentials: "include", headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw refusal(res.status, parse(text), res.headers.get("Retry-After"));
    return (text ? parse(text) : {}) as T;
  },

  putPart(path, bytes, onProgress, signal) {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", API_URL + path);
      xhr.withCredentials = true;
      for (const [k, v] of Object.entries(headers("PUT"))) xhr.setRequestHeader(k, v);
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.upload.onprogress = (e) => onProgress(e.loaded);
      const stop = () => xhr.abort();
      signal.addEventListener("abort", stop);
      const done = () => signal.removeEventListener("abort", stop);
      xhr.onload = () => {
        done();
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(refusal(xhr.status, parse(xhr.responseText), xhr.getResponseHeader("Retry-After")));
      };
      xhr.onerror = () => {
        done();
        reject(new Error("The connection dropped while sending the file."));
      };
      xhr.onabort = () => {
        done();
        reject(new DOMException("Aborted", "AbortError"));
      };
      xhr.send(bytes);
    });
  },

  sleep(ms, signal) {
    return new Promise<void>((resolve) => {
      const t = setTimeout(finish, ms);
      function finish() {
        clearTimeout(t);
        signal.removeEventListener("abort", finish);
        resolve();
      }
      signal.addEventListener("abort", finish);
    });
  },

  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
