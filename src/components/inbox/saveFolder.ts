// Which district folder a New story is saved in, and why: shown before Send, and exactly what Send uses.
import { District } from "@/types/desk";

export interface FolderInput {
  /** Picked in "Save in folder" */
  picked: string;
  /** Location, only when the desk changed it */
  location: string;
  /** The story's own district in Samvadia (its slug, or its reporter) */
  story: District | null | undefined;
  /** The desk picked another reporter than the story came with, so the story's district may change */
  reporterChanged: boolean;
  /** The desk emptied the Reporter field: no folder until there is one again, or one is picked (owner, 25 Dec 2026) */
  cleared?: boolean;
  reporter: string;
}
export interface Folder { code: string; why: string }

export function saveFolder(x: FolderInput): Folder {
  if (x.picked) return { code: x.picked, why: "You picked it." };
  if (x.location) return { code: x.location, why: "From Location." };
  if (x.cleared) return { code: "", why: "" };
  if (x.story?.code && !(x.reporterChanged && x.reporter)) return { code: x.story.code, why: "From the slug or the reporter. Change it if the story is from another district." };
  if (x.reporter) return { code: x.reporter, why: "The reporter's district. Change it if the story is from another one." };
  return { code: "", why: "" };
}
