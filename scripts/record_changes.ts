// Record one live "what changed" run, served instantly afterwards for the same start and end versions.
//   npx tsx scripts/record_changes.ts <fr|us|nl|ch|au> <section number> <from YYYY-MM-DD> <to YYYY-MM-DD>   (needs SUBQ_API_KEY)
// Only a run with no error, every change confirmed and nothing left uncovered is kept, in data/demo/changes.json.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { corpus, isIso, loadCorpus } from "../src/lib/asof/corpus";
import { whatChanged, type ChangesResult } from "../src/lib/asof/changes";

const [country, num, from, to] = process.argv.slice(2);
const isDate = (d?: string) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? "");
if (!isIso(country) || !num || !isDate(from) || !isDate(to) || from >= to) {
  console.error("usage: npx tsx scripts/record_changes.ts <fr|us|nl|ch|au> <num> <from> <to>");
  process.exit(1);
}
await loadCorpus(country);
const cid = Object.values(corpus(country).versions).find((v) => v.num === num)?.cid;
if (!cid) throw new Error(`no section ${num} in ${country}`);

const r = await whatChanged({ cid, from, to, country });
console.log(JSON.stringify({ start: r.start, end: r.end, versions: r.versionsInRange.length, error: r.error, seconds: r.seconds, usage: r.usage,
  uncovered: r.uncovered, changes: r.changes.map((c) => ({ confirmed: c.confirmed, summary: c.summary })) }, null, 1));

const ok = !r.error && !!r.start && !!r.end && !r.uncovered.length && r.changes.length > 0 && r.changes.every((c) => c.confirmed);
if (!ok) {
  console.log("not saved: the run has an error, an unconfirmed change or an uncovered step");
  process.exit(2);
}
const file = "data/demo/changes.json";
mkdirSync("data/demo", { recursive: true });
const all: ChangesResult[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
const same = (x: ChangesResult) => (x.country ?? "fr") === country && x.article.cid === cid && x.start?.label === r.start?.label && x.end?.label === r.end?.label;
writeFileSync(file, JSON.stringify([...all.filter((x) => !same(x)), r], null, 1) + "\n");
console.log(`saved to ${file}`);
