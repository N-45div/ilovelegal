// Free check of the "same figures before and after" rule (bracketOn) over the real US corpus, no model:
//   npx tsx scripts/check-bracket.ts
// For every section on 1 June of every year the corpus covers, the version in force is either confirmed by an
// edition (not stale), bracketed (stale, but editions Y-1 and Y state the same amounts and rates), or unconfirmed.
import { bracketOn, corpus, inForceVersionOf, loadCorpus, staleOn } from "../src/lib/asof/corpus";
import { articles } from "../src/lib/asof/scope";

await loadCorpus("us");
const c = corpus("us");
const years = Object.values(c.versions).flatMap((v) => [Number(v.debut.slice(0, 4)), Number(v.fin.slice(0, 4))]);
const count = { pairs: 0, confirmed: 0, bracketed: 0, unconfirmed: 0 };
const byYear = new Map<number, string>();
for (let y = Math.min(...years); y <= Math.max(...years); y++) {
  const date = `${y}-06-01`;
  for (const a of articles("us")) {
    const label = inForceVersionOf(a.cid, date, "us");
    if (!label) continue;
    count.pairs++;
    const kind = !staleOn(label, date, "us").stale ? "confirmed" : bracketOn(label, date, "us") ? "bracketed" : "unconfirmed";
    count[kind]++;
    byYear.set(y, (byYear.get(y) ?? "") + (kind === "confirmed" ? "." : kind === "bracketed" ? "b" : "x"));
  }
}
for (const [y, marks] of byYear) console.log(y, marks);
console.log("(. confirmed by an edition, b same figures in editions Y-1 and Y, x not checked)");
console.log(JSON.stringify(count));

const cid = articles("us").find((a) => a.num === "24")!.cid;
const at = (date: string) => bracketOn(inForceVersionOf(cid, date, "us")!, date, "us");
const fails: string[] = [];
if (at("2021-06-01")) fails.push("§ 24 on 2021-06-01 is bracketed, but the 2021 edition adds $3,000");
const b = at("2011-06-01");
if (!b || b.before !== 2010 || b.after !== 2011) fails.push(`§ 24 on 2011-06-01 should be bracketed by the 2010 and 2011 editions: ${JSON.stringify(b)}`);
for (const f of fails) console.error("FAIL", f);
if (fails.length) process.exit(1);
console.log("ok: § 24 bracketed on 2011-06-01 (2010 and 2011 editions), not on 2021-06-01");
