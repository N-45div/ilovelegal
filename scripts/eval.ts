// Run a benchmark set through the shipped AsOf pipeline and score it with FiscalQA Pro's strict check.
//   npx tsx scripts/eval.ts <paper_r3|heldout|fresh> [workers=3] [--score]   (--score: rescore saved rows, no calls)
//   SAVANT_MODEL=subq-savant-1.5 npx tsx scripts/eval.ts paper_r3            (another model: eval/*/paper_r3.subq-savant-1.5.*)
// Resumable: finished questions are kept in eval/runs/<set>.jsonl. Summary -> eval/results/<set>.json
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from "node:fs";
import { askAsOf, composeAnswer, decide, type AsOfResult } from "../src/lib/asof/pipeline";
import { strictHit } from "../src/lib/asof/numbers";
import { loadCorpus } from "../src/lib/asof/corpus";
import { MODEL } from "../src/lib/asof/savant";

await loadCorpus("fr"); // the benchmark sets are French

type Q = { qid: string; set: string; prompt: string; date: string; gold_label: string; art_pattern: string; target: number; tol: number };
const set = process.argv[2];
const scoreOnly = process.argv.includes("--score");
const workers = Number(process.argv.slice(3).find((a) => /^\d+$/.test(a)) ?? 3);
const qs: Q[] = JSON.parse(readFileSync(`bench/${set}.json`, "utf8"));
mkdirSync("eval/runs", { recursive: true });
mkdirSync("eval/results", { recursive: true });
// Another model (SAVANT_MODEL) keeps its own runs and results, next to the site model's.
const tag = MODEL === "subq-savant-1.4" ? "" : `.${MODEL}`;
const runFile = `eval/runs/${set}${tag}.jsonl`;

type Row = { qid: string; set: string; date: string; gold: string; result: AsOfResult };
const done = new Map<string, Row>();
if (existsSync(runFile))
  for (const line of readFileSync(runFile, "utf8").split("\n").filter(Boolean)) {
    const row: Row = JSON.parse(line);
    if (!row.result.read.error && !row.result.locate.error) done.set(row.qid, row);
  }
const todo = scoreOnly ? [] : qs.filter((q) => !done.has(q.qid));
console.log(`${set}: ${todo.length} to run, ${done.size} kept`);

let i = 0;
async function worker() {
  while (i < todo.length) {
    const q = todo[i++];
    const result = await askAsOf({ question: q.prompt, date: q.date, questionHasDate: true });
    const row: Row = { qid: q.qid, set: q.set, date: q.date, gold: q.gold_label, result };
    done.set(q.qid, row);
    appendFileSync(runFile, JSON.stringify(row) + "\n");
    console.log(`${q.qid}: ${result.status}/${result.answeredBy ?? "-"} pick=${result.locate.picked} gold=${q.gold_label} ` +
      `${Math.round(Math.max(result.read.seconds, result.locate.seconds))}s cached=${result.usage.cachedTokens} ${result.read.error ?? result.locate.error ?? ""}`);
  }
}
await Promise.all(Array.from({ length: workers }, worker));

// ---- score --------------------------------------------------------------------------------------------
// Re-decide every row from its saved raw answers, so the whole set is judged by the current checks.
const byQ = new Map(qs.map((q) => [q.qid, q]));
const rows = qs.map((q) => done.get(q.qid)).filter((r): r is Row => !!r);
const hit = (text: string, q: Q) => strictHit(text, q.art_pattern, q.target, q.tol);
const per = rows.map((r) => {
  const q = byQ.get(r.qid)!;
  const { read, locate } = r.result;
  const d = decide(read.text, locate.text, locate.picked, r.date, "fr", q.prompt);
  return {
    qid: r.qid, set: r.set, status: d.status, answeredBy: d.answeredBy,
    final: hit(composeAnswer(d, read.text, locate.text, locate.picked), q), read: hit(r.result.read.text, q), locate: hit(r.result.locate.text, q),
    pickOk: r.result.locate.picked === q.gold_label, reasked: r.result.locate.reasked,
    error: r.result.read.error ?? r.result.locate.error ?? null,
  };
});
const n = per.length;
const pct = (k: number) => `${k}/${n} (${((100 * k) / n).toFixed(1)}%)`;
const verified = per.filter((p) => p.status === "verified");
const summary = {
  set, n, errors: per.filter((p) => p.error).length,
  final_strict: pct(per.filter((p) => p.final).length),
  read_only_strict: pct(per.filter((p) => p.read).length),
  locate_only_strict: pct(per.filter((p) => p.locate).length),
  right_version_named: pct(per.filter((p) => p.pickOk).length),
  verified: pct(verified.length),
  verified_by_read: verified.filter((p) => p.answeredBy === "read").length,
  verified_by_locate: verified.filter((p) => p.answeredBy === "locate").length,
  wrong_among_verified: verified.filter((p) => !p.final).length,
  flagged: per.filter((p) => p.status === "flagged").length,
  flagged_that_read_got_right: per.filter((p) => p.status === "flagged" && p.read).length,
  reasks: per.filter((p) => p.reasked).length,
};
writeFileSync(`eval/results/${set}${tag}.json`, JSON.stringify({ model: MODEL, summary, per }, null, 1));
console.log(JSON.stringify(summary, null, 1));
