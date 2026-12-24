// Free check of data/demo/credit-us.json (the § 24 child tax credit by tax year) against the real US corpus, no model:
//   npx tsx scripts/check-credit.ts
// Fails unless, for every step: the quote is in its version word for word (the audit's check, quotedInOrder:
// whitespace, quotes and dashes normalised, pieces around "…" in order); it is also in the version that confirms
// each of its tax years (the edition of that year, or for 2004, with no edition, the 2003 one); the quote or the
// version states the amount; and the years of the steps do not overlap.
import { readFileSync } from "node:fs";
import { corpus, inForceVersionOf, loadCorpus } from "../src/lib/asof/corpus";
import { quotedInOrder } from "../src/lib/asof/audit";
import { amountsIn } from "../src/lib/asof/numbers";

type Step = { fromYear: number; toYear: number; amount: number; note?: string; label: string; quote: string };
const data = JSON.parse(readFileSync("data/demo/credit-us.json", "utf8")) as { section: string; fromYear: number; toYear: number; steps: Step[] };

await loadCorpus("us");
const c = corpus("us");
const cid = `us-${data.section}`;
const fails: string[] = [];
const covered = new Set<number>();
for (const s of data.steps) {
  const name = `${s.fromYear}–${s.toYear} ($${s.amount})`;
  const v = c.versions[s.label];
  if (!v || v.cid !== cid) { fails.push(`${name}: ${s.label} is not a version of § ${data.section}`); continue; }
  if (!quotedInOrder(s.quote, c.bodies[s.label] ?? "")) fails.push(`${name}: quote not found word for word in ${s.label}`);
  if (!amountsIn(s.quote, "en").includes(s.amount) && !amountsIn(c.bodies[s.label] ?? "", "en").includes(s.amount))
    fails.push(`${name}: neither the quote nor ${s.label} states ${s.amount}`);
  if (s.fromYear > s.toYear) fails.push(`${name}: years in the wrong order`);
  for (let y = s.fromYear; y <= s.toYear; y++) {
    if (covered.has(y)) fails.push(`${name}: ${y} is in two steps`);
    covered.add(y);
    // The edition that confirms tax year y: its own (the law on 1 January y+1), else the year before's.
    const on = c.editions?.includes(y) ? `${y + 1}-01-01` : c.editions?.includes(y - 1) ? `${y}-01-01` : null;
    const at = on && inForceVersionOf(cid, on, "us");
    if (!at) fails.push(`${name}: no edition confirms tax year ${y}`);
    else if (!quotedInOrder(s.quote, c.bodies[at] ?? "")) fails.push(`${name}: for ${y}, the quote is not in ${at} (the law on ${on})`);
    else console.log(`${y}  $${s.amount}  quoted from ${s.label}, also in ${at} (${c.versions[at].editions} edition${c.versions[at].editions?.includes("–") ? "s" : ""})`);
  }
}
const missing = [];
for (let y = data.fromYear; y <= data.toYear; y++) if (!covered.has(y)) missing.push(y);
if (missing.length) console.log(`not covered (the corpus does not support them): ${missing.join(", ")}`);
for (const f of fails) console.error("FAIL", f);
if (fails.length) process.exit(1);
console.log(`ok: ${data.steps.length} steps, ${covered.size} tax years`);
