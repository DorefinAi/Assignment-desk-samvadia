// What the profile, leaderboard and log pages get from Samvadia, and how it is put into words. No browser needed, so it
// can be tested.
import type { Role } from "./rbac";

export type Period = "today" | "week" | "month" | "all";
export const PERIODS: { key: Period; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "all", label: "All time" },
];

export interface Ranked { user_id: string; name: string; role: Role; approved: number; place: number }
export interface Leaderboard { period: Period; me: string; people: Ranked[] }
export interface Profile {
  user: { id: string; name: string; username: string; role: Role; active: boolean; since: string };
  approved: number;
  rejected: number;
  edited: number;
  merged: number;
  withdrawn: number;
  minutes_to_approve: number | null;
  place: number | null;
  of: number;
  days: { date: string; approved: number }[];
  districts: { name: string; approved: number }[];
  recent: { item_id: string; slug: string | null; headline: string; district: string | null; at: string }[];
}

/** "45 min", "3 hr 10 min", "2 days" */
export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return `${Math.round(minutes / 1440)} days`;
}

/** 1st, 2nd, 3rd, 11th */
export function ordinal(n: number): string {
  const tens = n % 100;
  return `${n}${tens > 10 && tens < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

export type LogKind = "stories" | "users" | "signins";
export interface LogEntry {
  id: string;
  at: string;
  who: string;
  user_id: string | null;
  kind: LogKind;
  action: string;
  /** The story's slug or headline, or the person's or reporter's name; "" for a sign-in */
  what: string;
  item_id: string | null;
  detail: string;
}

const DID: Record<string, string> = {
  "decision.approve": "approved",
  "decision.reject": "rejected",
  "decision.hold": "put on hold",
  "decision.send_back": "sent back",
  "decision.duplicate": "marked as a duplicate",
  "decision.reopen": "opened again",
  "item.create": "created",
  "item.edit": "edited",
  "item.merge": "merged other stories into",
  "item.merged_into": "merged away",
  "item.unmerge": "un-merged",
  "item.kind": "changed the kind of",
  "item.district": "changed the district of",
  "item.footage": "picked the footage for",
  "item.footage_left_out": "left some footage out of",
  "item.media_left_out": "left some files out of",
  "item.desk_upload": "added files to",
  "item.camera_add": "added camera video to",
  "item.camera_remove": "took camera video off",
  "item.slug_reset": "reset the slug of",
  "item.slug_generate": "made the slug of",
  "item.reporter_edit": "changed the reporter of",
  "item.reply_reopen": "opened again after a reply",
  "story.update": "sent an update of",
  "story.kill": "withdrew",
  "reporter.add": "added the reporter",
  "reporter.edit": "changed the reporter",
  "user.add": "added the user",
  "user.edit": "changed the user",
  "user.permissions": "changed the permissions of",
  "user.password": "changed the password of",
  "signin.success": "signed in",
  "signin.bad_password": "typed a wrong password",
  "signin.locked": "was refused at sign-in",
  "signin.unknown_user": "was tried at sign-in",
};

/** "approved"; an action this desk does not know yet is shown by its own name */
export const didText = (action: string) => DID[action] ?? action.replace(/^[a-z]+\./, "").replace(/_/g, " ");

/** The address of a page of the log */
export function logPath(filter: { person: string; kind: LogKind | ""; from: string; to: string }, before?: string): string {
  const q = new URLSearchParams();
  if (filter.person) q.set("user_id", filter.person);
  if (filter.kind) q.set("kind", filter.kind);
  if (filter.from) q.set("from", filter.from);
  if (filter.to) q.set("to", filter.to);
  if (before) q.set("before", before);
  return `/admin/log${q.size ? `?${q}` : ""}`;
}
