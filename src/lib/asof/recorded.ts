// Recorded Savant runs served instantly for the site's examples: answers (France, scripts/build_demo.ts) and change
// histories (France and the US, scripts/record_changes.ts). A record answers another date only when the same
// version was in force on both dates, so the text Savant read is identical; the UI says it is a recorded reading.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { inForceVersionOf, type Iso } from "./corpus";
import type { ChangesResult } from "./changes";

export type RecordedAsk = {
  date: string; qid: string; set: string; prompt: string;
  status: "verified" | "flagged"; answeredBy: "read" | "locate" | null; answer: string;
  picked: string | null; reasked: boolean;
  checks: { versionInForce: boolean; sameArticle: boolean; valueInVersion: { read: boolean; locate: boolean } };
  read: { text: string; value: number | null; seconds: number };
  locate: { text: string; value: number | null; seconds: number };
  cachedTokens: number;
};
export type Example = { id: string; title: string; article: string; cid: string; template: string; records: RecordedAsk[] };

const dir = path.join(process.cwd(), "data", "demo");
const load = <T,>(f: string, empty: T): T =>
  existsSync(path.join(dir, f)) ? (JSON.parse(readFileSync(path.join(dir, f), "utf8")) as T) : empty;

let examples: Example[] | null = null;
export const allExamples = () => (examples ??= load<Example[]>("recorded.json", []));

export function recordedAnswer(exampleId: string, date: string): RecordedAsk | null {
  const e = allExamples().find((x) => x.id === exampleId);
  if (!e) return null;
  const v = inForceVersionOf(e.cid, date);
  if (!v) return null;
  const same = e.records.filter((r) => inForceVersionOf(e.cid, r.date) === v);
  return same.find((r) => r.date === date) ?? same.find((r) => r.status === "verified") ?? same[0] ?? null;
}

let changes: ChangesResult[] | null = null;
export const allChanges = () => (changes ??= load<ChangesResult[]>("changes.json", []));

/** A recorded change history over exactly the same versions (same start and end version), France or the US. */
export function recordedChanges(cid: string, from: string, to: string, iso: Iso = "fr"): ChangesResult | null {
  const a = inForceVersionOf(cid, from, iso);
  const b = inForceVersionOf(cid, to, iso);
  if (!a || !b) return null;
  // Served as recorded, with the dates it was recorded for (the UI marks it as a recorded reading).
  return allChanges().find((c) => (c.country ?? "fr") === iso && c.article.cid === cid && c.start?.label === a && c.end?.label === b) ?? null;
}
