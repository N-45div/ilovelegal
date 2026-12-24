// Which of a corpus's articles (France) or sections (US) a question names, so out-of-scope questions are refused
// up front instead of being answered from a text we do not hold.
import { before, corpus, type Iso } from "./corpus";
import { normalize } from "./numbers";

export type Article = { cid: string; num: string; code: string; versions: string[] };

const lists = new Map<Iso, Article[]>();
export function articles(iso: Iso = "fr"): Article[] {
  if (lists.has(iso)) return lists.get(iso)!;
  const by = new Map<string, Article>();
  for (const [label, v] of Object.entries(corpus(iso).versions)) {
    const a = by.get(v.cid) ?? { cid: v.cid, num: v.num, code: v.code, versions: [] };
    a.versions.push(label);
    by.set(v.cid, a);
  }
  const list = [...by.values()].sort((a, b) => parseInt(a.num) - parseInt(b.num) || a.num.localeCompare(b.num));
  lists.set(iso, list);
  return list;
}

const esc = (num: string) => num.trim().split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")).join("[\\s-]*");
const FR = String.raw`\b(?:articles?|art\.)\s+`;

/**
 * { article } when the question names one of ours (longest match wins: "1414 A" over "73", "25A" over "25"),
 * { outOfScope: true } when it names one we do not hold, {} when it names none.
 */
export function scopeOf(question: string, iso: Iso = "fr"): { article?: Article; outOfScope?: boolean } {
  const lang = corpus(iso).language;
  const q = normalize(question, lang);
  const named = lang === "fr" ? /\b(?:articles?|art\.)\s+[lrd]?\.?\s*\d/.test(q) : new RegExp(`${before(iso, "")}\\d` + (iso === "au" ? "|\\bschedule\\s*\\d" : "")).test(q);
  const hits = articles(iso).filter((a) => new RegExp(`${lang === "fr" ? FR : before(iso, a.num)}${esc(a.num)}(?![\\w-])`, "i").test(q));
  if (hits.length) {
    hits.sort((a, b) => b.num.length - a.num.length);
    // Several laws with the same number (Australia's "section 3"): only the one whose law the question also names.
    const same = hits.filter((a) => a.num === hits[0].num);
    const named = iso === "au" && same.length > 1 ? same.filter((a) => q.includes(normalize(a.code, lang))) : hits;
    return named.length ? { article: named[0] } : {};
  }
  return named ? { outOfScope: true } : {};
}

/** A version's own heading, from the first line of its text ("§24. Child tax credit", "23 Rates of tax payable by companies"); null if it has none. */
export function headingOf(label: string, iso: Iso = "fr"): string | null {
  const first = (corpus(iso).bodies[label] ?? "").split("\n", 1)[0];
  return first.match(/^(?:§\s*)?\d+[A-Z]*\.?\s*(.+?)\.?$/)?.[1].trim() ?? null;
}

const STOP = new Set(["and", "for", "the", "with", "from", "other", "certain", "under", "into", "incl", "etc"]);
// "Tax imposed" (§ 1), "Rate of tax" (§ 3101), "Imposition of tax" (§ 1411): headings of these words alone name no subject.
const GENERIC = new Set(["tax", "taxes", "rate", "rates", "imposed", "imposition"]);
const wordsOf = (s: string) => normalize(s, "en").split(/[^a-z]+/).filter((w) => w.length >= 3 && !STOP.has(w));

/**
 * The section whose own heading the question spells out, every word of it ("child tax credit" -> § 24), when it
 * names no section. Conservative: headings of two words or more, not all generic, and one section clearly ahead (the most heading
 * words matched); a tie or no match gives null. US and Australia only: French articles carry no heading line, Dutch ones are in Dutch.
 */
export function matchHeading(question: string, iso: Iso = "fr"): { article: Article; heading: string } | null {
  if (iso !== "us" && iso !== "au") return null;
  const q = new Set(wordsOf(question).map((w) => w.replace(/s$/, "")));
  const hits = articles(iso).flatMap((a) => {
    const best = [...new Set(a.versions.map((l) => headingOf(l, iso)).filter((h): h is string => !!h))]
      .map((heading) => ({ article: a, heading, n: wordsOf(heading).length }))
      .filter((h) => h.n >= 2 && wordsOf(h.heading).some((w) => !GENERIC.has(w)) && wordsOf(h.heading).every((w) => q.has(w.replace(/s$/, ""))))
      .sort((x, y) => y.n - x.n)[0];
    return best ? [best] : [];
  }).sort((x, y) => y.n - x.n);
  return hits.length && (hits.length === 1 || hits[0].n > hits[1].n) ? { article: hits[0].article, heading: hits[0].heading } : null;
}
