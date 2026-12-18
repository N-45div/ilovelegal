// Package recorded Savant runs from eval/runs/*.jsonl as the site's example questions, so the examples answer
// instantly and still show exactly what Savant said and how the checks decided. Nothing is edited: each record
// is a real run, re-decided with the current checks (same as scripts/eval.ts).
//   npx tsx scripts/build_demo.ts   ->  data/demo/recorded.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { composeAnswer, decide } from "../src/lib/asof/pipeline";
import { corpus, loadCorpus } from "../src/lib/asof/corpus";

await loadCorpus("fr");

type Q = { qid: string; prompt: string; date: string; gold_label: string };
const EXAMPLES = [
  { id: "micro", title: "Micro-enterprise turnover ceiling", article: "50-0", match: "régime des micro-entreprises" },
  { id: "dons", title: "Ceiling on donations to food & housing charities (75 %)", article: "200", match: "repas, soins ou logement" },
  { id: "deficit", title: "Income above which farm losses stop being deductible", article: "156", match: "déficit agricole" },
  { id: "salaires", title: "Payroll tax: salary at which the top rate applies", article: "231", match: "taxe sur les salaires" },
  { id: "trainvie", title: "Lifestyle-based taxation threshold", article: "168", match: "train de vie" },
  { id: "pylones", title: "Annual tax per high-voltage pylon (> 350 kV)", article: "1519 A", match: "pylônes" },
];
// "D'après le texte en vigueur au 12 juin 2021, …" -> "D'après le texte en vigueur au {date}, …"
const DATE_PHRASE = /(?<=(?:en vigueur|version en vigueur) (?:au|du) )\d{1,2}(?:er)? [a-zéû]+ \d{4}/i;

const { versions } = corpus();
const out = EXAMPLES.map((e) => ({ ...e, cid: "", template: "", records: [] as Record<string, unknown>[] }));
for (const set of ["paper_r3", "heldout", "fresh"]) {
  const qs: Q[] = JSON.parse(readFileSync(`bench/${set}.json`, "utf8"));
  const byQ = new Map(qs.map((q) => [q.qid, q]));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- eval run lines, read as they were written
  const latest = new Map<string, any>();
  for (const line of readFileSync(`eval/runs/${set}.jsonl`, "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(line);
    if (!r.result.read.error && !r.result.locate.error) latest.set(r.qid, r);
  }
  for (const r of latest.values()) {
    const q = byQ.get(r.qid)!;
    const e = out.find((x) => q.prompt.includes(x.match) && versions[q.gold_label]?.num === x.article);
    if (!e || !DATE_PHRASE.test(q.prompt)) continue;
    const { read, locate } = r.result;
    const d = decide(read.text, locate.text, locate.picked, r.date);
    e.cid = versions[q.gold_label].cid;
    e.template ||= q.prompt.replace(DATE_PHRASE, "{date}");
    e.records.push({
      date: r.date, qid: r.qid, set, prompt: q.prompt,
      status: d.status, answeredBy: d.answeredBy, answer: composeAnswer(d, read.text, locate.text, locate.picked),
      picked: locate.picked, reasked: locate.reasked,
      checks: { versionInForce: d.versionInForce, sameArticle: d.sameArticle, valueInVersion: { read: d.readOk, locate: d.locateOk } },
      read: { text: read.text, value: d.readValue, seconds: read.seconds },
      locate: { text: locate.text, value: d.locateValue, seconds: locate.seconds },
      cachedTokens: r.result.usage.cachedTokens,
    });
  }
}
for (const e of out) e.records.sort((a, b) => String(a.date).localeCompare(String(b.date)));
mkdirSync("data/demo", { recursive: true });
writeFileSync("data/demo/recorded.json", JSON.stringify(out));
for (const e of out) console.log(e.id.padEnd(9), e.records.length, "records", e.template ? "" : "NO TEMPLATE");
