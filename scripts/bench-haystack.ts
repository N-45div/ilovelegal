// One prompt, every country: Savant 1.4 against 1.5 on finding one country's rate among all of them.
//   npx tsx scripts/bench-haystack.ts [workers=2] [--limit=N] [--report]
// Run scripts/compare-live.ts first: it fetches each country's official page (eval/runs/pages/, local). This puts
// those pages, whole, into one prompt (pages up to HAYSTACK_MAX_PAGE_TOKENS, 150k, within HAYSTACK_MAX_TOKENS,
// 2M), each marked with its country, and asks each model the site's question for one country at a time. Every
// other country's rate is a distractor.
// The corpus is the same prefix for every question, so after the first read each route serves it from cache.
// Scoring is code, as in compare-live.ts, plus one failure only a long prompt has: a quote found word for word
// in ANOTHER country's document (wrong country). The position of the asked country's document in the prompt
// is kept, so results can be read by depth.
// Keys: by default 1.4 on the Vercel AI Gateway (AI_GATEWAY_API_KEY), 1.5 on OpenRouter (OPENROUTER_API_KEY).
// Caps: HAYSTACK_USD_CAP dollars a route (default 1.2), from the tokens each read reports; HTTP 402 stops all.
// Resumable: eval/runs/haystack.jsonl (local). Report -> data/release/haystack.json
import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { chat, type Route } from "../src/lib/asof/savant";
import { figures, norm } from "../src/lib/live/agent";
import { pageFile, rateOf, REF, usdOf } from "./bench-common";

const MODELS = ["subq-savant-1.4", "subq-savant-1.5"] as const;
const ROUTES = (process.env.COMPARE_ROUTES ?? "gateway,openrouter").split(",") as Route[];
const routeOf = (m: string) => ROUTES[MODELS.indexOf(m as (typeof MODELS)[number])];
const MAX_TOKENS = Number(process.env.HAYSTACK_MAX_TOKENS ?? 2_000_000);
// The few pages over this many tokens (whole codes, 150k to 600k each) are left out: they would make the corpus
// several times longer, and every question pay for it, for a handful of countries.
const MAX_PAGE_TOKENS = Number(process.env.HAYSTACK_MAX_PAGE_TOKENS ?? 150_000);
const USD_CAP = Number(process.env.HAYSTACK_USD_CAP ?? 1.2);
const QUESTION = (c: string) => `What is the standard VAT or sales tax rate in ${c}?`;
const order = (salt: string) => (a: string, b: string) => {
  const h = (n: string) => createHash("sha256").update(`${salt}:${n}`).digest("hex");
  return h(a).localeCompare(h(b));
};

// ---- the corpus: every page compare-live.ts fetched, in a fixed shuffled order, until the token budget ---------
type LiveRow = { country: string; url: string; domain: string; chars: number; fetchError?: string; refCount: number;
  ref: { accept: number[] | null; none: boolean }; runs: Record<string, { promptTokens: number; verdict?: string; status: string; rate: number | null; checks: { quoteInText: boolean; numberInQuote: boolean } | null }> };
const liveRows = readFileSync("eval/runs/live-compare.jsonl", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as LiveRow)
  .filter((r) => !r.fetchError && existsSync(pageFile(r.country)));
// A page's tokens: what its live read reported, less that prompt's own instructions and question (about 250).
const tokensOf = (r: LiveRow) => Math.max(...Object.values(r.runs).map((x) => x.promptTokens), 0) - 250 || Math.ceil(r.chars / 3);
type Doc = { country: string; url: string; domain: string; chars: number; tokens: number; text: string; at: number };
const docs: Doc[] = [];
let budget = MAX_TOKENS, skipped = 0;
for (const r of [...liveRows].sort((a, b) => order("haystack-doc")(a.country, b.country))) {
  const t = tokensOf(r);
  if (t > MAX_PAGE_TOKENS || t > budget) { skipped++; continue; }
  budget -= t;
  docs.push({ country: r.country, url: r.url, domain: r.domain, chars: r.chars, tokens: t, text: readFileSync(pageFile(r.country), "utf8"), at: 0 });
}
const parts: string[] = [];
let offset = 0;
for (const d of docs) {
  const head = `<document country="${d.country}" source="${d.url}">\n`;
  d.at = offset + head.length;
  parts.push(head + d.text + "\n</document>");
  offset += head.length + d.text.length + "\n</document>".length + 2;
}
const corpus = parts.join("\n\n");
const fingerprint = createHash("sha256").update(docs.map((d) => `${d.country}:${d.chars}`).join("|")).digest("hex").slice(0, 12);
const normed = new Map(docs.map((d) => [d.country, norm(d.text)]));
const live = new Map(liveRows.map((r) => [r.country, r]));

