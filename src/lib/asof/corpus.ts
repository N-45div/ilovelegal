// The corpus: every version of 33 heavily amended French tax articles (1,051 versions, ~2.05M Savant tokens),
// built by scripts/build_data.py from FiscalQA Pro (CC BY 4.0) / Légifrance (Licence Ouverte / Etalab 2.0).
import { readFileSync } from "node:fs";
import path from "node:path";
import { normalize, parseNumbers } from "./numbers";

export type Version = { cid: string; id: string; num: string; code: string; debut: string; fin: string };

type Corpus = { history: string; versions: Record<string, Version>; bodies: Record<string, string> };
let cached: Corpus | null = null;

export function corpus(): Corpus {
  if (cached) return cached;
  const dir = path.join(process.cwd(), "data", "corpus");
  const history = readFileSync(path.join(dir, "history.txt"), "utf8");
  const versions = JSON.parse(readFileSync(path.join(dir, "versions.json"), "utf8")) as Record<string, Version>;
  const bodies: Record<string, string> = {};
  const re = /^=== \[(V\d{4})\][^\n]*\n/gm;
  const marks = [...history.matchAll(re)];
  marks.forEach((m, i) => {
    const start = m.index! + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index! : history.length;
    bodies[m[1]] = history.slice(start, end).trim();
  });
  cached = { history, versions, bodies };
  return cached;
}

/** "à ce jour" for versions still in force (stored with an end date in year 2999). */
export const showEnd = (fin: string) => (fin >= "2999" ? "à ce jour" : fin);

export function header(label: string): string {
  const v = corpus().versions[label];
  return `[${label}] Article ${v.num} (${v.code}) — version en vigueur du ${v.debut} au ${showEnd(v.fin)}`;
}

export const inForceOn = (label: string, date: string) => {
  const v = corpus().versions[label];
  return !!v && v.debut <= date && date < v.fin;
};

/** Version of the same article in force on `date`. Same-day amendments: the later version wins. */
export function inForceVersionOf(cid: string, date: string): string | null {
  const { versions } = corpus();
  const hits = Object.keys(versions).filter((l) => versions[l].cid === cid && inForceOn(l, date));
  return hits.length ? hits[hits.length - 1] : null;
}

export function numbersIn(label: string): Set<number> {
  return new Set(parseNumbers(normalize(corpus().bodies[label] ?? "")));
}

/** Does `text` cite this version's article ("article 1647 D", "art. 199 decies H")? */
export function citesArticle(text: string, label: string): boolean {
  const v = corpus().versions[label];
  if (!v) return false;
  const parts = v.num.trim().split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&"));
  const re = new RegExp(`\\b${parts.join("[\\s-]*")}(?![\\w-])`, "i");
  return re.test(normalize(text));
}
