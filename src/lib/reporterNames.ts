// Names in the reporter list: the same person typed again, and a message that names its reporter (owner, 25 Dec 2026).
import { ReporterOption } from "@/providers/deskContext";
import { IntakeItem } from "@/types/desk";

/** A name whatever its case, spaces and dots */
export const sameNameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "");

/** One letter more, less or other (Rohitash, Rohtash), or two neighbours swapped */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 6) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** Who a typed name may already be: `same` is that very name, `like` nearly the same ones or names that start with it */
export function alreadyListed<T extends Pick<ReporterOption, "name">>(name: string, reporters: T[]): { same: T | null; like: T[] } {
  const key = sameNameKey(name);
  if (key.length < 3) return { same: null, like: [] };
  const same = reporters.find((r) => sameNameKey(r.name) === key) ?? null;
  const like = same ? [] : reporters.filter((r) => { const k = sameNameKey(r.name); return nearly(k, key) || (key.length >= 4 && k.startsWith(key)); }).slice(0, 3);
  return { same, like };
}

export interface NamedReporter { /** The one to set; null: several have this name, the desk picks */ reporter: ReporterOption | null; name: string; choices: ReporterOption[] }

/** "PTC Naresh Sharma", "Closing PTC - Anil Sharma, First India News, Alwar", "Reporter: Anil Sharma" */
const CREDIT = /^\W*(?:(?:closing|क्लोजिंग)\s+)?(?:ptc|p\.t\.c\.?|पीटीसी|पी\.टी\.सी\.?|reporter|report by|रिपोर्टर|संवाददाता)(?![\p{L}\p{M}])[\s:_\-–—]*/iu;
/** What a signature has under the name: a number, a mail address, the channel, the job */
const CONTACT = /\d{5}|@|first\s*india|फर्स्ट\s*इंडिया|reporter|editor|संवाददाता|रिपोर्टर/i;
const BARE_NAME = /^[A-Za-z.]+(?:\s+[A-Za-z.]+){1,2}$/;

/** The names a message is signed with: its PTC and reporter lines, and the name its closing signature starts with. Never
 *  one from the story itself (owner, 25 Dec 2026), so not one of a list of people either. */
export function signedNames(text: string): string[] {
  const lines = text.split("\n").map((line) => line.replace(/[*_]+(?=\s|$)|(?<=^|\s)[*_]+/g, "").trim()).filter(Boolean);
  const names: string[] = [];
  lines.forEach((line, n) => {
    if (line.length > 90) return;
    if (CREDIT.test(line)) { names.push(line.replace(CREDIT, "").split(/[,|(]|\s[-–—]\s*/)[0].trim()); return; }
    const under = lines.slice(n + 1);
    if (line.length > 40 || under.length > 8 || under.some((x) => x.length > 60 || /[।!?]/.test(x))) return;
    if (under.length && !under.some((x) => CONTACT.test(x)) && !(under.length === 1 && !/\s/.test(under[0]))) return;
    const above = lines[n - 1] ?? "";
    if (BARE_NAME.test(above) && !/thank|regard/i.test(above)) return; // one of a list of people
    names.push(line);
  });
  return names.filter(Boolean);
}

/** The reporter a message names, when that is not the person who sent it: in the slug they typed, or in how it is signed
 *  (signedNames), exactly as in the list. Null when it names nobody, or its sender. Several of one name: the one of `district`. */
export function namedReporter(item: Pick<IntakeItem, "parsed" | "rawText" | "reporterId" | "sentBy">, reporters: ReporterOption[], district: string): NamedReporter | null {
  const owner = reporters.find((r) => r.id === (item.sentBy?.id || item.reporterId));
  const said = [item.parsed?.reporterName ?? "", ...signedNames(item.rawText)].map((name) => ({ name: name.trim(), key: sameNameKey(name) })).filter((x) => x.key.length >= 4);
  const words = (name: string) => name.split(/\s+/).map(sameNameKey).filter(Boolean);
  for (const [n, { name, key }] of said.entries()) {
    const fromSlug = n === 0 && !!item.parsed?.reporterName;
    const full = (r: ReporterOption) => sameNameKey(r.name) === key || (fromSlug && r.slugCode.toLowerCase() === key);
    // A slug often ends in the first or last name only: enough to know its own sender by, and to see that others share it
    const partly = (r: ReporterOption) => full(r) || (fromSlug && (words(r.name).includes(key) || nearly(sameNameKey(r.name), key)));
    if (owner && (partly(owner) || (fromSlug && sameNameKey(owner.name).startsWith(key)))) return null;
    const exact = reporters.filter(full);
    if (!exact.length) continue;
    const choices = reporters.filter(partly);
    const here = choices.filter((r) => district && r.cityCode === district);
    const one = choices.length === 1 ? choices[0] : here.length === 1 ? here[0] : null;
    return { reporter: one, name, choices };
  }
  return null;
}
