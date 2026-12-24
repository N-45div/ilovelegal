// AsOf: ask a country's tax law as it stood on any date.
//
// Two Savant calls share one long prefix (every version of every section in the country's corpus: ~2.05M tokens
// for France, ~2.76M for the US), so the second call is served from the prompt cache:
//   READ    the question at the end of the full history; Savant answers directly.
//   LOCATE  same prefix + "name the version in force on that date, quote the sentence, answer", ending in
//           "VERSION: Vnnnn". If the named version was not in force on the date, one re-ask names the
//           version of that article that was (a deterministic lookup, no gold data).
// Then deterministic checks decide what the user sees:
//   verified  the answer's value is in the version LOCATE named, that version was in force on the date (and,
//             for yearly snapshots, an edition confirms it for that date), and it is the article the answer cites
//   flagged   anything else; both readings are shown for a human to check. When the only failed check is the
//             date (no edition confirms it) and the editions on both sides state the same figures, `bracket`
//             says so; the answer stays flagged.
// Measured on FiscalQA Pro's dated questions and our held-out sets (France): see eval/README.md.
import { chat, type ChatResult } from "./savant";
import { ABOUT, placeOf } from "../countries";
import { textNumbers, bracketOn, corpus, header, checkText, citesArticle, inForceOn, inForceVersionOf, numbersIn, showEnd, staleOn, type Iso } from "./corpus";
import { amountsIn, asksRate, normalize, parseNumbers, ratesIn, type Lang } from "./numbers";

// FiscalQA Pro's system prompt, verbatim, plus one format line used in every measured run.
export const SYSTEM =
  "Tu es un assistant juridique fiscal. Réponds de façon précise et concise à la question, en citant l'article " +
  "applicable et la valeur chiffrée exacte. Si un extrait de texte légal est fourni, fonde ta réponse dessus.";
export const SYSTEM_EN =
  "You are a tax law assistant. Answer the question precisely and concisely, citing the applicable section and the " +
  "exact figure. If statutory text is provided, base your answer on it.";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const frDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${y}`;
};
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const enDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_EN[m - 1]} ${y}`;
};

/** Everything that differs between languages: prompts, how quotes are marked, what the user reads. */
export const TEXT = {
  fr: {
    system: SYSTEM,
    date: frDate,
    asOf: (d: string) => `D'après le texte en vigueur au ${frDate(d)}, `,
    question: "Question : ",
    format: "\n\nForme de la réponse : écris les nombres en chiffres et cite l'article sous la forme « article 156 CGI ».",
    locate:
      "\n\nMéthode : (1) identifie l'article visé ; (2) parmi ses versions ci-dessus, choisis celle dont la période " +
      "de vigueur contient la date de la question ; (3) recopie mot pour mot la phrase de cette version qui contient " +
      "la valeur ; (4) donne la réponse. Termine par une ligne seule : VERSION: Vnnnn",
    prefix: (history: string) =>
      "Voici toutes les versions successives des articles concernés du Code général des impôts et de ses annexes, " +
      'chacune avec sa période de vigueur :\n"""\n' + history + '\n"""\n\n',
    reask: (picked: string, date: string, right: string) =>
      `\n\nVérification de date : la version ${picked} n'était pas en vigueur au ${date}. ` +
      `Version de cet article en vigueur à cette date : ${right}. Reprends la méthode avec cette version.`,
    firstAnswer: "\n\n--- Ta première réponse ---\n",
    unchecked: `À vérifier : les deux lectures ne concordent pas avec une version en vigueur à cette date.`,
    reading: (n: number) => `Lecture ${n} : `,
    source: (num: string, code: string, debut: string, fin: string, label: string, _editions?: string) =>
      `Source : article ${num} ${code}, version en vigueur du ${debut} au ${showEnd(fin)} [${label}].`,
    stale: (_needed: number, _last: number) => "",
    bracket: (before: number, after: number) =>
      `Mêmes montants dans les éditions ${before} et ${after} : la date exacte n'est pas confirmée, vérifiez la source officielle.`,
  },
  en: {
    system: SYSTEM_EN,
    date: enDate,
    asOf: (d: string) => `Under the law as it stood on ${enDate(d)}, `,
    question: "Question: ",
    format: "\n\nAnswer format: write numbers in digits and cite the section as “26 U.S.C. § 24”.",
    locate:
      "\n\nMethod: (1) identify the section the question is about; (2) among its versions above, pick the one whose " +
      "period contains the date in the question; (3) copy word for word the sentence or table row of that version that " +
      "holds the value, on one line starting with QUOTE: ; (4) then give the answer. End with a line on its own: VERSION: Vnnnn",
    prefix: (history: string) =>
      "Here is every version of the sections below of the Internal Revenue Code (title 26 of the United States Code), " +
      "each as printed in GovInfo's annual U.S. Code editions, with the period it stood:\n" +
      '"""\n' + history + '\n"""\n\n',
    reask: (picked: string, date: string, right: string) =>
      `\n\nDate check: version ${picked} did not stand on ${date}. ` +
      `The version of this section that stood on that date is ${right}. Apply the method again with that version.`,
    firstAnswer: "\n\n--- Your first answer ---\n",
    unchecked: "Check this: the two readings do not agree with a version that stood on that date.",
    reading: (n: number) => `Reading ${n}: `,
    source: (num: string, code: string, debut: string, fin: string, label: string, editions?: string) =>
      `Source: ${code} § ${num}, as printed in the ${editions ?? ""} edition${editions?.includes("–") ? "s" : ""} ` +
      `(the text from ${debut} until ${showEnd(fin, "en")}) [${label}].`,
    stale: (_needed: number, last: number) =>
      `Not checked: the yearly U.S. Code editions confirm this text only up to the ${last} edition (the law on ` +
      `1 January ${last + 1}). Nothing confirms it on this date, so the law may have changed in between. ` +
      `Check the official source before relying on it.`,
    bracket: (before: number, after: number) =>
      `Same figures in the ${before} and ${after} editions: the yearly U.S. Code editions on both sides of this date ` +
      `state the same amounts, but the exact date is not confirmed, so check the official source.`,
  },
} satisfies Record<Lang, unknown>;

