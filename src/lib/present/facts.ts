// The facts a generated answer may show, computed from the pipeline's result and the corpus, never by a model.
// Savant composes the layout (OpenUI Lang) from these; every figure, date and quote on screen comes from here.
import type { AsOfResult } from "../asof/pipeline";
import { ABOUT, langOf, type Iso } from "../countries";
import { forIncomeYear, incomeYear } from "../asof/years";
import { amountsIn, normalize, parseNumbers, ratesIn, type Lang, type NumLang } from "../asof/numbers";

export type Facts = {
  country: Iso;
  lang: Lang;
  question: string;
  date: string;
  status: "verified" | "flagged";
  stale: boolean;
  /**
   * Not verified: no edition confirms the date, but the editions of the year before (`before`) and of that year
   * (`after`) state the same amounts and rates. The figure and quote are shown, marked as not confirmed for the date.
   * Absent on facts built before it existed.
   */
  bracket?: { before: number; after: number } | null;
  section: { num: string; code: string; cid: string } | null;
  value: number | null;
  /** "5 196 €", "$2,000"; null when no checked value */
  figure: string | null;
  version: { label: string; from: string; to: string; editions?: string; url?: string } | null;
  /** The sentence of the in-force version that states the value, split around it. */
  quote: { pre: string; hit: string; post: string } | null;
  checks: { key: "inForce" | "sameSection" | "valueInText"; ok: boolean }[];
  /** Every version of the section, oldest first; `states` = the version's text contains the answer's value. */
  timeline: { label: string; from: string; to: string; states: boolean; current: boolean }[];
  readings: { read: string; locate: string } | null;
  answer: string;
  /**
   * The verified answer states several amounts (e.g. "how has it changed"): the checks confirmed one of them,
   * so no single figure is put forward; the answer is shown as written, with that caveat.
   */
  multi: { text: string } | null;
};

/** Is `value` stated in `text` as a rate ("37 percent", "20 %") and never as money? */
export function isRate(text: string, value: number, lang: Lang): boolean {
  const t = normalize(text.replace(/\*\*/g, ""), lang);
  const nums = (re: RegExp) => [...t.matchAll(re)].map((m) => Number(m[1] ?? m[2]));
  const money = nums(/[$€]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:€|euros?\b|francs?\b|chf\b|f\b|dollars?\b)/g);
  return ratesIn(t, lang).includes(value) && !money.includes(value);
}

/** French amounts are in francs before 1 January 2002; a rate keeps its percent sign. */
export const formatFigure = (n: number, country: Iso, date: string, rate = false) =>
  rate
    ? (langOf(country) === "fr" ? `${n.toLocaleString("fr-FR")} %` : `${n.toLocaleString("en-US")}%`)
    : country === "fr"
    ? `${n.toLocaleString("fr-FR").replace(/ | /g, " ")} ${date < "2002-01-01" ? "F" : "€"}`
    : country === "ch" ? `${n.toLocaleString("fr-FR").replace(/\s/g, " ")} CHF`
    : `${country === "nl" ? "€" : "$"}${n.toLocaleString("en-US")}`;

