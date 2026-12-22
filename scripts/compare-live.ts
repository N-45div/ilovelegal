// Savant 1.4 against 1.5 on the site's live agent, scored against a reference.
//   npx tsx scripts/compare-live.ts [workers=3] [--limit=N] [--only=Germany,Japan] [--report]
// Needs MONID_API_KEY and a key for each model's route: by default 1.4 on the Vercel AI Gateway (AI_GATEWAY_API_KEY)
// and 1.5 on OpenRouter (OPENROUTER_API_KEY); COMPARE_ROUTES=subq,subq sends both to SubQ (SUBQ_API_KEY).
//
// The question is the site's first suggested live question, asked of every country PwC's VAT table gives a
// standard rate for, or says has none (data/release/vat-reference.json). Each country's official text is found and
// fetched once (Monid); both models read that same text with the site's own prompt, no temperature sent, the
// first reader alternating. Scoring is code, with no model judging a model:
//   the page: the reference rate is looked for in the fetched text (digits in any script, "%", "per cent",
//     "pour cent", "%20"...), so each page is answerable (the rate is in it, and we know where), absent (it is not),
//     or no VAT (PwC lists none);
//   the answer: right (the reference rate, with a quote found verbatim in the text), right but not from the page
//     (the quote is not in the text), another figure (quoted from the text), made up (neither), not found, or error.
//   A point: answerable and right; absent or no VAT and the model gives no rate.
// Countries run in a fixed shuffled order, so a run stopped by a cap is still a fair sample of the whole set.
// Caps: Monid dollars, and each route's dollars from the tokens each read reports; HTTP 402 (no credit) stops all.
// Resumable: eval/runs/live-compare.jsonl, and each fetched page in eval/runs/pages/ for scripts/bench-haystack.ts
// (local, not committed: the texts are the governments', not ours to publish). Report -> data/release/live.json
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from "node:fs";
import { isOfficial, liveAnswer, type Fetched, type LiveResult } from "../src/lib/live/agent";
import type { Route } from "../src/lib/asof/savant";
import { MAX_READ_USD, pageFile, rateOf, REF, refSpots, shuffle, usdOf } from "./bench-common";

const MODELS = ["subq-savant-1.4", "subq-savant-1.5"] as const;
const ROUTES = (process.env.COMPARE_ROUTES ?? "gateway,openrouter").split(",") as Route[];
const routeOf = (m: string) => ROUTES[MODELS.indexOf(m as (typeof MODELS)[number])];
const QUESTION = "What is the standard VAT or sales tax rate?";
// France and the US have dated corpora (measured by scripts/eval.ts and scripts/audit.ts instead).
const SKIP = new Set(["France", "United States of America"]);
const MONID_CAP_USD = Number(process.env.COMPARE_MONID_CAP_USD ?? 2);
const USD_CAP = Number(process.env.COMPARE_USD_CAP ?? 2.5); // per route; a country starts only if each route has room
// for one read of the longest page (MAX_READ_USD) per worker

type ModelRun = {
  status: LiveResult["status"] | "error"; answer: string; quote: string; asWritten: string | null; rate: number | null;
  checks: LiveResult["checks"] | null; seconds: number; promptTokens: number; cachedTokens: number; completionTokens: number;
  usd: number; reportedUsd: number | null; route: Route; attempts: number; error?: string;
};
type Row = {
  country: string; question: string; order: string[]; url: string; domain: string; official: boolean; chars: number;
  ref: { accept: number[] | null; none: boolean }; refAt: number | null; refCount: number;
  monidUsd: number; fetchError?: string; runs: Record<string, ModelRun>; ranAt: string;
};

const runFile = "eval/runs/live-compare.jsonl";

const outFile = "data/release/live.json";
const countries = (JSON.parse(readFileSync("public/world/countries-110m.json", "utf8")) as { name: string }[])
  .map((c) => c.name)
  .filter((n) => !SKIP.has(n) && (REF.countries[n]?.none || REF.countries[n]?.accept?.length))
  .sort((a, b) => shuffle(a).localeCompare(shuffle(b)));
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = arg("only")?.split(",");
const limit = Number(arg("limit") ?? Infinity);
const workers = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 3);

