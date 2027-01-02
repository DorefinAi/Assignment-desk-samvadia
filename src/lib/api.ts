"use client";

// Talks to the Vartmaan backend. With NEXT_PUBLIC_API_URL unset the desk runs on its demo data,
// as before; set it (e.g. http://localhost:8000 for `python -m app.devstack`) to use the real API.
import { forgetReads } from "./recentReads";
import { clearSession, readSession, refreshMe } from "./auth";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
export const apiEnabled = API_URL !== "";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The backend's "detail" as sent; an object for structured refusals like {code: "district_needed", ...} */
    public detail: unknown = undefined
  ) {
    super(message);
  }
}

/** The text inside a backend "detail": a string, a validation list, or an object with a message */
function detailText(detail: unknown, status: number): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  if (detail && typeof detail === "object" && typeof (detail as { message?: unknown }).message === "string") return (detail as { message: string }).message;
  return `Request failed (${status}).`;
}

/** The backend's error text ("detail"), or a plain fallback. */
export async function errorMessage(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return detailText(body?.detail, res.status);
}

/** JSON request with the session cookie, and the CSRF header on anything that changes data. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const csrf = readSession()?.csrf;
  if (method !== "GET" && csrf) headers["X-CSRF"] = csrf;

  const res = await fetch(API_URL + path, { method, credentials: "include", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  if (!res.ok) {
    // The session ended on the server (expired or logged out elsewhere): back to the sign-in page
    if (res.status === 401) clearSession();
    // Their pages or actions changed mid-session: re-read /me so the nav, page guard and buttons catch up
    if (res.status === 403) void refreshMe();
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, detailText(body?.detail, res.status), body?.detail);
  }
  // Opening a story marks it read: that changes nothing a page keeps
  if (method !== "GET" && !/\/(un)?read$/.test(path)) forgetReads();
  return res.json() as Promise<T>;
}

/** Shown when the backend refuses something because this person's access changed. */
export const ACCESS_CHANGED = "Your access has changed, so the desk could not do that. The pages and buttons now show what you can use.";

/** A 403: refused for lack of permission, not because something went wrong */
export const isForbidden = (err: unknown) => err instanceof ApiError && err.status === 403;

/** What to say when a change to a user is refused. The backend says why when it is about the other person ("This person
 *  has access you do not have"); only its general refusals mean that one's own access changed. */
export const userRefusal = (err: unknown, fallback: string) =>
  err instanceof ApiError && err.status === 403 && /^(Your role cannot|You cannot open)/.test(err.message) ? ACCESS_CHANGED : err instanceof Error ? err.message : fallback;
