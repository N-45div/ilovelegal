"use client";
// US page: the § 24 child tax credit per child by tax year, from data/demo/credit-us.json (quotes checked against
// the corpus by scripts/check-credit.ts). Static data, no model. "Ask Savant about this year" only fills the form.
import { useState, type KeyboardEvent } from "react";
import credit from "../../../data/demo/credit-us.json";
import type { Catalog } from "./asof-app";
import { fmtDate } from "./generated-answer";

type Step = { fromYear: number; toYear: number; amount: number; note?: string; label: string; quote: string };
const steps = credit.steps as Step[];
const years = Array.from({ length: credit.toYear - credit.fromYear + 1 }, (_, i) => credit.fromYear + i);
const stepOf = (y: number) => steps.find((s) => s.fromYear <= y && y <= s.toYear);
const max = Math.max(...steps.map((s) => s.amount));
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const ed = (e?: string) => (e ? `${e} edition${e.includes("–") ? "s" : ""}` : "");

export function CreditTimeline({ catalog, onAsk }: { catalog?: Catalog; onAsk: (question: string, date: string) => void }) {
  const [year, setYear] = useState(2021);
  const s = stepOf(year);
  const held = years.filter((y) => stepOf(y));
  // The edition that confirms tax year Y is Y's own (the law on 1 January Y+1); with none (2004), the year before's.
  const eds = catalog?.editions;
  const own = !eds || eds.includes(year);
  const on = own ? `${year + 1}-01-01` : `${year}-01-01`;
  const article = catalog?.articles.find((a) => a.num === credit.section);
  const at = article?.versions.find((v) => v.from <= on && on < v.to);
  const shown = at ?? article?.versions.find((v) => v.label === s?.label);
  const move = (e: KeyboardEvent) => {
    const i = held.indexOf(year);
    const j = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: held.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    const y = held[Math.max(0, Math.min(held.length - 1, j))];
    setYear(y);
    e.currentTarget.querySelector<HTMLElement>(`[data-year="${y}"]`)?.focus();
  };
  const missing = years.filter((y) => !stepOf(y));

  return (
    <section className="credit" aria-labelledby="creditTitle">
      <p className="auditKicker">26 U.S.C. § 24 · read from each year&rsquo;s edition</p>
      <h2 id="creditTitle">The child tax credit per child, by tax year</h2>
      <p className="creditIntro">
        Each bar is the amount the text of § 24 states for that tax year, quoted word for word from the
        version printed in that year&rsquo;s edition. Pick a year{missing.length ? `; ${missing.join(", ")} not covered by the corpus` : ""}.
      </p>
      <div className="creditChart">
        <button type="button" className="creditStep" aria-label="Previous year" disabled={year <= held[0]}
          onClick={() => setYear(held[held.indexOf(year) - 1])}>←</button>
        <div className="bars" role="radiogroup" aria-label="Tax year" onKeyDown={move}>
          {years.map((y) => {
            const t = stepOf(y);
            return t ? (
              <button type="button" key={y} role="radio" aria-checked={y === year} tabIndex={y === year ? 0 : -1} data-year={y}
                aria-label={`Tax year ${y}: ${money(t.amount)}`} onClick={() => setYear(y)}>
                <span className="bar" style={{ height: `${(t.amount / max) * 100}%` }} />
                <span className="barYear" aria-hidden="true">{y === year || (y % 5 === 0 && Math.abs(y - year) > 2) ? `’${String(y).slice(2)}` : ""}</span>
              </button>
            ) : <span key={y} className="gap" aria-hidden="true" />;
          })}
        </div>
        <button type="button" className="creditStep" aria-label="Next year" disabled={year >= held[held.length - 1]}
          onClick={() => setYear(held[held.indexOf(year) + 1])}>→</button>
      </div>
      {s && (
        <div className="creditPick" aria-live="polite">
          <div className="creditAmount">
            <strong className="num">{money(s.amount)}</strong>
            <span>per child for tax year {year}</span>
          </div>
          {s.note && <p className="creditNote">{s.note}</p>}
          <figure>
            <blockquote>{s.quote.replace(/\s+/g, " ")}</blockquote>
            <figcaption>
              <span>
                § {credit.section} · quoted from {s.label}
                {shown && ` · for ${year}: ${shown.label}, ${own ? `the ${year} edition (the law on ${fmtDate(on, "en")})` : `no ${year} edition, so the ${ed(shown.editions)} (the law on ${fmtDate(on, "en")})`}`}
              </span>
              {shown?.url && <a href={shown.url} target="_blank" rel="noopener noreferrer">GovInfo ↗</a>}
            </figcaption>
          </figure>
          <div className="creditAsk">
            <button type="button" onClick={() => onAsk(`How much was the child tax credit per child for tax year ${year}?`, on)}>
              Ask Savant about this year
            </button>
            <span>Fills in the question with {fmtDate(on, "en")}; nothing is sent until you press Ask.</span>
          </div>
        </div>
      )}
    </section>
  );
}
