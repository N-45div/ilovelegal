// Which of a corpus's articles (France) or sections (US) a question names, so out-of-scope questions are refused
// up front instead of being answered from a text we do not hold.
import { corpus, type Iso } from "./corpus";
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
const NAMES = { fr: String.raw`\b(?:articles?|art\.)\s+`, en: String.raw`(?:§+|\bsections?|\bsec\.)\s*` };

/**
 * { article } when the question names one of ours (longest match wins: "1414 A" over "73", "25A" over "25"),
 * { outOfScope: true } when it names one we do not hold, {} when it names none.
 */
export function scopeOf(question: string, iso: Iso = "fr"): { article?: Article; outOfScope?: boolean } {
  const lang = corpus(iso).language;
  const q = normalize(question, lang);
  const named = lang === "fr" ? /\b(?:articles?|art\.)\s+[lrd]?\.?\s*\d/.test(q) : new RegExp(NAMES.en + String.raw`\d`).test(q);
  const hits = articles(iso).filter((a) => new RegExp(`${NAMES[lang]}${esc(a.num)}(?![\\w-])`, "i").test(q));
  if (hits.length) return { article: hits.sort((a, b) => b.num.length - a.num.length)[0] };
  return named ? { outOfScope: true } : {};
}
