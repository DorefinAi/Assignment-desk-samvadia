// The same person typed again, and a message that names its reporter
import { test } from "node:test";
import assert from "node:assert/strict";
import { alreadyListed, namedReporter } from "./reporterNames";
import { ReporterOption } from "@/providers/deskContext";

const r = (id: string, name: string, slugCode: string, cityCode = "JPR") => ({ id, name, slugCode, cityCode }) as unknown as ReporterOption;
const list = [r("1", "Anil Sharma", "ANILSHARMA", "ALW"), r("2", "Alok Badal", "ALOKBADAL", "BRN"), r("3", "Mukesh Rajkumar", "MUKESH", "BUN"), r("4", "Rohitash Saini", "ROHITASH"), r("5", "Sunil Sharma", "SUNIL", "KOT"), r("6", "Sunil Sharma", "SUNIL2", "AJM")];
const message = (rawText: string, reporterName = "", over = {}) => ({ rawText, parsed: reporterName ? { reporterName } : null, reporterId: "3", sentBy: { id: "3" }, ...over }) as never;

test("case, spaces and dots do not make another person", () => {
  for (const name of ["alok badal", "ALOK  BADAL", "Alokbadal", "Alok. Badal"]) assert.equal(alreadyListed(name, list).same?.name, "Alok Badal");
  assert.equal(alreadyListed("Zz Test", list).same, null);
});
test("a name one letter off, or the start of one, is offered", () => {
  assert.deepEqual(alreadyListed("Rohtash Saini", list).like.map((x) => x.name), ["Rohitash Saini"]);
  assert.deepEqual(alreadyListed("Alok", list).like.map((x) => x.name), ["Alok Badal"]);
  assert.deepEqual(alreadyListed("Al", list).like, []);
});
test("a reporter named in the message's slug or its reporter line is taken", () => {
  assert.equal(namedReporter(message("x", "ANILSHARMA"), list, "BUN")?.reporter?.name, "Anil Sharma");
  assert.equal(namedReporter(message("बस पलटी\nReporter: Anil Sharma"), list, "BUN")?.reporter?.name, "Anil Sharma");
});
test("the sender's own name, a name inside a sentence and nobody's name set nothing", () => {
  assert.equal(namedReporter(message("x", "MUKESH"), list, "BUN"), null);
  assert.equal(namedReporter(message("नेता Anil Sharma ने कहा"), list, "BUN"), null);
  assert.equal(namedReporter(message("x", "KOI AUR"), list, "BUN"), null);
});
test("a PTC line and the closing signature name the reporter", () => {
  for (const text of ["बस पलटी\nPTC Anil Sharma", "बस पलटी\n*Closing PTC - Anil Sharma, First India News, Alwar*\nदस घायल", "बस पलटी।\nAnil Sharma", "बस पलटी।\nAnil Sharma\nAlwar",
    "बस पलटी।\nThanks Regards\nAnil Sharma\nFirst India News\nALWAR\n9000000000", "बस पलटी\nक्लोजिंग पीटीसी Anil Sharma"])
    assert.equal(namedReporter(message(text), list, "BUN")?.reporter?.name, "Anil Sharma", text);
});
test("a name in the story itself sets nobody", () => {
  for (const text of ["Anil Sharma\nने बैठक में कहा कि पानी आएगा।", "बैठक में मौजूद रहे:\nAnil Sharma\nRamesh Gupta\nSohan Lal", "मौजूद रहे:\nRamesh Gupta\nAnil Sharma",
    "पानी नहीं आया।\nAnil Sharma\nलोगों ने प्रदर्शन किया।\nरास्ता जाम रहा", "PTC में Anil Sharma ने कहा", "नेता: Anil Sharma", "By Anil Sharma and others the road was blocked\nअंत।"])
    assert.equal(namedReporter(message(text), list, "BUN"), null, text);
});
test("two of one name: the one of the folder's district, else the desk picks", () => {
  assert.equal(namedReporter(message("x\nSunil Sharma"), list, "AJM")?.reporter?.id, "6");
  const open = namedReporter(message("x\nSunil Sharma"), list, "UDR");
  assert.equal(open?.reporter, null);
  assert.equal(open?.choices.length, 2);
});
