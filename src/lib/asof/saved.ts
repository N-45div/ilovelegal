// Saved live answers (any country): real runs from scripts/ask.ts --save, served instantly when the same
// question is asked for the same date. Version texts are not stored; they are read back from the corpus.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { corpus, inForceVersionOf, type Iso } from "./corpus";
import type { AsOfResult } from "./pipeline";
import { undated } from "./undated";
import { ABOUT } from "../countries";

export type Saved = { country: Iso; date: string; question: string; savedAt: string; result: AsOfResult };
const FILE = path.join(process.cwd(), "data", "demo", "answers.json");

export const keyOf = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

let all: Saved[] | null = null;
export const allSaved = (): Saved[] => (all ??= existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Saved[]) : []);

/**
 * A saved answer also serves another date when its verified version is still the one in force then (where
 * versions have exact dates and each sets one figure: not the US, not Australia): the answer depends only on that version. Questions that name a date
 * ("on 1 January 2019") are fixed to that date anyway.
 */
function sameVersion(s: Saved, date: string): boolean {
  const v = s.result.version;
  if (!ABOUT[s.country].exact || ABOUT[s.country].byYear || s.result.status !== "verified" || !v) return false;
  const cid = corpus(s.country).versions[v.label]?.cid;
  return !!cid && inForceVersionOf(cid, date, s.country) === v.label;
}

/** The saved run for this question and date (or a date with the same version in force), and its own date. */
export function savedAnswer(country: Iso, date: string, question: string): { result: AsOfResult; recordedFor: string } | null {
  const mine = allSaved().filter((x) => x.country === country);
  const same = mine.filter((x) => keyOf(x.question) === keyOf(question));
  // After a date change the UI asks the question without its date: the saved run still serves while its version is in force.
  const bare = keyOf(undated(question));
  const s = same.find((x) => x.date === date) ?? same.find((x) => sameVersion(x, date))
    ?? mine.find((x) => keyOf(undated(x.question)) === bare && sameVersion(x, date));
  if (!s) return null;
  const r = s.result;
  const result = r.version ? { ...r, version: { ...r.version, text: corpus(country).bodies[r.version.label] ?? "" } } : r;
  return { result, recordedFor: s.date };
}

/** For scripts: the record to append, without the version text. */
export const toSaved = (country: Iso, date: string, question: string, result: AsOfResult): Saved => ({
  country, date, question, savedAt: new Date().toISOString(),
  result: result.version ? { ...result, version: { ...result.version, text: "" } } : result,
});
