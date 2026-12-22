// Savant 1.4 against 1.5 on the live agent, for every country on the globe that has no dated corpus.
//   npx tsx scripts/compare-live.ts [workers=3] [--only=Germany,Japan] [--report]   (needs SUBQ_API_KEY and MONID_API_KEY)
// Each country's official text is found and fetched once (Monid), then both models read that same text with the
// site's own prompt and the site's own checks. Which model reads first alternates by country. Resumable: finished
// countries are kept in eval/runs/live-compare.jsonl (local, not committed). Report -> data/release/live.json
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from "node:fs";
import { isOfficial, liveAnswer, type Fetched, type LiveResult } from "../src/lib/live/agent";

const MODELS = ["subq-savant-1.4", "subq-savant-1.5"] as const;
const QUESTION = "What is the standard VAT or sales tax rate?"; // the site's first suggested live question
// Not asked: places with no law of their own to fetch, and France and the US, which have dated corpora (measured
// by scripts/eval.ts and scripts/audit.ts instead).
const SKIP = new Set(["Antarctica", "Fr. S. Antarctic Lands", "Falkland Is.", "W. Sahara", "Somaliland", "N. Cyprus", "France", "United States of America"]);
const MONID_CAP_USD = Number(process.env.COMPARE_MONID_CAP_USD ?? 2);
// Savant input tokens across both models: 200M is $10 at SubQ's December price ($0.05/M), less where cached.
const SAVANT_CAP_TOKENS = Number(process.env.COMPARE_SAVANT_CAP_TOKENS ?? 200_000_000);

type ModelRun = { status: LiveResult["status"] | "error"; answer: string; quote: string; asWritten: string | null; rate: number | null;
  checks: LiveResult["checks"] | null; seconds: number; promptTokens: number; attempts: number; error?: string };
type Row = { country: string; question: string; order: string[]; url: string; domain: string; official: boolean; chars: number;
  monidUsd: number; fetchError?: string; runs: Record<string, ModelRun>; ranAt: string };

const runFile = "eval/runs/live-compare.jsonl";
const outFile = "data/release/live.json";
const countries: string[] = (JSON.parse(readFileSync("public/world/countries-110m.json", "utf8")) as { name: string }[])
  .map((c) => c.name).filter((n) => !SKIP.has(n)).sort((a, b) => a.localeCompare(b, "en"));
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const workers = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 3);

const done = new Map<string, Row>();
if (existsSync(runFile)) for (const l of readFileSync(runFile, "utf8").split("\n").filter(Boolean)) { const r: Row = JSON.parse(l); done.set(r.country, r); }
const todo = process.argv.includes("--report") ? [] : countries.filter((c) => (!only || only.includes(c)) && !done.has(c));
let monid = [...done.values()].reduce((a, r) => a + r.monidUsd, 0);
let tokens = [...done.values()].reduce((a, r) => a + Object.values(r.runs).reduce((b, x) => b + x.promptTokens, 0), 0);
console.log(`${countries.length} countries, ${done.size} done, ${todo.length} to run, Monid so far $${monid.toFixed(3)}`);

/** The rate the answer gives, in percent: the first "x %" / "x per cent" / "x percent" in it. */
const rateOf = (s: string) => {
  const m = s.replace(/(\d),(\d)/g, "$1.$2").match(/(\d+(?:\.\d+)?)\s*(?:%|per\s?cent|percent)/i);
  return m ? Number(m[1]) : null;
};

async function run(country: string, model: string, prefetched?: Fetched): Promise<{ r: ModelRun; fetched?: Fetched; monidUsd: number; url?: string }> {
  let fetched: Fetched | undefined;
  let monidUsd = 0;
  for (let attempt = 1; ; attempt++) {
    let result: LiveResult | null = null, error = "";
    for await (const e of liveAnswer({ country, question: QUESTION, model, prefetched: prefetched ?? fetched, onFetched: (f) => { fetched = f; } })) {
      if (e.type === "step" && e.step.costUsd) monidUsd += e.step.costUsd;
      if (e.type === "result") result = e.result;
      if (e.type === "error") error = e.message;
    }
    if (result) {
      return { monidUsd, fetched, r: { status: result.status, answer: result.answer, quote: result.quote, asWritten: result.asWritten, rate: rateOf(result.answer),
        checks: result.checks, seconds: result.savant.seconds, promptTokens: result.savant.promptTokens, attempts: attempt } };
    }
    // No text could be fetched: nothing for either model to read. A failed read (capacity, rate limit): try again,
    // on the same text, so a busy minute does not count against one model.
    if (!(prefetched ?? fetched) || attempt >= 3) return { monidUsd, fetched, r: { status: "error", answer: "", quote: "", asWritten: null, rate: null, checks: null, seconds: 0, promptTokens: 0, attempts: attempt, error } };
    await new Promise((res) => setTimeout(res, 65_000));
  }
}