const SYSTEM = [
  "You answer a question about the law of one country using only the documents below: official texts fetched from each",
  "country's own sources, one document per country, each marked with its country. Use only the document for the country",
  "asked about. Reply in English. Use exactly this format and nothing else:",
  "ANSWER: <one or two sentences, giving the figure or rule>",
  "QUOTE: <one verbatim excerpt of that country's document, at most 300 characters, copied character for character, that states it>",
  "AS WRITTEN: <the figure exactly as the quote writes it, in digits or words>",
  "If that country's document does not answer the question, reply exactly: ANSWER: NOT_FOUND",
].join("\n");

// ---- scoring --------------------------------------------------------------------------------------------------
type Verdict = "right" | "right_not_from_page" | "wrong_country" | "other_figure" | "made_up" | "not_found" | "no_figure" | "error";
type Kind = "answerable" | "absent" | "no_vat";
type Run = { verdict: Verdict; answer: string; quote: string; asWritten: string; rate: number | null; quotedFrom: string | null;
  seconds: number; promptTokens: number; cachedTokens: number; completionTokens: number; usd: number; reportedUsd: number | null; route: Route; error?: string };
type Row = { country: string; fingerprint: string; position: number; kind: Kind; ref: LiveRow["ref"]; runs: Record<string, Run>; ranAt: string };

const eq = (a: number, b: number) => Math.abs(a - b) < 0.001;
function score(country: string, text: string): Pick<Run, "verdict" | "answer" | "quote" | "asWritten" | "rate" | "quotedFrom"> {
  const answer = text.match(/ANSWER:\s*([\s\S]*?)(?:\n\s*QUOTE:|$)/)?.[1]?.trim() ?? "";
  const quote = (text.match(/QUOTE:\s*([\s\S]*?)(?:\n\s*AS WRITTEN:|$)/)?.[1] ?? "").trim().replace(/^["“«]\s*|\s*["”»]$/g, "");
  const asWritten = (text.match(/AS WRITTEN:\s*(.+)/)?.[1] ?? "").trim().replace(/^["“«]\s*|\s*["”»]$/g, "");
  const base = { answer, quote, asWritten, rate: null as number | null, quotedFrom: null as string | null };
  if (/NOT_FOUND/.test(answer)) return { ...base, verdict: "not_found" };
  const rate = rateOf(answer);
  const q = norm(quote);
  const quotedFrom = quote.length < 12 ? null : normed.get(country)!.includes(q) ? country : docs.find((d) => d.country !== country && normed.get(d.country)!.includes(q))?.country ?? null;
  const out = { ...base, rate, quotedFrom };
  if (rate === null) return { ...out, verdict: "no_figure" };
  const nums = figures(answer);
  const inWords = !!asWritten && figures(asWritten).length === 0 && q.includes(norm(asWritten));
  const backed = nums.length === 0 || nums.some((n) => figures(quote).includes(n)) || inWords;
  const ref = live.get(country)!.ref;
  const right = !!ref.accept?.some((a) => eq(a, rate));
  if (quotedFrom === country && backed) return { ...out, verdict: right ? "right" : "other_figure" };
  if (quotedFrom && quotedFrom !== country) return { ...out, verdict: "wrong_country" };
  return { ...out, verdict: right ? "right_not_from_page" : "made_up" };
}
// The page's kind, from the live run: the reference rate is in it (found by code, or quoted right by a model), or not.
const kindOf = (r: LiveRow): Kind => r.ref.none ? "no_vat"
  : r.refCount > 0 || Object.values(r.runs).some((x) => x.verdict === "right" || (x.status !== "not_found" && x.checks?.quoteInText && x.checks.numberInQuote && x.rate !== null && !!r.ref.accept?.some((a) => eq(a, x.rate!)))) ? "answerable" : "absent";
const point = (k: Kind, v: Verdict) => (k === "answerable" ? v === "right" : v === "not_found" || v === "no_figure");