const done = new Map<string, Row>();
if (existsSync(runFile)) for (const l of readFileSync(runFile, "utf8").split("\n").filter(Boolean)) { const r: Row = JSON.parse(l); done.set(r.country, r); }
const todo = process.argv.includes("--report") ? [] : countries.filter((c) => (!only || only.includes(c)) && !done.has(c)).slice(0, limit);
let monid = [...done.values()].reduce((a, r) => a + r.monidUsd, 0);
const spent: Record<string, number> = Object.fromEntries(ROUTES.map((r) => [r, 0]));
for (const r of done.values()) for (const x of Object.values(r.runs)) spent[x.route] = (spent[x.route] ?? 0) + x.usd;
let stop = "";
console.log(`${countries.length} countries with a reference rate, ${done.size} done, ${todo.length} to run | Monid $${monid.toFixed(3)} | ${ROUTES.map((r) => `${r} $${spent[r].toFixed(3)}`).join(" | ")} | cap $${USD_CAP} a route`);

// ---- running -----------------------------------------------------------------------------------------------

async function run(country: string, model: string, prefetched?: Fetched): Promise<{ r: ModelRun; fetched?: Fetched; monidUsd: number }> {
  let fetched: Fetched | undefined;
  let monidUsd = 0;
  const route = routeOf(model);
  for (let attempt = 1; ; attempt++) {
    let result: LiveResult | null = null, error = "";
    for await (const e of liveAnswer({ country, question: QUESTION, model, route, temperature: null, prefetched: prefetched ?? fetched, onFetched: (f) => { fetched = f; } })) {
      if (e.type === "step" && e.step.costUsd) monidUsd += e.step.costUsd;
      if (e.type === "result") result = e.result;
      if (e.type === "error") error = e.detail ?? e.message;
    }
    if (result) {
      const s = result.savant;
      const usd = usdOf(s.promptTokens, s.cachedTokens ?? 0, s.completionTokens ?? 0);
      return { monidUsd, fetched, r: { status: result.status, answer: result.answer, quote: result.quote, asWritten: result.asWritten, rate: rateOf(result.answer),
        checks: result.checks, seconds: s.seconds, promptTokens: s.promptTokens, cachedTokens: s.cachedTokens ?? 0, completionTokens: s.completionTokens ?? 0,
        usd, reportedUsd: s.costUsd ?? null, route, attempts: attempt } };
    }
    const failed: ModelRun = { status: "error", answer: "", quote: "", asWritten: null, rate: null, checks: null, seconds: 0, promptTokens: 0, cachedTokens: 0,
      completionTokens: 0, usd: 0, reportedUsd: null, route, attempts: attempt, error };
    if (/HTTP 402/.test(error)) { stop ||= `no credit left on ${route} (HTTP 402)`; return { monidUsd, fetched, r: failed }; }
    // No text fetched: nothing for either model to read. A refusal (4xx other than 429) will not change on a retry.
    // Otherwise (capacity, rate limit, timeout) try again on the same text, so a busy minute does not count against one model.
    if (!(prefetched ?? fetched) || attempt >= 3 || /HTTP 4(?!29)\d\d/.test(error)) return { monidUsd, fetched, r: failed };
    await new Promise((res) => setTimeout(res, 65_000));
  }
}