const versions = (law: string, note = "") => (history: string) =>
  `Here is every version we hold of the provisions below of ${law}, each with the period it was in force.${note}\n"""\n${history}\n"""\n\n`;
const sourceLine = (iso: Iso) => (num: string, code: string, debut: string, fin: string, label: string) =>
  `Source: ${placeOf(iso, num, code)}, in force from ${debut} until ${showEnd(fin, "en")} [${label}].`;

/** What a country words differently from its language's default (France and the US keep the measured prompts as they are). */
const OWN: Partial<Record<Iso, Partial<Record<keyof (typeof TEXT)["en"], unknown>>>> = {
  nl: {
    system: SYSTEM_EN + " The statutory text is in Dutch; answer in English.",
    format:
      "\n\nAnswer format: write numbers in digits, English style (€38,441; 9.28%; the Dutch text writes 38.441 and 9,28%), " +
      "and cite the provision as “Article 2.10 Wet IB 2001”.",
    prefix: versions("Dutch tax law (Wet inkomstenbelasting 2001, Wet op de vennootschapsbelasting 1969, Wet op de omzetbelasting 1968), in the official Dutch text"),
    source: sourceLine("nl"),
  },
  ch: {
    format: "\n\nForme de la réponse : écris les nombres en chiffres, les montants en francs, et cite l'article sous la forme « article 36 LIFD ».",
    prefix: (history: string) =>
      "Voici toutes les versions que nous avons des articles concernés de la loi fédérale suisse sur l'impôt fédéral direct (LIFD) et de la loi " +
      'suisse sur la TVA (LTVA), chacune avec sa période de vigueur :\n"""\n' + history + '\n"""\n\n',
  },
  au: {
    format:
      "\n\nAnswer format: write numbers in digits and cite the provision as “section 23 of the Income Tax Rates Act 1986” or “Schedule 7 to the " +
      "Income Tax Rates Act 1986”. Name the year of income the figure applies to.",
    prefix: versions(
      "Australian tax law (Income Tax Rates Act 1986, Medicare Levy Act 1986, Superannuation Guarantee (Administration) Act 1992)",
      " One version can hold tables for several years of income: the Australian year of income runs from 1 July to 30 June, so unless the question " +
        "names a year of income, use the one that contains its date.",
    ),
    source: sourceLine("au"),
  },
};
/** Prompts and wording for a country: its language's, with its own where it has any. */
export const textFor = (iso: Iso) => ({ ...TEXT[corpus(iso).language], ...OWN[iso] }) as (typeof TEXT)["en"];

const prefixes = new Map<Iso, string>();
export function historyPrefix(iso: Iso = "fr") {
  if (!prefixes.has(iso)) {
    const c = corpus(iso);
    prefixes.set(iso, textFor(iso).prefix(c.history));
  }
  return prefixes.get(iso)!;
}
export const cacheKey = (iso: Iso) => `ilovelegal-${iso}-${corpus(iso).history.length}`;

