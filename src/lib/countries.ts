// The countries with a dated corpus, and what differs between them. Safe to import in the browser.
export type Iso = "fr" | "us" | "nl" | "ch" | "au";
export const COUNTRIES: Iso[] = ["fr", "us", "nl", "ch", "au"];
export const isIso = (x: unknown): x is Iso => typeof x === "string" && (COUNTRIES as string[]).includes(x);

/** The language questions, answers and the page are in. */
export type Lang = "fr" | "en";
/** How the law's own text writes numbers: Dutch law ("€ 38.883", "8,10%") is read in English answers. */
export type NumLang = Lang | "nl";

type About = {
  lang: Lang; numbers: NumLang; source: string;
  /** Versions carry the exact days they were in force (false: yearly editions, see staleOn). */
  exact: boolean;
  /** Shipped with the site in data/law (built by scripts/build_law.py); the others come from the agent. */
  local?: boolean;
  /** One version's text sets figures for several years ("for the 2024-25 year of income"), so a saved answer holds for its own date only. */
  byYear?: boolean;
};
export const ABOUT: Record<Iso, About> = {
  fr: { lang: "fr", numbers: "fr", source: "Légifrance", exact: true },
  us: { lang: "en", numbers: "en", source: "GovInfo", exact: false },
  nl: { lang: "en", numbers: "nl", source: "wetten.overheid.nl", exact: true, local: true },
  ch: { lang: "fr", numbers: "fr", source: "Fedlex", exact: true, local: true },
  au: { lang: "en", numbers: "en", source: "legislation.gov.au", exact: true, local: true, byYear: true },
};
export const langOf = (iso: Iso): Lang => ABOUT[iso].lang;

/** "Article 36 LIFD", "26 U.S.C. § 24", "Article 2.10 Wet IB 2001", "Income Tax Rates Act 1986 s 23". */
export function placeOf(iso: Iso, num: string, code: string): string {
  if (iso === "fr") return `Article ${num} du ${code}`;
  if (iso === "ch") return `Article ${num} ${code}`;
  if (iso === "us") return `${code} § ${num}`;
  if (iso === "nl") return `Article ${num} ${code}`;
  return `${code} ${num.startsWith("Schedule") ? num : `s ${num}`}`;
}
