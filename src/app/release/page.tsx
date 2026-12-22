// /release: SubQ Savant 1.5 against 1.4 on everything the site does, built from the saved runs at build time.
// Same prompts, same texts, same checks in code: only the model changes. A run that has not been made shows as such.
// No dynamic API is used, so the page is prerendered.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import "./release.css";

export const metadata: Metadata = {
  title: "Savant 1.5 vs 1.4 · ilovelegal",
  description: "SubQ Savant 1.5 against 1.4 on ilovelegal.dev: the whole US tax code in one read, French tax law on a date, and every other country live.",
};

const OLD = "subq-savant-1.4", NEW = "subq-savant-1.5";
const MODELS = [OLD, NEW] as const;
const label = (m: string) => (m === OLD ? "Savant 1.4" : "Savant 1.5");

// Read while the page is prerendered at build time, never at request time: nothing here needs tracing.
function load<T>(rel: string): T | null {
  const f = path.join(/*turbopackIgnore: true*/ process.cwd(), rel);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : null;
}

type Audit = { seconds: number; usage: { promptTokens: number; cachedTokens: number; completionTokens: number }; findings: { status: string }[]; versions: number; sections: number; error?: string };
type Eval = { summary: { n: number; final_strict: string; verified: string; wrong_among_verified: number; flagged: number; errors: number } };
type LiveRun = { status: string; answer: string; rate: number | null; seconds: number; promptTokens: number; error?: string };
type LiveRow = { country: string; domain: string; official: boolean; chars: number; fetchError?: string; runs: Record<string, LiveRun> };
type ModelSum = { model: string; read: number; verified: number; flagged: number; notFound: number; errors: number; medianSeconds: number | null; promptTokens: number };
type Live = { summary: { question: string; countries: number; ran: number; fetched: number; notFetched: number; monidUsd: number; models: ModelSum[]; bothVerified: number; bothVerifiedSameRate: number; onlyVerifiedBy: Record<string, number> }; rows: LiveRow[] };

const audits: Record<string, Audit | null> = { [OLD]: load("data/demo/audit-us.json"), [NEW]: load(`data/release/audit-us.${NEW}.json`) };
const SETS = [
  ["paper_r3", "FiscalQA Pro, the paper's 209 dated questions"],
  ["heldout", "Our 100 held-out dates"],
  ["fresh", "100 dates drawn after the pipeline was frozen"],
] as const;
const evals = Object.fromEntries(SETS.map(([s]) => [s, { [OLD]: load<Eval>(`eval/results/${s}.json`), [NEW]: load<Eval>(`eval/results/${s}.${NEW}.json`) }]));
const live = load<Live>("data/release/live.json");

const n = (x: number) => x.toLocaleString("en-US");
const mins = (s: number) => (s >= 90 ? `${(s / 60).toFixed(1)} min` : `${Math.round(s)} s`);
const Pending = () => <span className="relPending">Not run yet</span>;

function AuditCell({ a }: { a: Audit | null }) {
  if (!a) return <td colSpan={4}><Pending /></td>;
  if (a.error) return <td colSpan={4} className="relErr">Failed: {a.error.slice(0, 80)}</td>;
  const v = a.findings.filter((f) => f.status === "verified").length;
  return (<>
    <td>{a.findings.length}</td>
    <td><b>{v}</b></td>
    <td>{mins(a.seconds)}</td>
    <td>{n(a.usage.promptTokens)} in · {n(a.usage.completionTokens)} out</td>
  </>);
}

function LiveCell({ r }: { r?: LiveRun }) {
  if (!r) return <td className="relMuted">–</td>;
  const tag = { verified: "✓ verified", flagged: "flagged", not_found: "not in text", error: "failed" }[r.status] ?? r.status;
  return (
    <td className={`relLive ${r.status}`}>
      <span>{tag}</span>{r.rate !== null && r.status !== "error" && <b> {r.rate}%</b>}
      {r.status !== "error" && <small> · {Math.round(r.seconds)} s</small>}
    </td>
  );
}