export type AsOfInput = {
  question: string;
  date: string; // YYYY-MM-DD
  country?: Iso; // default fr
  /** true when the question text already says "d'après le texte en vigueur au …" (benchmark questions) */
  questionHasDate?: boolean;
  /** retries per Savant call; the web app keeps this low to fit a request, evals set it high */
  retries?: number;
  /** Epoch ms: stop calling Savant after this (see liveDeadline). */
  deadline?: number;
};

export type Reading = { text: string; value: number | null; seconds: number; error?: string };
export type Bracket = { before: number; after: number; afterLabel: string; by: "read" | "locate" };
export type AsOfResult = {
  country: Iso;
  status: "verified" | "flagged";
  answer: string; // what to show; verified answers end with the source line
  answeredBy: "read" | "locate" | null;
  version: {
    label: string; article: string; code: string; from: string; to: string; text: string;
    editions?: string; url?: string;
  } | null;
  checks: {
    versionInForce: boolean; sameArticle: boolean; valueInVersion: { read: boolean; locate: boolean };
    /** yearly snapshots: no edition confirms the text for this date */
    stale: boolean;
  };
  /**
   * Set only on a flagged answer whose sole failed check is the date (stale): the editions `before` and `after` the
   * date state the same amounts and rates (see bracketOn), and `by` is the reading that passed the other checks.
   * Absent from answers saved before it existed.
   */
  bracket?: Bracket;
  read: Reading;
  locate: Reading & { picked: string | null; reasked: boolean };
  usage: { promptTokens: number; cachedTokens: number; completionTokens: number };
};

/** First stated amount (>= 100, not a year, not the article's own number), else the first rate. Null if none. */
// "article 1466 A", "articles 1464 A, 1464 F et 1465", "art. L. 136-1": references, never the answer's value.
const SUFFIX = String.raw`(?:[\s-]*(?:[A-Z]{1,2}\b|bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies|undecies|duodecies))*`;
const REF = String.raw`(?:[LRD]\.?\s*)?\d+(?:-\d+)*` + SUFFIX;
const ARTICLE_REFS = new RegExp(String.raw`\b(?:[Aa]rticles?|[Aa]rt\.)\s+` + REF + String.raw`(?:\s*(?:,|et|ou|à)\s*` + REF + ")*", "g");
// "26 U.S.C. § 24(h)(2)", "sections 25A and 25D", "Pub. L. 115–97", "title 26": references in English.
const REF_EN = String.raw`\d+[A-Z]{0,2}(?:\([a-zA-Z0-9]+\))*`;
const SECTION_REFS = new RegExp(
  String.raw`(?:§§?|\b[Ss]ections?|\b[Ss]ec\.|\b[Ss]ubsections?|\b[Pp]aragraphs?|\b[Aa]rticles?|\b[Ss]chedules?|\b[Cc]lauses?)\s*` + REF_EN +
    String.raw`(?:\s*(?:,|and|or|through|to)\s*(?:§\s*)?` + REF_EN + ")*" +
    String.raw`|\b\d+\s*U\.?\s?S\.?\s?C\.?|\b[Tt]itle\s+\d+|\bPub(?:lic)?\.?\s*L(?:aw|\.)?\s*(?:No\.?\s*)?\d+[-–]\d+|\b[Ss]tat\.\s*\d+|\b\d+\s+Stat\.`,
  "g",
);

// An amount with its currency ("6 140 €", "200.000 F", "$2,000") is the answer; "350 kilovolts" is context.
const WITH_UNIT = /(\d+(?:\.\d+)?)\s*(?:€|euros?\b|eur\b|chf\b|f\b|francs?\b)|\bchf\s*(\d+(?:\.\d+)?)/g;
const WITH_UNIT_EN = /[$€]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:dollars?|euros?)\b/g;
// With no amount, a rate ("37 percent", "6,2 %") is the answer: rates are under 100, so they need their own rule.
// When the question asks for a rate (`rateOnly`), only a rate counts: in "37% on income over $500,000" the answer is 37.
export function firstValue(text: string, articleNum?: string, lang: Lang = "fr", rateOnly = false): number | null {
  if (rateOnly) return ratesIn(text, lang)[0] ?? null;
  const skip = new Set(parseNumbers(normalize(articleNum ?? "", lang)));
  const notYear = (n: number) => !(n >= 1900 && n <= 2030);
  const ok = (n: number) => n >= 100 && notYear(n) && !skip.has(n);
  if (lang === "fr") {
    const t = normalize(text.replace(ARTICLE_REFS, " "));
    const unit = [...t.matchAll(WITH_UNIT)].map((m) => Number(m[1] ?? m[2])).filter(ok);
    if (unit.length) return unit[0];
    const rate = ratesIn(t, lang);
    if (rate.length) return rate[0];
    const ns = parseNumbers(t).filter(ok);
    return ns.length ? ns[0] : null;
  }
  // English: "$2,000" is an amount even though 2000 looks like a year; bare numbers still skip years.
  const t = normalize(text.replace(SECTION_REFS, " "), "en");
  const unit = [...t.matchAll(WITH_UNIT_EN)].map((m) => Number(m[1] ?? m[2])).filter((n) => n >= 100 && !skip.has(n));
  if (unit.length) return unit[0];
  const rate = ratesIn(t, lang);
  if (rate.length) return rate[0];
  const ns = parseNumbers(t).filter(ok);
  return ns.length ? ns[0] : null;
}