let next = 0;
async function worker() {
  while (next < todo.length && !stop) {
    if (monid >= MONID_CAP_USD) { stop = `Monid cap $${MONID_CAP_USD} reached`; break; }
    const full = ROUTES.find((r) => spent[r] + workers * MAX_READ_USD > USD_CAP);
    if (full) { stop = `${full} cap $${USD_CAP} reached ($${spent[full].toFixed(3)} spent)`; break; }
    const country = todo[next++];
    const order = countries.indexOf(country) % 2 === 0 ? [...MODELS] : [...MODELS].reverse();
    const ref = REF.countries[country];
    const first = await run(country, order[0]);
    monid += first.monidUsd;
    const text = first.fetched?.text ?? "";
    if (text) writeFileSync(pageFile(country), text);
    const spots = ref.accept?.length ? refSpots(text, ref.accept) : [];
    const row: Row = { country, question: QUESTION, order, url: first.fetched?.url ?? "", domain: first.fetched ? new URL(first.fetched.url).hostname.replace(/^www\./, "") : "",
      official: false, chars: text.length, ref: { accept: ref.accept ?? null, none: !!ref.none }, refAt: spots.length ? Number((spots[0] / text.length).toFixed(4)) : null,
      refCount: spots.length, monidUsd: first.monidUsd, runs: { [order[0]]: first.r }, ranAt: new Date().toISOString() };
    if (first.fetched && !stop) {
      row.runs[order[1]] = (await run(country, order[1], first.fetched)).r;
      row.official = isOfficial(row.url);
    } else if (!first.fetched) row.fetchError = first.r.error || "no text fetched";
    for (const x of Object.values(row.runs)) spent[x.route] += x.usd;
    // A row cut short by a 402 is not kept: the country runs again once there is credit.
    if (Object.values(row.runs).some((x) => /HTTP 402/.test(x.error ?? "")) || (first.fetched && Object.keys(row.runs).length < 2)) {
      console.log(`${country}: not kept (${stop})`);
      continue;
    }
    done.set(country, row);
    appendFileSync(runFile, JSON.stringify(row) + "\n");
    const s = (m: string) => { const r = row.runs[m]; return r ? `${verdict(row, r)}${r.rate !== null ? ` ${r.rate}%` : ""} ${Math.round(r.seconds)}s $${r.usd.toFixed(4)}` : "-"; };
    console.log(`${country} [ref ${ref.none ? "none" : ref.accept!.join("/")}${row.refCount ? ` · in text ×${row.refCount} at ${Math.round(row.refAt! * 100)}%` : ""}]: ${row.domain || row.fetchError} ${row.chars} chars | 1.4 ${s(MODELS[0])} | 1.5 ${s(MODELS[1])} | Monid $${monid.toFixed(3)} | ${ROUTES.map((r) => `${r} $${spent[r].toFixed(3)}`).join(" ")}`);
  }
}

// ---- scoring -----------------------------------------------------------------------------------------------
type Verdict = "right" | "right_not_from_page" | "other_figure" | "made_up" | "not_found" | "no_figure" | "error";
type Kind = "answerable" | "absent" | "no_vat";
const eq = (a: number, b: number) => Math.abs(a - b) < 0.001;
function verdict(row: Row, r: ModelRun): Verdict {
  if (r.status === "error") return "error";
  if (r.status === "not_found") return "not_found";
  if (r.rate === null) return "no_figure";
  const fromPage = !!r.checks?.quoteInText && !!r.checks?.numberInQuote;
  const right = !!row.ref.accept?.some((a) => eq(a, r.rate!));
  return right ? (fromPage ? "right" : "right_not_from_page") : fromPage ? "other_figure" : "made_up";
}
// A right answer quoted from the page shows the rate is in it, even where the page writes it in words.
const kindOf = (row: Row): Kind => row.ref.none ? "no_vat"
  : row.refCount > 0 || MODELS.some((m) => row.runs[m] && verdict(row, row.runs[m]) === "right") ? "answerable" : "absent";
const point = (k: Kind, v: Verdict) => (k === "answerable" ? v === "right" : v === "not_found" || v === "no_figure");

if (todo.length) {
  mkdirSync("eval/runs/pages", { recursive: true });
  await Promise.all(Array.from({ length: Math.min(workers, todo.length) }, worker));
  if (stop) console.log(`Stopped: ${stop}`);
}

