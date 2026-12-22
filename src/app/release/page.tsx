// /release: SubQ Savant 1.5 against 1.4 on the site's own work, scored in code, built from the saved runs at build
// time. Same prompts, same texts, same checks: only the model changes. A run that has not been made shows as such.
// No dynamic API is used, so the page is prerendered.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import "./release.css";

const TITLE = "Savant 1.5 vs 1.4 · ilovelegal";
const DESCRIPTION = "SubQ Savant 1.5 against 1.4, scored in code: the whole US tax code in one read, every country's VAT law in one prompt, and each country's own page.";
export const metadata: Metadata = {
  metadataBase: new URL("https://ilovelegal.dev"),
  title: TITLE,
  description: DESCRIPTION,
  // The image comes from ./opengraph-image.tsx; X reads it from og:image.
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/release", siteName: "ilovelegal", type: "article" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const OLD = "subq-savant-1.4", NEW = "subq-savant-1.5";
const MODELS = [OLD, NEW] as const;
const label = (m: string) => (m === OLD ? "Savant 1.4" : "Savant 1.5");
const ROUTE: Record<string, string> = { gateway: "Vercel AI Gateway", openrouter: "OpenRouter", subq: "SubQ's API" };

// Read while the page is prerendered at build time, never at request time: nothing here needs tracing.
function load<T>(rel: string): T | null {
  const f = path.join(/*turbopackIgnore: true*/ process.cwd(), rel);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : null;
}

type Audit = { route?: string; reasoningEffort?: string | null; seconds: number; usage: { promptTokens: number; cachedTokens: number; completionTokens: number }; findings: { status: string }[]; versions: number; error?: string };
type Verdict = "right" | "right_not_from_page" | "wrong_country" | "other_figure" | "made_up" | "not_found" | "no_figure" | "error";
type Kind = "answerable" | "absent" | "no_vat";
type Bucket = { label: string; n: number; right: number };
type ModelSum = {
  model: string; route: string; pages: number; points: number; answerable: { n: number; right: number };
  absent: { n: number; saidNotFound: number }; noVat: { n: number; noRateGiven: number }; verdicts: Partial<Record<Verdict, number>>;
  notFromPage: number; errors: number; byDepth: Bucket[]; byLength?: Bucket[]; medianSeconds: number | null; usd: number;
};
type Run = { verdict: Verdict; rate: number | null; seconds: number; quotedFrom?: string | null; route?: string };
type Summary = { scored: number; pages: Record<"answerable" | "absent" | "noVat", number>; models: ModelSum[]; answerableRight: { both: number; only: Record<string, number>; neither: number }; reference: { source: string; url: string; retrieved: string }; stopped: string | null };
type Live = { summary: Summary & { countries: number; fetched: number; monidUsd: number }; rows: { country: string; domain: string; official: boolean; chars: number; kind: Kind | null; refCount: number; refAt: number | null; ref: { accept: number[] | null; none: boolean }; fetchError?: string; runs: Record<string, Run> }[] };
type Haystack = { summary: Summary & { asked: number; corpus: { documents: number; characters: number; tokens: number } }; rows: { country: string; position: number; kind: Kind; ref: { accept: number[] | null; none: boolean }; runs: Record<string, Run> }[] };

const audits: Record<string, Audit | null> = { [OLD]: load("data/demo/audit-us.json"), [NEW]: load(`data/release/audit-us.${NEW}.json`) };
const live = load<Live>("data/release/live.json");
const hay = load<Haystack>("data/release/haystack.json");

const n = (x: number) => x.toLocaleString("en-US");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const mins = (s: number) => (s >= 90 ? `${(s / 60).toFixed(1)} min` : `${Math.round(s)} s`);
const usd = (x: number) => (x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);
const refText = (r: { accept: number[] | null; none: boolean }) => (r.none ? "no VAT" : r.accept ? r.accept.map((a) => `${a}%`).join(" or ") : "–");
/** A model's routes as the summary lists them ("gateway+openrouter"), in words. */
const routes = (r: string) => r.split("+").map((x) => ROUTE[x] ?? x).join(" and ");
const Pending = () => <span className="relPending">Not run yet</span>;

const VERDICT: Record<Verdict, [string, string]> = {
  right: ["✓", "Right rate, quoted word for word from the page"],
  right_not_from_page: ["!", "Right rate, but its quote is not in the page"],
  wrong_country: ["✗", "Quoted another country's law"],
  other_figure: ["–", "Another rate, quoted from the page"],
  made_up: ["✗", "Another rate, and its quote is not in the page"],
  not_found: ["○", "Said the page does not give the rate"],
  no_figure: ["○", "Answered without a rate"],
  error: ["!", "The read failed"],
};
const SHORT: Record<Verdict, string> = { right: "right", right_not_from_page: "right, not from page", wrong_country: "wrong country", other_figure: "other rate", made_up: "not from page", not_found: "not in page", no_figure: "no rate", error: "failed" };

function Legend() {
  return (
    <p className="relLegend" aria-hidden>
      {MODELS.map((m, i) => <span key={m}><i className={`relSwatch s${i + 1}`} />{label(m)}</span>)}
    </p>
  );
}

function Scoreboard({ s, kinds }: { s: Summary; kinds: string }) {
  return (
    <div className="relTiles">
      {s.models.map((m, i) => (
        <div key={m.model} className="relTile">
          <p className="relTileHead"><i className={`relSwatch s${i + 1}`} />{label(m.model)} <small>via {routes(m.route)}</small></p>
          <p className="relBig">{pct(m.points, m.pages)}<span>%</span></p>
          <p className="relTileSub">{m.points} of {m.pages} {kinds} scored right</p>
          <ul>
            <li><b>{m.answerable.right}/{m.answerable.n}</b> pages that state the rate: right rate, quoted word for word</li>
            <li><b>{m.absent.saidNotFound}/{m.absent.n}</b> pages that don&rsquo;t: said so</li>
            {m.noVat.n > 0 && <li><b>{m.noVat.noRateGiven}/{m.noVat.n}</b> countries with no VAT: no rate invented</li>}
            <li><b>{m.notFromPage}</b> answers not backed by the page{m.errors ? ` · ${m.errors} reads failed` : ""}</li>
            <li>median read {m.medianSeconds !== null ? mins(m.medianSeconds) : "–"} · {usd(m.usd)} in all</li>
          </ul>
        </div>
      ))}
      <div className="relTile relTileBoth">
        <p className="relTileHead">Head to head</p>
        <p className="relTileSub">on the {s.pages.answerable} pages that state the rate</p>
        <ul>
          <li><b>{s.answerableRight.both}</b> right by both</li>
          {MODELS.map((m) => <li key={m}><b>{s.answerableRight.only[m] ?? 0}</b> right only by {label(m)}</li>)}
          <li><b>{s.answerableRight.neither}</b> right by neither</li>
        </ul>
      </div>
    </div>
  );
}

/** Share of answerable pages each model got right, per bucket: grouped bars, every bar labelled with its count. */
function Bars({ title, note, pick, models }: { title: string; note: string; pick: (m: ModelSum) => Bucket[] | undefined; models: ModelSum[] }) {
  const buckets = pick(models[0]);
  if (!buckets) return null;
  return (
    <figure className="relChart">
      <figcaption><b>{title}</b> <span>{note}</span></figcaption>
      {buckets.map((b, j) => (
        <div key={b.label} className="relBucket">
          <p>{b.label} <span>{b.n} {b.n === 1 ? "page" : "pages"}</span></p>
          {b.n === 0 ? <p className="relMuted">No pages here</p> : models.map((m, i) => {
            const x = pick(m)![j];
            return (
              <div key={m.model} className="relBarRow" title={`${label(m.model)} · ${b.label}: ${x.right} of ${x.n} right (${pct(x.right, x.n)}%)`}>
                <span className="relTrack"><span className={`relBar s${i + 1}`} style={{ width: `${pct(x.right, x.n)}%` }} /></span>
                <span className="relBarVal">{x.right}/{x.n} · {pct(x.right, x.n)}%</span>
              </div>
            );
          })}
        </div>
      ))}
    </figure>
  );
}

function VerdictTable({ models, verdicts }: { models: ModelSum[]; verdicts: Verdict[] }) {
  return (
    <div className="relScroll">
      <table>
        <thead><tr><th>Every answer, sorted by what code found</th>{models.map((m) => <th key={m.model} className="relNum">{label(m.model)}</th>)}</tr></thead>
        <tbody>
          {verdicts.map((v) => (
            <tr key={v}>
              <td><span className={`relV ${v}`}>{VERDICT[v][0]}</span> {VERDICT[v][1]}</td>
              {models.map((m) => <td key={m.model} className="relNum">{m.verdicts[v] ?? 0}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cell({ r }: { r?: Run }) {
  if (!r) return <td className="relMuted">–</td>;
  return (
    <td className="relCell">
      <span className={`relV ${r.verdict}`}>{VERDICT[r.verdict][0]}</span> {SHORT[r.verdict]}
      {r.rate !== null && <b> {r.rate}%</b>}{r.verdict === "wrong_country" && r.quotedFrom ? <small> ({r.quotedFrom})</small> : null}
    </td>
  );
}

export default function Release() {
  const ls = live?.summary, hs = hay?.summary;
  const spent = (s?: Summary) => s?.models.reduce((a, m) => a + m.usd, 0) ?? 0;
  const orAsked = hay?.rows.filter((r) => r.runs[NEW]?.route === "openrouter").length ?? 0;
  return (
    <div className="rel">
      <div className="relHero">
        <div className="relInner">
          <header>
            <Link className="brand" href="/">ilovelegal<span>.dev</span></Link>
            <Link className="relBack" href="/">Back to the globe</Link>
          </header>
          <p className="relKicker">Release check · December 2026</p>
          <h1>Savant 1.5 against 1.4, scored in code</h1>
          <p className="relLede">
            SubQ released Savant 1.5 on 21 December 2026. We gave both models the site&rsquo;s own work: the same prompts,
            the same law texts and the same checks. Only the model changes. No model grades another: code checks every
            quote word for word against the text, and every rate against PwC&rsquo;s published VAT table.
          </p>
        </div>
      </div>

      <main className="relMain">
        <section className="relCard" aria-labelledby="hay">
          <p className="relSub">Long context · every country in one prompt</p>
          <h2 id="hay">{hs ? `${hs.corpus.documents} countries' VAT law in one prompt, ${n(hs.corpus.tokens)} tokens` : "Every country's VAT law in one prompt"}</h2>
          <p>
            Every official page the agent fetched goes into one prompt, whole, each marked with its country. Then each model
            is asked one country&rsquo;s standard rate{hs && hs.asked < hs.corpus.documents ? <>, for {hs.asked} of the {hs.corpus.documents} countries</> : null}.
            Every other country&rsquo;s rate is in the prompt too, as a distractor,
            so code also catches the one mistake only a long prompt allows: a quote copied from <b>another country&rsquo;s</b> law.
          </p>
          {!hs ? <p><Pending /></p> : <>
            <Legend />
            <Scoreboard s={hs} kinds="questions" />
            <Bars title="Where the country's page sits in the prompt" note="share of pages that state the rate, answered right and quoted" pick={(m) => m.byDepth} models={hs.models} />
            <VerdictTable models={hs.models} verdicts={["right", "right_not_from_page", "wrong_country", "other_figure", "made_up", "not_found", "no_figure"]} />
            <details className="relDetails">
              <summary>Every question, in prompt order</summary>
              <div className="relScroll">
                <table className="relCountries">
                  <thead><tr><th>Country</th><th>Its page in the prompt</th><th>PwC rate</th><th>Savant 1.4</th><th>Savant 1.5</th></tr></thead>
                  <tbody>
                    {[...hay!.rows].sort((a, b) => a.position - b.position).map((r) => (
                      <tr key={r.country}>
                        <th>{r.country}</th>
                        <td className="relMuted">at {Math.round(r.position * 100)}% · {r.kind === "answerable" ? "states the rate" : r.kind === "absent" ? "does not state it" : "no VAT"}</td>
                        <td>{refText(r.ref)}</td>
                        <Cell r={r.runs[OLD]} /><Cell r={r.runs[NEW]} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>}
        </section>

        <section className="relCard" aria-labelledby="us">
          <p className="relSub">Long context · the US tax code in one read</p>
          <h2 id="us">Every edition of 29 tax code sections, 1994 to 2024</h2>
          <p>
            Savant reads every annual edition of 29 Internal Revenue Code sections
            {audits[OLD] ? <> ({n(audits[OLD]!.versions)} versions, {n(audits[OLD]!.usage.promptTokens)} tokens)</> : null} and
            lists the rules written to run out. Code then checks every quote word for word against that section&rsquo;s text.
          </p>
          <div className="relScroll">
            <table>
              <thead><tr><th>Model</th><th className="relNum">Rules found</th><th className="relNum">Quotes verified</th><th className="relNum">Read time</th><th>Tokens</th></tr></thead>
              <tbody>{MODELS.map((m) => {
                const a = audits[m];
                return (
                  <tr key={m}>
                    {/* audit.ts called SubQ's API only, until it learned routes: a saved run without one went there */}
                    <th className="relModel">{label(m)} {a ? <small className="relMuted">via {ROUTE[a.route ?? "subq"]}</small> : null}</th>
                    {!a ? <td colSpan={4}><Pending /></td> : a.error ? <td colSpan={4} className="relErr">Failed: {a.error.slice(0, 80)}</td> : <>
                      <td className="relNum">{a.findings.length}</td>
                      <td className="relNum"><b>{a.findings.filter((f) => f.status === "verified").length}</b></td>
                      <td className="relNum">{mins(a.seconds)}</td>
                      <td>{n(a.usage.promptTokens)} in · {n(a.usage.completionTokens)} out</td>
                    </>}
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          {MODELS.map((m) => {
            const a = audits[m];
            if (!a || a.error || (!a.reasoningEffort && a.usage.completionTokens < 32768)) return null;
            return (
              <p key={m} className="relNote">
                {label(m)}
                {a.reasoningEffort ? <> ran at {a.reasoningEffort} reasoning effort: {ROUTE[a.route ?? "subq"]} allows it 32,768 output tokens, reasoning included, and at its default and at medium effort it spent all of them reasoning and wrote no answer</> : null}
                {a.usage.completionTokens >= 32768 ? <>{a.reasoningEffort ? ". Here too" : ":"} its answer reached that limit, so its list may be cut short: {a.findings.filter((f) => f.status === "verified").length} verified rules is a floor</> : null}.
              </p>
            );
          })}
        </section>

        <section className="relCard" aria-labelledby="live">
          <p className="relSub">The live agent · each country&rsquo;s own page</p>
          <h2 id="live">{ls ? `${ls.scored} countries, each read from its own official page` : "Each country, read from its own official page"}</h2>
          <p>
            This is what the site does when you click a country: the agent finds the official text through Monid and fetches
            it once, then each model reads that same page and answers &ldquo;What is the standard VAT or sales tax rate?&rdquo;.
          </p>
          {!ls ? <p><Pending /></p> : <>
            <Legend />
            <Scoreboard s={ls} kinds="countries" />
            <Bars title="How long the page is" note="share of pages that state the rate, answered right and quoted" pick={(m) => m.byLength} models={ls.models} />
            <VerdictTable models={ls.models} verdicts={["right", "right_not_from_page", "other_figure", "made_up", "not_found", "no_figure"]} />
            <details className="relDetails">
              <summary>Every country</summary>
              <div className="relScroll">
                <table className="relCountries">
                  <thead><tr><th>Country</th><th>Page fetched</th><th>PwC rate</th><th>Savant 1.4</th><th>Savant 1.5</th></tr></thead>
                  <tbody>
                    {live!.rows.map((r) => (
                      <tr key={r.country}>
                        <th>{r.country}</th>
                        <td className="relMuted">{r.fetchError ? "no page fetched" : <>{r.domain}{r.official ? "" : " (not official)"} · {n(r.chars)} chars · {r.refCount ? `rate in page, first at ${Math.round((r.refAt ?? 0) * 100)}%` : "rate not found by code"}</>}</td>
                        <td>{refText(r.ref)}</td>
                        <Cell r={r.runs[OLD]} /><Cell r={r.runs[NEW]} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>}
        </section>

        <section className="relCard relMethod" aria-labelledby="how">
          <h2 id="how">How it is scored</h2>
          <ol>
            <li><b>The reference.</b> Each country&rsquo;s standard rate from <a href={(hs ?? ls)?.reference.url ?? "https://taxsummaries.pwc.com/quick-charts/value-added-tax-vat-rates"}>PwC&rsquo;s VAT rate table</a> (retrieved 22 December 2026). Countries where PwC gives no single rate are not asked.</li>
            <li><b>The page.</b> Code looks for that rate in the fetched text (&ldquo;19 %&rdquo;, &ldquo;7,5 per cent&rdquo;, &ldquo;%20&rdquo;, Arabic or Devanagari digits). A page either states the rate, does not, or belongs to a country with no VAT.</li>
            <li><b>The answer.</b> A point for the right rate with a quote found word for word in that country&rsquo;s page; where the page does not state it, a point for saying so. A right rate with a quote that is not in the page scores nothing: the site would flag it.</li>
            <li><b>Fair reads.</b> Both models read the same text with the same prompt and no temperature set; which one reads first alternates. A read that failed on one side leaves that country out for both.</li>
          </ol>
          <p className="relNote">
            SubQ serves both models behind the {ROUTE.gateway} and {ROUTE.openrouter}, which list them at the same price
            ($0.05 per million input tokens, $0.25 per million output); each scoreboard names the route its model used, at its
            default reasoning effort.
            {orAsked ? <> In the one-prompt test the first {orAsked} questions sent 1.5 through {ROUTE.openrouter}, which did not
            serve the 1.7M-token prompt from cache (each read cost $0.085), so the rest went through the {ROUTE.gateway}, which did
            ($0.009).</> : null}
            {hs && hs.asked < hs.corpus.documents ? <> A spending cap stopped it after {hs.asked} of the {hs.corpus.documents} countries:
            questions come in a fixed shuffled order, so those asked are a fair sample.</> : null}
            {" "}Spent on Savant: one prompt {usd(spent(hs))}, live {usd(spent(ls))}{ls ? <>, and {usd(ls.monidUsd)} on Monid to find and fetch the pages</> : null}.
            PwC&rsquo;s table can lag a law, and a page can be out of date: every row is listed above so you can check it.
          </p>
        </section>

        <p className="relFoot">
          AI-generated answers (SubQ Savant), checked in code against the source text. Not legal or tax advice. Code and
          scripts: <a href="https://github.com/N-45div/ilovelegal">github.com/N-45div/ilovelegal</a> (scripts/bench-haystack.ts,
          scripts/compare-live.ts, scripts/audit.ts). The fetched law texts are the governments&rsquo; and are not republished here.
        </p>
      </main>
    </div>
  );
}