const pickedLabel = (text: string) => {
  const m = [...text.matchAll(/\bV(\d{4})\b/g)];
  return m.length ? `V${m[m.length - 1][1]}` : null;
};

/** LOCATE quotes before answering: the value is what it states outside the quotation, never inside it. */
function locateValueOf(locateText: string, num: string | undefined, lang: Lang, rateOnly: boolean): number | null {
  // The closing "VERSION: Vnnnn" line is a label, not a value.
  const body = locateText.replace(/^\s*VERSION\s*:.*$/gim, "");
  if (lang === "fr") {
    // Take the value stated after its last quotation; if nothing follows, the answer stated before it.
    return body.includes("»")
      ? firstValue(body.split("»").pop()!, num, lang, rateOnly) ?? firstValue(body.split("«")[0], num, lang, rateOnly)
      : firstValue(body, num, lang, rateOnly);
  }
  const lines = body.split("\n");
  const q = lines.map((l, i) => (/^\W*QUOTE\s*:/i.test(l) ? i : -1)).filter((i) => i >= 0);
  if (!q.length) return firstValue(body, num, "en", rateOnly);
  const last = q[q.length - 1];
  return firstValue(lines.slice(last + 1).join("\n"), num, "en", rateOnly) ?? firstValue(lines.slice(0, q[0]).join("\n"), num, "en", rateOnly);
}

/** The deterministic part: given both readings and the version LOCATE named, decide what to show. */
export function decide(readText: string, locateText: string, picked: string | null, date: string, iso: Iso = "fr", question = "") {
  const c = corpus(iso);
  const v = picked ? c.versions[picked] : undefined;
  const body = picked ? checkText(picked, iso, date, question) : "";
  const nums = !picked ? new Set<number>() : ABOUT[iso].byYear ? new Set(amountsIn(body, textNumbers(iso))) : numbersIn(picked, iso);
  const rateOnly = asksRate(question);
  // A rate must be stated as a rate in the version: a bare "20" somewhere in the text does not confirm "20%".
  const rates = new Set(ratesIn(body, textNumbers(iso)));
  const stated = (n: number | null) => n !== null && (rateOnly || n < 100 ? rates.has(n) : nums.has(n));
  const readValue = firstValue(readText, v?.num, c.language, rateOnly);
  const locateValue = locateValueOf(locateText, v?.num, c.language, rateOnly);
  const sameArticle = !!picked && citesArticle(readText, picked, iso);
  const readOk = stated(readValue);
  const locateOk = stated(locateValue);
  // Yearly snapshots: the text must also be confirmed for the date itself (see staleOn).
  const st = picked ? staleOn(picked, date, iso) : { stale: false };
  const stale = !!picked && inForceOn(picked, date, iso) && st.stale;
  const versionInForce = !!picked && inForceOn(picked, date, iso) && !stale;
  let status: AsOfResult["status"] = "flagged";
  let answeredBy: AsOfResult["answeredBy"] = null;
  if (versionInForce && sameArticle && readOk) [status, answeredBy] = ["verified", "read"];
  else if (versionInForce && locateOk) [status, answeredBy] = ["verified", "locate"];
  // Flagged only because no edition confirms the date (every other check passed): the editions on both sides
  // may still state the same figures. The status stays "flagged".
  const by = stale ? (sameArticle && readOk ? "read" : locateOk ? "locate" : null) : null;
  const b = by && picked ? bracketOn(picked, date, iso) : null;
  const bracket: Bracket | undefined = status === "flagged" && b && by ? { ...b, by } : undefined;
  return {
    status, answeredBy, versionInForce, sameArticle, readOk, locateOk, readValue, locateValue,
    stale, neededEdition: st.needed, lastEdition: st.lastEdition, bracket,
  };
}

