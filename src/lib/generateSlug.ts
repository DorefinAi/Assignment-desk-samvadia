// The Generate button in New story (POST /desk/slug/generate): the rules and the trained model make a slug from the story
// on screen. Nothing is saved; the slug goes into the Slug field, where the desk can change it.
import { api } from "./api";

export interface SlugRequest {
  text: string;
  reporterId: string;
  location: string;
  visualType: string;
  /** The code of a reporter being added now; none is saved yet */
  newReporter?: string;
  /** The first message the story is made from: its day goes in the slug */
  itemId: string | null;
}

export interface MadeSlug {
  slug: string;
  /** Its subject words, kept when only the reporter, location or type changes */
  subject: string;
  /** false: the model gave nothing, the rules alone made it */
  model: boolean;
  /** Several reporters share this reporter's code: the slug ends without it, for the desk to write (owner, 26 Dec 2026) */
  sharedCode?: boolean;
}

type Choice = { slug: string; subject: string; model: boolean; shared_code?: boolean };
const made = (c: Choice): MadeSlug => ({ slug: c.slug, subject: c.subject, model: c.model, sharedCode: !!c.shared_code });

const body = (r: SlugRequest) => ({
  text: r.text.slice(0, 21000), reporter_id: r.reporterId || null, city_code: r.location || null,
  story_type: r.visualType || null, item_id: r.itemId, new_reporter: (!r.reporterId && r.newReporter) || null,
});

/** Another slug than those in `tried`; an Error says in plain words why there is none */
export async function generateSlug(request: SlugRequest, tried: string[]): Promise<MadeSlug> {
  const res = await api<{ choice: Choice | null; busy?: boolean }>("/desk/slug/generate", { method: "POST", body: { ...body(request), tried: tried.slice(-60) } });
  if (res.choice) return made(res.choice);
  throw new Error(res.busy ? "The model is busy. Press Generate again in a moment." : tried.length ? "No more ideas for this story. Type the slug." : "No usable words in this story. Type the slug.");
}

/** The same words with the reporter, location or type as they are now; the model is not asked */
export async function rebuildSlug(request: SlugRequest, words: string): Promise<MadeSlug | null> {
  const choice = (await api<{ choice: Choice | null }>("/desk/slug/generate", { method: "POST", body: { ...body(request), text: "", words } })).choice;
  return choice ? made(choice) : null;
}
