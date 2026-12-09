// India time (IST, UTC+05:30, no daylight saving) for the inbox's time filter, whatever the browser's zone.
import { InboxFilters, RangePreset } from "@/types/desk";

const OFFSET_MS = 330 * 60000;
const pad = (n: number) => String(n).padStart(2, "0");

/** IST wall clock for a moment: "2026-10-27T09:30" (what a datetime-local input shows) */
export function toIstLocal(ms: number): string {
  const d = new Date(ms + OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "2026-10-27T09:30" read as IST, as epoch ms; NaN when it isn't a date and time */
export function fromIstLocal(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - OFFSET_MS;
}

/** ISO with the IST offset, as the API takes it: "2026-10-27T09:30:00+05:30" */
export function toIstIso(ms: number): string {
  const d = new Date(ms + OFFSET_MS);
  return `${toIstLocal(ms)}:${pad(d.getUTCSeconds())}+05:30`;
}

/** Midnight IST at the start of the IST day that holds `ms` */
export function istDayStart(ms: number): number {
  const local = toIstLocal(ms);
  return fromIstLocal(`${local.slice(0, 10)}T00:00`);
}

/** The [from, to) window a filter means right now, as epoch ms. Either end may be open. */
export function rangeWindow(filters: Pick<InboxFilters, "range" | "customFrom" | "customTo">, now = Date.now()): { from: number | null; to: number | null } {
  switch (filters.range) {
    case "1h":
      return { from: now - 3600000, to: null };
    case "24h":
      return { from: now - 86400000, to: null };
    case "today":
      return { from: istDayStart(now), to: null };
    case "custom": {
      const from = fromIstLocal(filters.customFrom);
      const to = fromIstLocal(filters.customTo);
      return { from: Number.isNaN(from) ? null : from, to: Number.isNaN(to) ? null : to };
    }
    default:
      return { from: null, to: null };
  }
}

export const RANGE_LABEL: Record<RangePreset, string> = { any: "Any time", "1h": "Last hour", today: "Today", "24h": "Last 24 hours", custom: "Custom range" };

/** "27 Oct, 09:30" in IST */
export function istStamp(ms: number): string {
  return new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

/** "14:30" in IST */
export function istClock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
}

/** "2026-12-02" -> "2nd Dec". Read as a calendar date in UTC, so the browser's own zone can't shift the day. */
export function shortDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const n = d.getUTCDate();
  const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${suffix} ${d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}`;
}

/** What the time filter pill says; a whole single day reads "2nd Dec" */
export function rangeLabel(filters: Pick<InboxFilters, "range" | "customFrom" | "customTo">): string {
  if (filters.range !== "custom") return RANGE_LABEL[filters.range];
  const day = dayOfFilter(filters, "");
  if (day) return shortDay(day);
  const { from, to } = rangeWindow(filters);
  if (from !== null && to !== null) return `${istStamp(from)} to ${istStamp(to)}`;
  if (from !== null) return `From ${istStamp(from)}`;
  if (to !== null) return `Until ${istStamp(to)}`;
  return RANGE_LABEL.any;
}

/** Client-side copy of the list filters, for demo data and for a backend that ignores the new query parameters.
 *  A filter on a field the item doesn't carry (an older backend) lets the item through. */
export function matchesFilters(item: { receivedAt: string; listAt?: string; kind?: string; district?: { code: string } | null }, filters: InboxFilters, now = Date.now()): boolean {
  const { from, to } = rangeWindow(filters, now);
  // The list's time (list_at): a merge target counts at its newest story, as on the backend
  const at = new Date(item.listAt || item.receivedAt).getTime();
  if (from !== null && at < from) return false;
  if (to !== null && at >= to) return false;
  if (item.kind && item.kind !== filters.kind) return false;
  if (filters.district && item.district !== undefined && item.district?.code !== filters.district) return false;
  return true;
}

/** The filter for one whole IST day ("2026-12-02"). Today is the rolling "today" preset, not a fixed range, so the
 *  desk moves on to the new day at IST midnight instead of staying on yesterday. `to` is exclusive (received_at < to),
 *  as on the backend, so the next midnight belongs to the next day. */
export function dayFilter(day: string, today?: string): Pick<InboxFilters, "range" | "customFrom" | "customTo"> {
  if (day === today) return { range: "today", customFrom: "", customTo: "" };
  const next = toIstLocal(fromIstLocal(`${day}T00:00`) + 86400000).slice(0, 10);
  return { range: "custom", customFrom: `${day}T00:00`, customTo: `${next}T00:00` };
}

/** The IST day a filter covers when it is exactly one day ("today" counts), else null */
export function dayOfFilter(filters: Pick<InboxFilters, "range" | "customFrom" | "customTo">, today: string): string | null {
  if (filters.range === "today") return today;
  if (filters.range !== "custom") return null;
  const day = filters.customFrom.slice(0, 10);
  const want = dayFilter(day);
  return filters.customFrom === want.customFrom && filters.customTo === want.customTo ? day : null;
}
