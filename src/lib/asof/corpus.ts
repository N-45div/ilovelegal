// Each country's corpus: every version of every section it holds, one labelled history text that Savant reads
// whole, plus the version metadata the checks use. Built and served by the agent (agent/, Cloudflare D1):
//   fr  33 Code général des impôts articles, 1,051 versions (~2.05M tokens), Légifrance via FiscalQA Pro
//   us  29 Internal Revenue Code sections, 444 yearly snapshots from GovInfo's annual U.S. Code editions
// Load once per process with loadCorpus(iso); after that every helper here is synchronous.
import { amountsIn, normalize, ratesIn, type Lang } from "./numbers";

export type Iso = "fr" | "us";
export const COUNTRIES: Iso[] = ["fr", "us"];
export const isIso = (x: unknown): x is Iso => typeof x === "string" && (COUNTRIES as string[]).includes(x);

export type Version = {
  cid: string; id: string; num: string; code: string; debut: string; fin: string;
  /** US: the annual editions that print this text ("2021–2024"); absent for France (exact Légifrance dates) */
  editions?: string;
  url?: string;
};

export type Corpus = {
  iso: Iso; name: string; law: string; language: Lang; currency: string;
  source: { publisher: string; url: string; licence: string };
  snapshot?: string;
  editions?: number[];
  history: string;
  versions: Record<string, Version>;
  bodies: Record<string, string>;
};

export const AGENT_URL = (process.env.AGENT_URL || "https://ilovelegal-agent.ndivij2004.workers.dev").replace(/\/$/, "");

const loaded = new Map<Iso, Corpus>();
const loading = new Map<Iso, Promise<Corpus>>();

export function loadCorpus(iso: Iso): Promise<Corpus> {
  const have = loaded.get(iso);
  if (have) return Promise.resolve(have);
  if (!loading.has(iso)) {
    const p = (async () => {
      // Paged: one request for the whole corpus exceeds the Worker's CPU limit on the free plan.
      const get = async (p: string) => {
        for (let attempt = 0; ; attempt++) {
          const res = await fetch(`${AGENT_URL}/corpus/${iso}/${p}`, { cache: "no-store" });
          if (res.ok) return res.json();
          if (attempt >= 3) throw new Error(`corpus ${iso}/${p}: HTTP ${res.status}`);
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
      };
      const meta = (await get("meta")) as Omit<Corpus, "bodies" | "history"> & { pages: number };
      const pages: string[][] = new Array(meta.pages);
      let next = 0;
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          while (next < meta.pages) {
            const k = next++;
            pages[k] = ((await get(`page/${k}`)) as { parts: string[] }).parts;
          }
        }),
      );
      const d = { ...meta, history: pages.flat().join("\n") };
      // The agent's text ends with a newline; the measured French prompts had none.
      const history = d.history.replace(/\s+$/, "");
      const bodies: Record<string, string> = {};
      const marks = [...history.matchAll(/^=== \[(V\d{4})\][^\n]*\n/gm)];
      marks.forEach((m, i) => {
        const start = m.index! + m[0].length;
        const end = i + 1 < marks.length ? marks[i + 1].index! : history.length;
        bodies[m[1]] = history.slice(start, end).trim();
      });
      const c: Corpus = { ...d, iso, history, bodies };
      loaded.set(iso, c);
      return c;
    })();
    p.catch(() => loading.delete(iso));
    loading.set(iso, p);
  }
  return loading.get(iso)!;
}

export function corpus(iso: Iso = "fr"): Corpus {
  const c = loaded.get(iso);
  if (!c) throw new Error(`corpus ${iso} not loaded: await loadCorpus("${iso}") first`);
  return c;
}

/** "à ce jour" / "today" for versions still in force (stored with an end date in year 2999). */
export const showEnd = (fin: string, lang: Lang = "fr") => (fin >= "2999" ? (lang === "fr" ? "à ce jour" : "today") : fin);

export function header(label: string, iso: Iso = "fr"): string {
  const c = corpus(iso);
  const v = c.versions[label];
  if (c.language === "fr") return `[${label}] Article ${v.num} (${v.code}) — version en vigueur du ${v.debut} au ${showEnd(v.fin)}`;
  return `[${label}] ${v.code} § ${v.num} — as it stood on ${v.debut}${v.editions ? ` (editions ${v.editions})` : ""}, until ${showEnd(v.fin, "en")}`;
}

export const inForceOn = (label: string, date: string, iso: Iso = "fr") => {
  const v = corpus(iso).versions[label];
  return !!v && v.debut <= date && date < v.fin;
};