// ---- running --------------------------------------------------------------------------------------------------
const runFile = "eval/runs/haystack.jsonl";
const outFile = "data/release/haystack.json";
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const limit = Number(arg("limit") ?? Infinity);
const workers = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 2);
const done = new Map<string, Row>();
if (existsSync(runFile)) for (const l of readFileSync(runFile, "utf8").split("\n").filter(Boolean)) { const r: Row = JSON.parse(l); if (r.fingerprint === fingerprint) done.set(r.country, r); }
const questions = docs.map((d) => d.country).sort(order("haystack-question"));
const todo = process.argv.includes("--report") ? [] : questions.filter((c) => !done.has(c)).slice(0, limit);
const spent: Record<string, number> = Object.fromEntries(ROUTES.map((r) => [r, 0]));
const last: Record<string, number> = Object.fromEntries(ROUTES.map((r) => [r, MAX_TOKENS * 0.05e-6]));
for (const r of done.values()) for (const x of Object.values(r.runs)) spent[x.route] = (spent[x.route] ?? 0) + x.usd;
let stop = "";
console.log(`corpus ${fingerprint}: ${docs.length} documents, ${corpus.length.toLocaleString("en-US")} characters, about ${(MAX_TOKENS - budget).toLocaleString("en-US")} tokens (${skipped} pages left out) | ${done.size} questions done, ${todo.length} to run | ${ROUTES.map((r) => `${r} $${spent[r].toFixed(3)}`).join(" | ")} | cap $${USD_CAP} a route`);

async function ask(country: string, model: string): Promise<Run> {
  const route = routeOf(model);
  const r = await chat(SYSTEM, `${corpus}\n\nQUESTION (${country}): ${QUESTION(country)}`, { model, route, temperature: null, maxTokens: 32000, retries: 2,
    // SubQ serves a long prefix from cache when requests share a key; without one, parallel reads mostly missed it.
    cacheKey: `haystack:${fingerprint}`, cacheKeyAnyRoute: true });
  const u = r.usage;
  const tokens = { promptTokens: u.prompt_tokens ?? 0, cachedTokens: u.prompt_tokens_details?.cached_tokens ?? 0, completionTokens: u.completion_tokens ?? 0 };
  const usd = usdOf(tokens.promptTokens, tokens.cachedTokens, tokens.completionTokens);
  if (r.error || !r.text) {
    if (/HTTP 402/.test(r.error ?? "")) stop ||= `no credit left on ${route} (HTTP 402)`;
    return { verdict: "error", answer: "", quote: "", asWritten: "", rate: null, quotedFrom: null, seconds: r.seconds, ...tokens, usd, reportedUsd: u.cost ?? null, route, error: (r.error ?? "empty answer").slice(0, 200) };
  }
  return { ...score(country, r.text), seconds: r.seconds, ...tokens, usd, reportedUsd: u.cost ?? null, route };
}

let next = 0;
/** Ask the next question of both models; false when none is left or a cap or a 402 stopped the run. */
async function askNext(): Promise<boolean> {
  if (next >= todo.length || stop) return false;
  const full = ROUTES.find((r) => spent[r] + workers * last[r] * 1.5 > USD_CAP);
  if (full) { stop = `${full} cap $${USD_CAP} reached ($${spent[full].toFixed(3)} spent)`; return false; }
  const country = todo[next++];
  const lr = live.get(country)!;
  const runs = Object.fromEntries(await Promise.all(MODELS.map(async (m) => [m, await ask(country, m)] as const)));
  for (const x of Object.values(runs)) { spent[x.route] += x.usd; if (x.verdict !== "error") last[x.route] = x.usd; }
  if (Object.values(runs).some((x) => /HTTP 402/.test(x.error ?? ""))) { console.log(`${country}: not kept (${stop})`); return false; }
  const doc = docs.find((d) => d.country === country)!;
  const row: Row = { country, fingerprint, position: Number((doc.at / corpus.length).toFixed(4)), kind: kindOf(lr), ref: lr.ref, runs, ranAt: new Date().toISOString() };
  done.set(country, row);
  appendFileSync(runFile, JSON.stringify(row) + "\n");
  const s = (m: string) => { const x = runs[m]; return `${x.verdict}${x.rate !== null ? ` ${x.rate}%` : ""}${x.verdict === "wrong_country" ? ` (${x.quotedFrom})` : ""} ${Math.round(x.seconds)}s ${Math.round((x.cachedTokens / Math.max(1, x.promptTokens)) * 100)}% cached $${x.usd.toFixed(4)}`; };
  console.log(`${country} [${row.kind}, at ${Math.round(row.position * 100)}%]: 1.4 ${s(MODELS[0])} | 1.5 ${s(MODELS[1])} | ${ROUTES.map((r) => `${r} $${spent[r].toFixed(3)}`).join(" ")}`);
  return true;
}
if (todo.length) {
  mkdirSync("eval/runs", { recursive: true });
  // One question first, alone, so the corpus is in each route's cache before the others start.
  if (await askNext()) await Promise.all(Array.from({ length: workers }, async () => { while (await askNext()); }));
  if (stop) console.log(`Stopped: ${stop}`);
}