/** What the user sees: the verified reading with its source line, or both readings marked for checking. */
export function composeAnswer(d: ReturnType<typeof decide>, readText: string, locateText: string, picked: string | null, iso: Iso = "fr") {
  const c = corpus(iso);
  const T = textFor(iso);
  const v = picked ? c.versions[picked] : undefined;
  if (d.status !== "verified" && d.bracket && v && picked) {
    // Same figures before and after: the reading that passed the other checks, its source, and the caveat first.
    const source = T.source(v.num, v.code, v.debut, v.fin, picked, v.editions);
    return `${T.bracket(d.bracket.before, d.bracket.after)}\n\n${(d.bracket.by === "read" ? readText : locateText).trim()}\n\n${source}`;
  }
  if (d.status !== "verified") {
    const lead = d.stale && d.neededEdition && d.lastEdition ? T.stale(d.neededEdition, d.lastEdition) : T.unchecked;
    return `${lead}\n\n${T.reading(1)}${readText.trim()}\n\n${T.reading(2)}${locateText.trim()}`;
  }
  const source = v && picked ? T.source(v.num, v.code, v.debut, v.fin, picked, v.editions) : "";
  return `${(d.answeredBy === "read" ? readText : locateText).trim()}\n\n${source}`;
}

export async function askAsOf(input: AsOfInput): Promise<AsOfResult> {
  const iso = input.country ?? "fr";
  const c = corpus(iso);
  const T = textFor(iso);
  const { versions, bodies } = c;
  const q = (input.questionHasDate ? input.question : T.asOf(input.date) + input.question) + T.format;
  const user = historyPrefix(iso) + T.question + q;

  const opts = { retries: input.retries, cacheKey: cacheKey(iso), deadline: input.deadline };
  // Two reads of a corpus over ~2.7M tokens exceed SubQ's 5.5M tokens-per-minute limit together (the US: 2.76M each, 5.52M for the pair):
  // run them one after the other, LOCATE first. France (2.05M) keeps both in parallel, as measured.
  const big = user.length / 3.65 > 2_700_000;
  const [r, l0] = big
    ? await (async () => { const l = await chat(T.system, user + T.locate, opts); return [await chat(T.system, user, opts), l] as const; })()
    : await Promise.all([chat(T.system, user, opts), chat(T.system, user + T.locate, opts)]);
  let l: ChatResult = l0;
  let picked = pickedLabel(l0.text);
  let reasked = false;
  if (!l0.error && picked && versions[picked] && !inForceOn(picked, input.date, iso)) {
    const right = inForceVersionOf(versions[picked].cid, input.date, iso);
    if (right) {
      const note = T.reask(picked, input.date, header(right, iso));
      const l1 = await chat(T.system, user + T.locate + T.firstAnswer + l0.text + note, opts);
      if (!l1.error && l1.text.trim()) {
        l = l1;
        picked = right;
        reasked = true;
      }
    }
  }

  const d = decide(r.text, l.text, picked, input.date, iso, input.question);
  const v = picked ? versions[picked] : undefined;
  const answer = composeAnswer(d, r.text, l.text, picked, iso);

  const u = [r, l0, ...(reasked ? [l] : [])].map((x) => x.usage);
  return {
    country: iso,
    status: d.status,
    answer,
    answeredBy: d.answeredBy,
    version: v && picked
      ? { label: picked, article: v.num, code: v.code, from: v.debut, to: showEnd(v.fin, c.language), text: bodies[picked], editions: v.editions, url: v.url }
      : null,
    checks: {
      versionInForce: d.versionInForce, sameArticle: d.sameArticle,
      valueInVersion: { read: d.readOk, locate: d.locateOk }, stale: d.stale,
    },
    ...(d.bracket ? { bracket: d.bracket } : {}),
    read: { text: r.text, value: d.readValue, seconds: r.seconds, error: r.error },
    locate: { text: l.text, value: d.locateValue, seconds: l0.seconds + (reasked ? l.seconds : 0), error: l.error ?? l0.error, picked, reasked },
    usage: {
      promptTokens: u.reduce((s, x) => s + (x.prompt_tokens ?? 0), 0),
      cachedTokens: u.reduce((s, x) => s + (x.prompt_tokens_details?.cached_tokens ?? 0), 0),
      completionTokens: u.reduce((s, x) => s + (x.completion_tokens ?? 0), 0),
    },
  };
}
