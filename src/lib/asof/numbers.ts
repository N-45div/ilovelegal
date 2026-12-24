// Number normalization ported from FiscalQA Pro's scorer (scripts/score_nuggets.py, MIT, (c) 2026 The
// FiscalQA Pro Authors), so the pipeline reads numbers exactly the way the benchmark scores them.

import type { Lang, NumLang } from "../countries";
export type { Lang, NumLang };

export function normalize(text: string, lang: NumLang = "fr"): string {
  if (!text) return "";
  let t = text.normalize("NFKC").toLowerCase();
  // English: "1,000" and "$2,500,000" use commas for thousands and a dot for decimals.
  if (lang === "en") return t.replace(/(?<=\d),(?=\d{3}\b)/g, "");
  // "33 1/3" -> "33.3333"
  t = t.replace(/(\d+)\s*(?:1\/3|⅓)/g, (_, n) => (parseInt(n, 10) + 1 / 3).toFixed(4));
  // French and Dutch thousands separators: "60 000", "60.000" -> "60000"
  t = t.replace(/(?<=\d)[\s  .](?=\d{3}\b)/gu, "");
  // decimal comma -> dot
  t = t.replace(/(?<=\d),(?=\d)/g, ".");
  return t;
}

export function parseNumbers(text: string): number[] {
  return (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/** The benchmark's strict check: article regex and the value (within tolerance) both present. */
export function strictHit(text: string, artPattern: string, target: number, tol: number): boolean {
  const t = normalize(text);
  return new RegExp(artPattern, "i").test(t) && parseNumbers(t).some((n) => Math.abs(n - target) <= tol);
}

/**
 * Amounts a statute states, as the checks read them. French: every number (as FiscalQA Pro scores). English:
 * dollar amounts, numbers followed by "percent" or "%", and bare table cells (a line holding only a number,
 * as in the old § 24 table). Plain numbers are left out: "$2,000" must not match the year 2000. Dutch: amounts in
 * euros and percentages, for the same reason.
 */
export function amountsIn(text: string, lang: NumLang = "fr"): number[] {
  const t = normalize(text, lang);
  if (lang === "fr") return parseNumbers(t);
  if (lang === "nl") return [...[...t.matchAll(/€\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])), ...ratesIn(text, lang)];
  return [
    ...[...t.matchAll(/\$\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])),
    ...[...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:percent\b|%)/g)].map((m) => Number(m[1])),
    ...[...t.matchAll(/^\s*\$?(\d+(?:\.\d+)?)\.?\s*$/gm)].map((m) => Number(m[1])),
  ];
}

/** Rates a text states ("37 percent", "6,2 %", "5 p. 100"), above 0 and up to 100, in order. */
export function ratesIn(text: string, lang: NumLang = "fr"): number[] {
  return [...normalize(text, lang).matchAll(/(\d+(?:\.\d+)?)\s*(?:%|pour\s*cent\b|per\s*cent\b|procent\b|p\.\s*100\b)/g)]
    .map((m) => Number(m[1]))
    .filter((n) => n > 0 && n <= 100);
}

/**
 * Does the question ask for a rate, not for an amount that mentions one ("above which income does the 37% rate apply")?
 * The answer to a rate question often names a threshold too ("37% on income over $500,000").
 */
export const asksRate = (question: string): boolean => {
  if (OPENS_WITH_RATE.test(question)) return true;
  return /\b(?:rates?|percent(?:age)?)\b|\btaux\b|\bpourcentage\b/i.test(question) &&
    !NOT_A_RATE.test(question.replace(/\bincome[\s-]+tax(?:es)?\b/gi, " "));
};
const NOT_A_RATE = /\b(?:thresholds?|amounts?|limits?|caps?|ceilings?|income|dollars?|how much)\b|\b(?:seuils?|montants?|plafonds?|limites?|combien|euros?|francs?)\b/i;
/** "What was the first-bracket rate on taxable income…", "Quel était le taux … des revenus": a rate, whatever it applies to. */
const OPENS_WITH_RATE = new RegExp(
  String.raw`^\W*what\s+(?:(?:is|was|are|were)\s+the\s+(?:(?!(?:thresholds?|amounts?|limits?|caps?|ceilings?|minimum|maximum|which|where|when|at|for|of|to)\b)[\w'’-]+\s+){0,6})?(?:rates?|percentage)\b(?!\s+(?:thresholds?|limits?|caps?|brackets?))` +
  String.raw`|^\W*quel(?:le)?s?\s+(?:est|était|sont|étaient)\s+les?\s+(?:taux|pourcentages?)(?![\wÀ-ÿ])`, "i");