// ---- report ---------------------------------------------------------------------------------------------------
const rows = questions.map((c) => done.get(c)).filter((r): r is Row => !!r);
const scored = rows.filter((r) => MODELS.every((m) => r.runs[m] && r.runs[m].verdict !== "error"));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const DEPTHS = [0, 0.2, 0.4, 0.6, 0.8].map((lo) => [`${lo * 100}–${lo * 100 + 20}%`, lo, lo + 0.2 + (lo === 0.8 ? 0.01 : 0)] as const);
const answerable = scored.filter((r) => r.kind === "answerable");
const by = (m: string) => {
  const all = rows.map((r) => r.runs[m]).filter(Boolean);
  const vs = scored.map((r) => ({ k: r.kind, v: r.runs[m].verdict }));
  const count = (v: Verdict) => vs.filter((x) => x.v === v).length;
  const usd = all.reduce((a, r) => a + r.usd, 0);
  const points = vs.filter((x) => point(x.k, x.v)).length;
  const rightIn = (rs: Row[]) => ({ n: rs.length, right: rs.filter((r) => r.runs[m].verdict === "right").length });
  return {
    model: m, route: [...new Set(all.map((r) => r.route))].join("+") || routeOf(m), pages: vs.length, points,
    answerable: rightIn(answerable),
    absent: { n: vs.filter((x) => x.k === "absent").length, saidNotFound: vs.filter((x) => x.k === "absent" && point(x.k, x.v)).length },
    noVat: { n: vs.filter((x) => x.k === "no_vat").length, noRateGiven: vs.filter((x) => x.k === "no_vat" && point(x.k, x.v)).length },
    verdicts: Object.fromEntries((["right", "right_not_from_page", "wrong_country", "other_figure", "made_up", "not_found", "no_figure"] as Verdict[]).map((v) => [v, count(v)])),
    notFromPage: count("right_not_from_page") + count("made_up") + count("wrong_country"),
    errors: all.filter((r) => r.verdict === "error").length,
    byDepth: DEPTHS.map(([label, lo, hi]) => ({ label, ...rightIn(answerable.filter((r) => r.position >= lo && r.position < hi)) })),
    medianSeconds: median(all.filter((r) => r.verdict !== "error").map((r) => r.seconds)),
    promptTokens: all.reduce((a, r) => a + r.promptTokens, 0),
    cachedTokens: all.reduce((a, r) => a + r.cachedTokens, 0),
    completionTokens: all.reduce((a, r) => a + r.completionTokens, 0),
    usd: Number(usd.toFixed(4)),
    usdPerQuestion: all.length ? Number((usd / all.length).toFixed(4)) : null,
  };
};
const right = (r: Row, m: string) => r.runs[m].verdict === "right";
const summary = {
  corpus: { fingerprint, documents: docs.length, characters: corpus.length, tokens: median(rows.flatMap((r) => Object.values(r.runs).map((x) => x.promptTokens)).filter(Boolean)) ?? MAX_TOKENS - budget, leftOut: skipped, maxTokens: MAX_TOKENS },
  question: QUESTION("<country>"), reference: { source: REF.source, url: REF.url, retrieved: REF.retrieved },
  asked: rows.length, scored: scored.length,
  pages: { answerable: answerable.length, absent: scored.filter((r) => r.kind === "absent").length, noVat: scored.filter((r) => r.kind === "no_vat").length },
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
  documents: docs.map(({ text: _t, ...d }) => ({ ...d, at: Number((d.at / corpus.length).toFixed(4)) })),
  rows: rows.map((r) => ({ ...r, runs: Object.fromEntries(Object.entries(r.runs).map(([m, x]) => [m, { ...x, answer: x.answer.slice(0, 300), quote: x.quote.slice(0, 300) }])) })),
}, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 1));
