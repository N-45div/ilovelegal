// Ask one question live from the command line, through the same pipeline as the site.
//   npx tsx scripts/ask.ts <fr|us|nl|ch|au> <YYYY-MM-DD> "question" [--save]     (needs SUBQ_API_KEY)
// --save keeps an error-free run in data/demo/answers.json, served instantly for the same question and date.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { loadCorpus, isIso } from "../src/lib/asof/corpus";
import { askAsOf } from "../src/lib/asof/pipeline";
import { keyOf, toSaved, type Saved } from "../src/lib/asof/saved";

const save = process.argv.includes("--save");
const [country, date, ...words] = process.argv.slice(2).filter((a) => a !== "--save");
if (!isIso(country) || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") || !words.length) {
  console.error('usage: npx tsx scripts/ask.ts <fr|us|nl|ch|au> <YYYY-MM-DD> "question"');
  process.exit(1);
}
await loadCorpus(country);
const r = await askAsOf({ country, date, question: words.join(" ") });
console.log(JSON.stringify({ status: r.status, answeredBy: r.answeredBy, version: r.version && { ...r.version, text: undefined }, checks: r.checks,
  values: { read: r.read.value, locate: r.locate.value }, picked: r.locate.picked, reasked: r.locate.reasked,
  seconds: { read: r.read.seconds, locate: r.locate.seconds }, usage: r.usage, errors: [r.read.error, r.locate.error].filter(Boolean) }, null, 1));
console.log("\n--- answer ---\n" + r.answer);
console.log("\n--- locate ---\n" + r.locate.text);

if (save && !r.read.error && !r.locate.error) {
  const file = "data/demo/answers.json";
  mkdirSync("data/demo", { recursive: true });
  const q = words.join(" ");
  const all: Saved[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const kept = all.filter((x) => !(x.country === country && x.date === date && keyOf(x.question) === keyOf(q)));
  writeFileSync(file, JSON.stringify([...kept, toSaved(country, date, q, r)], null, 1) + "\n");
  console.log(`saved to ${file}`);
}
