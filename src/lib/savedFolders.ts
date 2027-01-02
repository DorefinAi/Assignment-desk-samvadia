// The FTP folders page: every approved story's folder, of any day (GET /desk/ftp/folders). Sample data has no server, so
// there the page is made from the stories in the desk.
import type { FtpFolder, IntakeItem, Priority } from "@/types/desk";

export interface SavedFile { name: string; content_type: string | null; size_bytes: number | null }
export interface SavedFolder {
  item_id: string;
  slug: string | null;
  headline: string;
  priority: Priority;
  district_code: string | null;
  district: string | null;
  folder: string;
  received_at: string;
  approved_at: string | null;
  files: SavedFile[];
  /** On the newsroom drive now; null when the drive did not answer */
  on_drive: boolean | null;
}
export interface FolderDay { date: string; count: number; districts: { code: string | null; name: string | null; count: number }[] }
/** total: stories with a folder. folder_count: the folders, which stories with one slug share */
export interface SavedFolders { days: FolderDay[]; total: number; folder_count: number; size_bytes: number; folders: SavedFolder[]; more: boolean }
export type FolderFilter = { day: string; district?: string } | null;

export function foldersPath(filter: FolderFilter, words: string, offset = 0): string {
  const q = new URLSearchParams();
  if (filter) q.set("day", filter.day);
  if (filter?.district) q.set("district", filter.district);
  if (words.trim()) q.set("q", words.trim());
  if (offset) q.set("offset", String(offset));
  return `/desk/ftp/folders${q.size ? `?${q}` : ""}`;
}

/** "0 MB", "340 MB", "1.2 GB", "1.8 TB" */
export function sizeText(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  if (mb < 1000) return `${mb > 0 && mb < 10 ? mb.toFixed(1) : mb.toFixed(0)} MB`;
  const gb = mb / 1024;
  return gb < 1000 ? `${gb.toFixed(gb < 10 ? 1 : 0)} GB` : `${(gb / 1024).toFixed(1)} TB`;
}

/** The same answer from the stories in the desk, for sample data */
export function foldersOf(folders: readonly FtpFolder[], items: readonly IntakeItem[], filter: FolderFilter, words: string, placeName: (code: string) => string, pathOf: (folder: FtpFolder) => string): SavedFolders {
  const byId = new Map(items.map((i) => [i.id, i]));
  const all = folders.map((f): SavedFolder => {
    const item = byId.get(f.itemId);
    return {
      item_id: f.itemId, slug: f.slug, headline: item?.draft.headline ?? "", priority: item?.draft.priority ?? "normal",
      district_code: f.locationCode, district: placeName(f.locationCode), folder: pathOf(f), received_at: f.createdAt, approved_at: null,
      files: (item?.attachments ?? []).filter((a) => f.attachmentIds.includes(a.id)).map((a) => ({ name: a.fileName, content_type: `${a.kind}/*`, size_bytes: a.sizeMb * 1024 ** 2 })),
      on_drive: true,
    };
  });
  const dayOfFolder = new Map(folders.map((f) => [f.itemId, f.date]));
  const days = new Map<string, FolderDay>();
  for (const f of all) {
    const date = dayOfFolder.get(f.item_id)!;
    const day = days.get(date) ?? { date, count: 0, districts: [] };
    days.set(date, day);
    day.count += 1;
    const place = day.districts.find((d) => d.code === f.district_code);
    if (place) place.count += 1;
    else day.districts.push({ code: f.district_code, name: f.district, count: 1 });
  }
  const q = words.trim().toLowerCase();
  const shown = all.filter((f) => (!filter || (dayOfFolder.get(f.item_id) === filter.day && (!filter.district || f.district_code === filter.district))) && (!q || `${f.slug} ${f.headline}`.toLowerCase().includes(q)));
  return {
    days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)), total: all.length, folder_count: new Set(all.map((f) => f.folder.toLowerCase())).size,
    size_bytes: all.reduce((n, f) => n + f.files.reduce((m, x) => m + (x.size_bytes ?? 0), 0), 0),
    folders: shown.sort((a, b) => b.received_at.localeCompare(a.received_at)), more: false,
  };
}
