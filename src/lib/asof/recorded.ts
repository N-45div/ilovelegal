// Recorded Savant change histories (France and the US, scripts/record_changes.ts), served instantly for the same
// pair of versions; the UI says it is a recorded reading. Recorded answers live in saved.ts.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { inForceVersionOf, type Iso } from "./corpus";
import type { ChangesResult } from "./changes";

const dir = path.join(process.cwd(), "data", "demo");
const load = <T,>(f: string, empty: T): T =>
  existsSync(path.join(dir, f)) ? (JSON.parse(readFileSync(path.join(dir, f), "utf8")) as T) : empty;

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