/** Find the sentence (or table row) of `text` that states `value`, split around the figure. */
export function quoteOf(text: string, value: number, lang: NumLang, rate = false): Facts["quote"] {
  const parts = text.split(/(?<=[.;:])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const states = (s: string) => (rate ? ratesIn(s, lang) : parseNumbers(normalize(s, lang))).includes(value);
  const i = parts.findIndex(states);
  if (i < 0) return null;
  // A bare table cell ("$1,000") reads better with its row label before it.
  let sentence = parts[i];
  if (sentence.length < 24 && i > 0) sentence = `${parts[i - 1]} … ${sentence}`;
  if (sentence.length > 420) {
    const k = sentence.search(/\d/);
    sentence = "… " + sentence.slice(Math.max(0, k - 200), k + 200) + " …";
  }
  // Locate the figure as written ("5 196 €", "$1,000", "1,000") to highlight it.
  const re = /\$?\d[\d\s.,  ]*\d(?:\s?€)?|\$?\d(?:\s?€)?/g;
  for (const m of sentence.matchAll(re)) {
    if (parseNumbers(normalize(m[0], lang)).includes(value) && (!rate || ratesIn(sentence.slice(m.index!), lang)[0] === value))
      return { pre: sentence.slice(0, m.index), hit: m[0], post: sentence.slice(m.index! + m[0].length) };
  }
  return { pre: sentence, hit: "", post: "" };
}

export type CatalogArticle = {
  cid: string; num: string; code: string;
  versions: { label: string; from: string; to: string; editions?: string; url?: string }[];
};

export function buildFacts(
  r: AsOfResult,
  question: string,
  date: string,
  article: CatalogArticle | undefined,
  bodies: (label: string) => string | undefined,
): Facts {
  const lang = langOf(r.country);
  const numbers = ABOUT[r.country].numbers; // how the law's own text writes them
  // A bracketed answer (flagged only for its date) shows the reading that passed the other checks.
  const bracket = r.status === "flagged" && r.bracket ? r.bracket : null;
  const by = r.status === "verified" ? r.answeredBy : bracket?.by ?? null;
  const checked = r.status === "verified" || bracket ? (by === "read" ? r.read.value : r.locate.value) : null;
  const chosenText = by === "locate" ? r.locate.text.replace(/^\s*(?:QUOTE|VERSION)\s*:.*$/gim, "").trim() : r.read.text.trim();
  // "Several amounts": four or more distinct sums of money (a headline amount with a comparison or two still
  // gets its figure). Years, article numbers and voltages are not money.
  const money = [...normalize(chosenText.replace(/\*\*/g, ""), lang).matchAll(/[$€]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:€|euros?\b|francs?\b|chf\b|f\b)/g)].map((m) => m[1] ?? m[2]);
  const several = checked != null && new Set(money).size >= 4;
  const value = several ? null : checked;
  const v = r.version;
  const rate = value != null && isRate(chosenText, value, lang);
  // Australia: only the income year asked about, as in the checks.
  const textOf = (body: string) => (ABOUT[r.country].byYear ? forIncomeYear(body, incomeYear(date, question)) : body);
  const states = (label: string) => value != null && (rate ? ratesIn : amountsIn)(textOf(bodies(label) ?? ""), numbers).includes(value);
  return {
    country: r.country,
    lang,
    question,
    date,
    status: r.status,
    stale: r.checks.stale,
    bracket: bracket && { before: bracket.before, after: bracket.after },
    section: v && article ? { num: article.num, code: article.code, cid: article.cid } : null,
    value,
    figure: value != null ? formatFigure(value, r.country, date, rate) : null,
    version: v ? { label: v.label, from: v.from, to: v.to, editions: v.editions, url: v.url } : null,
    quote: value != null && v ? quoteOf(textOf(v.text), value, numbers, rate) : null,
    checks: [
      { key: "inForce", ok: r.checks.versionInForce },
      { key: "sameSection", ok: r.checks.sameArticle || by === "locate" },
      { key: "valueInText", ok: by === "read" ? r.checks.valueInVersion.read : r.checks.valueInVersion.locate },
    ],
    timeline: (article?.versions ?? []).map((x) => ({ ...x, states: states(x.label), current: x.label === v?.label })),
    readings: r.status === "flagged" ? { read: r.read.text, locate: r.locate.text } : null,
    multi: several ? { text: chosenText } : null,
    answer: r.answer,
  };
}

/**
 * Numbers a generated line may contain. Lead and Caution: the checked value, the dates, the section and the
 * question's own numbers ("350 kV"). Follow-up questions may also use the quoted law's numbers and any year.
 * A line with any other number is not shown: a layout cannot state a figure the checks did not confirm.
 */
export function allowedNumbers(f: Facts, kind: "statement" | "followup" = "statement"): Set<number> {
  const s = new Set<number>();
  const add = (t?: string | null) => t && parseNumbers(normalize(t.replace(/-/g, " "), f.lang)).forEach((n) => s.add(n));
  if (f.value != null) s.add(f.value);
  if (f.bracket) [f.bracket.before, f.bracket.after].forEach((y) => s.add(y));
  add(f.question);
  add(f.date);
  add(f.section?.num);
  add(f.section?.code);
  add(f.version?.from);
  add(f.version?.to);
  add(f.version?.editions?.replace("–", " "));
  f.timeline.forEach((t) => { add(t.from); add(t.to); });
  if (kind === "followup") {
    if (f.quote) parseNumbers(normalize(`${f.quote.pre} ${f.quote.hit} ${f.quote.post}`, ABOUT[f.country]?.numbers ?? f.lang)).forEach((n) => s.add(n));
    for (let y = 1950; y <= 2030; y++) s.add(y);
  }
  return s;
}

/** A generated line that calls an answer the checks did not verify "verified" or "confirmed" (with no negation). */
export const overclaims = (text: string, f: Facts): boolean =>
  f.status !== "verified" && /\b(?:verified|confirmed|checked|vérifiée?s?|confirmée?s?)\b/i.test(text) &&
  !/\b(?:not|no|cannot|unconfirmed|only|neither|nor|pas|non|ni)\b|n['’]/i.test(text);

export function numbersOk(text: string, f: Facts, kind: "statement" | "followup" = "statement"): boolean {
  const allowed = allowedNumbers(f, kind);
  return parseNumbers(normalize(text, f.lang)).every((n) => allowed.has(n) || (Number.isInteger(n) && n >= 0 && n <= 12));
}