export default function Release() {
  const ls = live?.summary;
  return (
    <div className="rel">
      <div className="relHero">
        <div className="relInner">
          <header>
            <Link className="brand" href="/">ilovelegal<span>.dev</span></Link>
            <Link className="relBack" href="/">Back to the globe</Link>
          </header>
          <p className="relKicker">Release check · December 2026</p>
          <h1>Savant 1.5 against 1.4, on everything ilovelegal does</h1>
          <p className="relLede">
            SubQ released Savant 1.5 on 21 December 2026 (4.19M-token context). We ran it through the site&rsquo;s own
            work: the same prompts, the same law texts and the same checks in code. Only the model changes.
          </p>
        </div>
      </div>

      <main className="relMain">
        <section className="relCard" aria-labelledby="us">
          <p className="relSub">United States · one read of the whole corpus</p>
          <h2 id="us">The US tax code in one prompt</h2>
          <p>
            Savant reads every annual edition of 29 Internal Revenue Code sections, 1994 to 2024
            {audits[OLD] ? <> ({n(audits[OLD]!.versions)} versions, {n(audits[OLD]!.usage.promptTokens)} tokens)</> : null}, and lists
            the rules written to run out. Code then checks every quote word for word against that section&rsquo;s text.
          </p>
          <div className="relScroll">
            <table>
              <thead><tr><th>Model</th><th>Rules found</th><th>Quotes verified</th><th>Read time</th><th>Tokens</th></tr></thead>
              <tbody>{MODELS.map((m) => <tr key={m}><th className="relModel">{label(m)}</th><AuditCell a={audits[m]} /></tr>)}</tbody>
            </table>
          </div>
        </section>

        <section className="relCard" aria-labelledby="fr">
          <p className="relSub">France · the law on a date</p>
          <h2 id="fr">French tax questions, each read against 1,051 versions</h2>
          <p>
            Each question puts all 1,051 versions of 33 articles (2.05M tokens) in one prompt, twice: one reading answers,
            the other names the version in force. An answer is <b>verified</b> only when code finds its figure in the
            version in force that day. &ldquo;Right&rdquo; is the benchmark&rsquo;s strict check against the gold answer.
          </p>
          <div className="relScroll">
            <table>
              <thead><tr><th>Question set</th><th>Model</th><th>Right (strict)</th><th>Verified</th><th>Wrong among verified</th><th>Flagged</th></tr></thead>
              <tbody>
                {SETS.map(([s, name]) => MODELS.map((m, i) => {
                  const e = evals[s][m];
                  return (
                    <tr key={s + m} className={i === 0 ? "relFirst" : ""}>
                      {i === 0 && <th rowSpan={2}>{name}</th>}
                      <td className="relModel">{label(m)}</td>
                      {e ? <>
                        <td><b>{e.summary.final_strict}</b></td><td>{e.summary.verified}</td>
                        <td>{e.summary.wrong_among_verified}</td><td>{e.summary.flagged}</td>
                      </> : <td colSpan={4}><Pending /></td>}
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
          <p className="relNote">
            The 1.4 runs went through the Vercel AI Gateway at temperature 0. SubQ&rsquo;s own API, used for 1.5, accepts
            only temperature 1. The questions and gold answers come from FiscalQA Pro and are not published here.
          </p>
        </section>

        <section className="relCard" aria-labelledby="live">
          <p className="relSub">Every other country · live</p>
          <h2 id="live">{ls ? `${ls.fetched} countries, one question each` : "Every other country on the globe"}</h2>
          <p>
            For each country the agent finds the official text through Monid and fetches it once. Then each model reads that
            same text and answers &ldquo;{ls?.question ?? "What is the standard VAT or sales tax rate?"}&rdquo;. An answer is
            verified when its quote is in the text word for word, its figure is in the quote, and the source is an official one.
          </p>
          {!ls ? <p><Pending /></p> : <>
            <div className="relStats">
              {ls.models.map((m) => (
                <div key={m.model} className="relStat">
                  <b>{label(m.model)}</b>
                  <span>{m.verified} verified of {m.read}</span>
                  <span>{m.flagged} flagged · {m.notFound} not in text · {m.errors} failed</span>
                  <span>median read {m.medianSeconds !== null ? `${Math.round(m.medianSeconds)} s` : "–"}</span>
                </div>
              ))}
              <div className="relStat">
                <b>Both models</b>
                <span>{ls.bothVerified} verified by both</span>
                <span>{ls.bothVerifiedSameRate} of those give the same rate</span>
                <span>{ls.notFetched} countries with no text fetched · Monid ${ls.monidUsd.toFixed(2)}</span>
              </div>
            </div>
            <details className="relDetails">
              <summary>Every country</summary>
              <div className="relScroll">
                <table className="relCountries">
                  <thead><tr><th>Country</th><th>Source</th><th>Savant 1.4</th><th>Savant 1.5</th></tr></thead>
                  <tbody>
                    {live!.rows.map((r) => (
                      <tr key={r.country}>
                        <th>{r.country}</th>
                        <td className="relMuted">{r.fetchError ? "no text fetched" : `${r.domain}${r.official ? "" : " (not official)"} · ${n(r.chars)} chars`}</td>
                        <LiveCell r={r.runs[OLD]} /><LiveCell r={r.runs[NEW]} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>}
        </section>

        <p className="relFoot">
          AI-generated answers (SubQ Savant), checked in code against the source text. Not legal or tax advice. Code and
          scripts: <a href="https://github.com/N-45div/ilovelegal">github.com/N-45div/ilovelegal</a> (scripts/eval.ts, scripts/audit.ts, scripts/compare-live.ts).
        </p>
      </main>
    </div>
  );
}