const rows = countries.map((c) => done.get(c)).filter((r): r is Row => !!r);
// Scored: pages both models read to an answer or a "not found" (a read that failed on one side is left out of both).
const scored = rows.filter((r) => !r.fetchError && MODELS.every((m) => r.runs[m] && r.runs[m].status !== "error"));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const LENGTHS = [["under 100k characters", 0, 1e5], ["100k to 1M characters", 1e5, 1e6], ["over 1M characters", 1e6, Infinity]] as const;
const DEPTHS = [["first third", 0, 1 / 3], ["middle third", 1 / 3, 2 / 3], ["last third", 2 / 3, 1.01]] as const;
const answerable = scored.filter((r) => kindOf(r) === "answerable");
const by = (m: string) => {
  const all = rows.filter((r) => !r.fetchError).map((r) => r.runs[m]).filter(Boolean);
  const vs = scored.map((r) => ({ k: kindOf(r), v: verdict(r, r.runs[m]) }));
  const count = (v: Verdict) => vs.filter((x) => x.v === v).length;
  const usd = all.reduce((a, r) => a + r.usd, 0);
  const points = vs.filter((x) => point(x.k, x.v)).length;
  const rightIn = (rs: Row[]) => ({ n: rs.length, right: rs.filter((r) => verdict(r, r.runs[m]) === "right").length });
  return {
    model: m, route: [...new Set(all.map((r) => r.route))].join("+") || routeOf(m), pages: vs.length, points,
    answerable: rightIn(answerable),
    absent: { n: vs.filter((x) => x.k === "absent").length, saidNotFound: vs.filter((x) => x.k === "absent" && point(x.k, x.v)).length },
    noVat: { n: vs.filter((x) => x.k === "no_vat").length, noRateGiven: vs.filter((x) => x.k === "no_vat" && point(x.k, x.v)).length },
    verdicts: Object.fromEntries((["right", "right_not_from_page", "other_figure", "made_up", "not_found", "no_figure"] as Verdict[]).map((v) => [v, count(v)])),
    notFromPage: count("right_not_from_page") + count("made_up"),
    errors: all.filter((r) => r.status === "error").length,
    byLength: LENGTHS.map(([label, lo, hi]) => ({ label, ...rightIn(answerable.filter((r) => r.chars >= lo && r.chars < hi)) })),
    byDepth: DEPTHS.map(([label, lo, hi]) => ({ label, ...rightIn(answerable.filter((r) => r.refAt !== null && r.refAt >= lo && r.refAt < hi)) })),
    medianSeconds: median(all.filter((r) => r.status !== "error").map((r) => r.seconds)),
    promptTokens: all.reduce((a, r) => a + r.promptTokens, 0),
    completionTokens: all.reduce((a, r) => a + r.completionTokens, 0),
    usd: Number(usd.toFixed(4)),
    usdPerPoint: points ? Number((usd / points).toFixed(4)) : null,
  };
};
const right = (r: Row, m: string) => verdict(r, r.runs[m]) === "right";
const summary = {
  question: QUESTION, reference: { source: REF.source, url: REF.url, retrieved: REF.retrieved },
  countries: countries.length, ran: rows.length, fetched: rows.filter((r) => !r.fetchError).length, scored: scored.length,
  pages: { answerable: answerable.length, absent: scored.filter((r) => kindOf(r) === "absent").length, noVat: scored.filter((r) => kindOf(r) === "no_vat").length },
  monidUsd: Number(rows.reduce((a, r) => a + r.monidUsd, 0).toFixed(4)),
  models: MODELS.map(by),
  answerableRight: {
    both: answerable.filter((r) => MODELS.every((m) => right(r, m))).length,
    only: Object.fromEntries(MODELS.map((m) => [m, answerable.filter((r) => right(r, m) && MODELS.some((o) => o !== m && !right(r, o))).length])),
    neither: answerable.filter((r) => MODELS.every((m) => !right(r, m))).length,
  },
  stopped: stop || null,
};
mkdirSync("data/release", { recursive: true });
writeFileSync(outFile, JSON.stringify({
  summary,
  rows: rows.map((r) => ({
    ...r, kind: r.fetchError ? null : kindOf(r),
    runs: Object.fromEntries(Object.entries(r.runs).map(([m, x]) => [m, { ...x, verdict: verdict(r, x), quote: x.quote.slice(0, 300), error: x.error?.slice(0, 200) }])),
  })),
}, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 1));
