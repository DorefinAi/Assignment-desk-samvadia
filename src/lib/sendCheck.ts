// Asked before New story's Send changes anything (owner, 26 Dec 2026): a refused Send makes no story and combines no
// messages. And the folders a district's story can go in, for the Place list (Jaipur Rural keeps its stories by tehsil).
import { api } from "./api";

export interface SendCheck {
  slug: string;
  itemIds: string[];
  districtCode: string;
  place: string;
  footagePath: string | null;
  /** The story has files of its own to save: from its messages or attached from the PC */
  files: boolean;
}

/** What would stop Send, in a sentence; null when nothing would */
export async function sendCheck(c: SendCheck): Promise<string | null> {
  const res = await api<{ problem: string | null }>("/desk/send-check", { method: "POST", body: {
    slug: c.slug, item_ids: c.itemIds, district_code: c.districtCode || null, place: c.place || null,
    footage_path: c.footagePath, files: c.files,
  } });
  return res.problem;
}

export interface DistrictPlaces {
  places: { folder: string; name: string }[];
  /** Sorted by tehsil: a story whose slug names no tehsil needs one picked */
  tehsil: boolean;
}

export async function districtPlaces(code: string): Promise<DistrictPlaces> {
  return api<DistrictPlaces>(`/desk/districts/${encodeURIComponent(code)}/places`);
}