/**
 * Yearly snapshots (US) only show the text on 1 January of each year. A date in year Y is confirmed only when the
 * edition of year Y (the text on 1 January Y+1) prints the same version too; otherwise the law may have changed
 * during the year, or an edition is missing (GovInfo has none for 2004, and none yet after 2024).
 * Strict on purpose: the next edition still printing the same amount is not enough. In 2021, § 24(h) kept
 * "$2,000" while the new § 24(i) made it $3,000 for that year.
 * On 1 January itself the edition of year Y-1 is enough. Exact-date corpora (France) are never stale.
 */
export function staleOn(label: string, date: string, iso: Iso = "fr"): { stale: boolean; lastEdition?: number; needed?: number } {
  const v = corpus(iso).versions[label];
  if (!v?.editions) return { stale: false };
  const lastEdition = Number(String(v.editions).slice(-4));
  const y = Number(date.slice(0, 4));
  const needed = date.slice(5) === "01-01" ? y - 1 : y;
  return { stale: needed > lastEdition, lastEdition, needed };
}

/** Is this version printed by that edition? The edition must exist: a range "2003–2005" does not print 2004. */
function printedBy(v: Version | undefined, edition: number, editions: number[]): boolean {
  const ys = v?.editions?.match(/\d{4}/g)?.map(Number);
  return !!ys?.length && editions.includes(edition) && ys[0] <= edition && edition <= ys[ys.length - 1];
}

/**
 * A stale date in year Y (see staleOn) can still be bracketed: the version in force on it is printed by edition
 * Y-1, the section's version standing on 1 January Y+1 is printed by edition Y, and the two texts state exactly the
 * same money amounts and the same rates. The figures held before and after the date; the date itself stays
 * unconfirmed, since the text did change during the year. Never across a missing edition (there is no 2004)
 * nor past the last one (2024). Exact-date corpora (France) are never stale, so never bracketed.
 */
export function bracketOn(label: string, date: string, iso: Iso = "fr"): { before: number; after: number; afterLabel: string } | null {
  const c = corpus(iso);
  const v = c.versions[label];
  const eds = c.editions ?? [];
  if (!v || !eds.length || !inForceOn(label, date, iso) || !staleOn(label, date, iso).stale) return null;
  const y = Number(date.slice(0, 4));
  const afterLabel = inForceVersionOf(v.cid, `${y + 1}-01-01`, iso);
  if (!afterLabel || !printedBy(v, y - 1, eds) || !printedBy(c.versions[afterLabel], y, eds)) return null;
  // Also every figure as written with a comma, a decimal or in cents ("1.5 cents" in § 45), which amountsIn skips.
  const asWritten = (text: string) => text.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+|\d+(?=\s+cents?\b)/g) ?? [];
  const same = <T,>(of: (text: string, lang: Lang) => T[]) => {
    const a = new Set(of(c.bodies[label] ?? "", c.language)), b = new Set(of(c.bodies[afterLabel] ?? "", c.language));
    return a.size === b.size && [...a].every((n) => b.has(n));
  };
  return same<number>(amountsIn) && same<number>(ratesIn) && same<string>(asWritten) ? { before: y - 1, after: y, afterLabel } : null;
}

/** Version of the same article in force on `date`. Same-day amendments: the later version wins. */
export function inForceVersionOf(cid: string, date: string, iso: Iso = "fr"): string | null {
  const { versions } = corpus(iso);
  const hits = Object.keys(versions).filter((l) => versions[l].cid === cid && inForceOn(l, date, iso));
  return hits.length ? hits[hits.length - 1] : null;
}

export function numbersIn(label: string, iso: Iso = "fr"): Set<number> {
  const c = corpus(iso);
  return new Set(amountsIn(c.bodies[label] ?? "", c.language));
}

const esc = (p: string) => p.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

/** Does `text` cite this version's article ("article 1647 D", "art. 199 decies H"; "§ 24", "section 25A")? */
export function citesArticle(text: string, label: string, iso: Iso = "fr"): boolean {
  const c = corpus(iso);
  const v = c.versions[label];
  if (!v) return false;
  const num = v.num.trim().split(/\s+/).map(esc).join("[\\s-]*");
  if (c.language === "fr") return new RegExp(`\\b${num}(?![\\w-])`, "i").test(normalize(text));
  return new RegExp(`(?:§+|\\bsections?|\\bsec\\.)\\s*${num}(?![\\w-])`, "i").test(normalize(text, "en"));
}
