// Which of the corpus's 33 articles a question names, so out-of-scope questions are refused up front
// instead of being answered from a text we do not hold.
import { corpus } from "./corpus";
import { normalize } from "./numbers";

export type Article = { cid: string; num: string; code: string; versions: string[] };

let list: Article[] | null = null;
export function articles(): Article[] {
  if (list) return list;
  const by = new Map<string, Article>();
  for (const [label, v] of Object.entries(corpus().versions)) {
    const a = by.get(v.cid) ?? { cid: v.cid, num: v.num, code: v.code, versions: [] };
    a.versions.push(label);
    by.set(v.cid, a);
  }
  list = [...by.values()].sort((a, b) => parseInt(a.num) - parseInt(b.num) || a.num.localeCompare(b.num));
  return list;
}

const numRe = (num: string) =>
  new RegExp(`\\b(?:articles?|art\\.)\\s+${num.trim().split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")).join("[\\s-]*")}(?![\\w-])`, "i");

/**
 * { article } when the question names one of ours (longest match wins: "1414 A" over "73"),
 * { outOfScope: true } when it names an article we do not hold, {} when it names none.
 */
export function scopeOf(question: string): { article?: Article; outOfScope?: boolean } {
  const q = normalize(question);
  const named = /\b(?:articles?|art\.)\s+[lrd]?\.?\s*\d/.test(q);
  const hits = articles().filter((a) => numRe(a.num).test(q));
  if (hits.length) return { article: hits.sort((a, b) => b.num.length - a.num.length)[0] };
  return named ? { outOfScope: true } : {};
}