let i = 0;
async function worker() {
  while (i < todo.length) {
    if (monid >= MONID_CAP_USD) { console.log(`Monid cap $${MONID_CAP_USD} reached: stopping`); return; }
    if (tokens >= SAVANT_CAP_TOKENS) { console.log(`Savant cap of ${SAVANT_CAP_TOKENS.toLocaleString("en-US")} input tokens reached: stopping`); return; }
    const idx = i++;
    const country = todo[idx];
    const order = countries.indexOf(country) % 2 === 0 ? [...MODELS] : [...MODELS].reverse();
    const first = await run(country, order[0]);
    monid += first.monidUsd;
    const row: Row = { country, question: QUESTION, order, url: first.fetched?.url ?? "", domain: first.fetched ? new URL(first.fetched.url).hostname.replace(/^www\./, "") : "",
      official: false, chars: first.fetched?.text.length ?? 0, monidUsd: first.monidUsd, runs: { [order[0]]: first.r }, ranAt: new Date().toISOString() };
    if (first.fetched) {
      row.runs[order[1]] = (await run(country, order[1], first.fetched)).r;
      row.official = isOfficial(row.url);
    } else row.fetchError = first.r.error || "no text fetched";
    tokens += Object.values(row.runs).reduce((b, x) => b + x.promptTokens, 0);
    done.set(country, row);
    appendFileSync(runFile, JSON.stringify(row) + "\n");
    const s = (m: string) => { const r = row.runs[m]; return r ? `${r.status}${r.rate !== null ? ` ${r.rate}%` : ""} ${Math.round(r.seconds)}s` : "-"; };
    console.log(`${country}: ${row.domain || row.fetchError} ${row.chars} chars | 1.4 ${s(MODELS[0])} | 1.5 ${s(MODELS[1])} | Monid $${monid.toFixed(3)} | Savant ${(tokens / 1e6).toFixed(1)}M tokens`);
  }
}
mkdirSync("eval/runs", { recursive: true });
await Promise.all(Array.from({ length: workers }, worker));

// ---- report ---------------------------------------------------------------------------------------------
const rows = countries.map((c) => done.get(c)).filter((r): r is Row => !!r);
const read = rows.filter((r) => !r.fetchError);
const by = (m: string) => {
  const rs = read.map((r) => r.runs[m]).filter(Boolean);
  const secs = rs.filter((r) => r.status !== "error").map((r) => r.seconds).sort((a, b) => a - b);
  return {
    model: m, read: rs.length,
    verified: rs.filter((r) => r.status === "verified").length,
    flagged: rs.filter((r) => r.status === "flagged").length,
    notFound: rs.filter((r) => r.status === "not_found").length,
    errors: rs.filter((r) => r.status === "error").length,
    medianSeconds: secs.length ? secs[Math.floor(secs.length / 2)] : null,
    promptTokens: rs.reduce((a, r) => a + r.promptTokens, 0),
  };
};
const both = read.filter((r) => MODELS.every((m) => r.runs[m]?.status === "verified"));
const summary = {
  question: QUESTION, countries: countries.length, ran: rows.length, fetched: read.length, notFetched: rows.length - read.length,
  monidUsd: Number(rows.reduce((a, r) => a + r.monidUsd, 0).toFixed(4)),
  models: MODELS.map(by),
  bothVerified: both.length,
  bothVerifiedSameRate: both.filter((r) => r.runs[MODELS[0]].rate === r.runs[MODELS[1]].rate).length,
  onlyVerifiedBy: Object.fromEntries(MODELS.map((m) => [m, read.filter((r) => r.runs[m]?.status === "verified" && MODELS.some((o) => o !== m && r.runs[o]?.status !== "verified")).length])),
};
mkdirSync("data/release", { recursive: true });
writeFileSync(outFile, JSON.stringify({ summary, rows: rows.map(({ runs, ...r }) => ({ ...r, runs: Object.fromEntries(Object.entries(runs).map(([m, x]) => [m, { ...x, quote: x.quote.slice(0, 300) }])) })) }, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 1));
