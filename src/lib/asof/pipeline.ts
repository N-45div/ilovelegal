// AsOf: ask French tax law as it stood on any date.
//
// Two Savant calls share one ~2.05M-token prefix (every version of every article in the corpus), so the
// second call is served from the prompt cache:
//   READ    the question at the end of the full history; Savant answers directly.
//   LOCATE  same prefix + "name the version in force on that date, quote the sentence, answer", ending in
//           "VERSION: Vnnnn". If the named version was not in force on the date, one re-ask names the
//           version of that article that was (a deterministic lookup, no gold data).
// Then deterministic checks decide what the user sees:
//   verified  the answer's value is in the version LOCATE named, that version was in force on the date,
//             and it is the article the answer cites
//   flagged   anything else; both readings are shown for a human to check
// Measured on FiscalQA Pro's dated questions and our held-out sets: see eval/README.md.
import { chat, type ChatResult } from "./savant";
import { corpus, header, citesArticle, inForceOn, inForceVersionOf, numbersIn, showEnd } from "./corpus";
import { normalize, parseNumbers } from "./numbers";

// FiscalQA Pro's system prompt, verbatim, plus one format line used in every measured run.
export const SYSTEM =
  "Tu es un assistant juridique fiscal. Réponds de façon précise et concise à la question, en citant l'article " +
  "applicable et la valeur chiffrée exacte. Si un extrait de texte légal est fourni, fonde ta réponse dessus.";
const FORMAT = "\n\nForme de la réponse : écris les nombres en chiffres et cite l'article sous la forme « article 156 CGI ».";
const LOCATE =
  "\n\nMéthode : (1) identifie l'article visé ; (2) parmi ses versions ci-dessus, choisis celle dont la période " +
  "de vigueur contient la date de la question ; (3) recopie mot pour mot la phrase de cette version qui contient " +
  "la valeur ; (4) donne la réponse. Termine par une ligne seule : VERSION: Vnnnn";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const frDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${y}`;
};

let prefix: string | null = null;
export function historyPrefix() {
  prefix ??=
    "Voici toutes les versions successives des articles concernés du Code général des impôts et de ses annexes, " +
    'chacune avec sa période de vigueur :\n"""\n' + corpus().history + '\n"""\n\n';
  return prefix;
}

export type AsOfInput = {
  question: string;
  date: string; // YYYY-MM-DD
  /** true when the question text already says "d'après le texte en vigueur au …" (benchmark questions) */
  questionHasDate?: boolean;
  /** retries per Savant call; the web app keeps this low to fit a request, evals set it high */
  retries?: number;
};

export type Reading = { text: string; value: number | null; seconds: number; error?: string };
export type AsOfResult = {
  status: "verified" | "flagged";
  answer: string; // what to show; verified answers end with the source line
  answeredBy: "read" | "locate" | null;
  version: { label: string; article: string; code: string; from: string; to: string; text: string } | null;
  checks: { versionInForce: boolean; sameArticle: boolean; valueInVersion: { read: boolean; locate: boolean } };
  read: Reading;
  locate: Reading & { picked: string | null; reasked: boolean };
  usage: { promptTokens: number; cachedTokens: number; completionTokens: number };
};

/** First stated amount: >= 100, not a year, not the article's own number. Null if none. */
// "article 1466 A", "articles 1464 A, 1464 F et 1465", "art. L. 136-1": references, never the answer's value.
const SUFFIX = String.raw`(?:[\s-]*(?:[A-Z]{1,2}\b|bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies|undecies|duodecies))*`;
const REF = String.raw`(?:[LRD]\.?\s*)?\d+(?:-\d+)*` + SUFFIX;
const ARTICLE_REFS = new RegExp(String.raw`\b(?:[Aa]rticles?|[Aa]rt\.)\s+` + REF + String.raw`(?:\s*(?:,|et|ou|à)\s*` + REF + ")*", "g");

// An amount with its unit ("6 140 €", "200.000 F", "75 %") is the answer; "350 kilovolts" is context.
const WITH_UNIT = /(\d+(?:\.\d+)?)\s*(?:€|euros?\b|eur\b|f\b|francs?\b|%)/g;

export function firstValue(text: string, articleNum?: string): number | null {
  const skip = new Set(parseNumbers(normalize(articleNum ?? "")));
  const ok = (n: number) => n >= 100 && !(n >= 1900 && n <= 2030) && !skip.has(n);
  const t = normalize(text.replace(ARTICLE_REFS, " "));
  const unit = [...t.matchAll(WITH_UNIT)].map((m) => Number(m[1])).filter(ok);
  if (unit.length) return unit[0];
  const ns = parseNumbers(t).filter(ok);
  return ns.length ? ns[0] : null;
}

const pickedLabel = (text: string) => {
  const m = [...text.matchAll(/\bV(\d{4})\b/g)];
  return m.length ? `V${m[m.length - 1][1]}` : null;
};

/** The deterministic part: given both readings and the version LOCATE named, decide what to show. */
export function decide(readText: string, locateText: string, picked: string | null, date: string) {
  const v = picked ? corpus().versions[picked] : undefined;
  const nums = picked ? numbersIn(picked) : new Set<number>();
  const readValue = firstValue(readText, v?.num);
  // LOCATE quotes the text before answering: take the value stated after its last quotation.
  // If nothing follows the quotation, take the answer stated before it; never a number from inside the quote,
  // which may hold neighbouring amounts. The closing "VERSION: Vnnnn" line is a label, not a value.
  const body = locateText.replace(/^\s*VERSION\s*:.*$/gim, "");
  const locateValue = body.includes("»")
    ? firstValue(body.split("»").pop()!, v?.num) ?? firstValue(body.split("«")[0], v?.num)
    : firstValue(body, v?.num);
  const versionInForce = !!picked && inForceOn(picked, date);
  const sameArticle = !!picked && citesArticle(readText, picked);
  const readOk = readValue !== null && nums.has(readValue);
  const locateOk = locateValue !== null && nums.has(locateValue);
  let status: AsOfResult["status"] = "flagged";
  let answeredBy: AsOfResult["answeredBy"] = null;
  if (versionInForce && sameArticle && readOk) [status, answeredBy] = ["verified", "read"];
  else if (versionInForce && locateOk) [status, answeredBy] = ["verified", "locate"];
  return { status, answeredBy, versionInForce, sameArticle, readOk, locateOk, readValue, locateValue };
}

/** What the user sees: the verified reading with its source line, or both readings marked "À vérifier". */
export function composeAnswer(d: ReturnType<typeof decide>, readText: string, locateText: string, picked: string | null) {
  const v = picked ? corpus().versions[picked] : undefined;
  if (d.status !== "verified")
    return `À vérifier : les deux lectures ne concordent pas avec une version en vigueur à cette date.\n\n` +
      `Lecture 1 : ${readText.trim()}\n\nLecture 2 : ${locateText.trim()}`;
  const source = v ? `Source : article ${v.num} ${v.code}, version en vigueur du ${v.debut} au ${showEnd(v.fin)} [${picked}].` : "";
  return `${(d.answeredBy === "read" ? readText : locateText).trim()}\n\n${source}`;
}

export async function askAsOf(input: AsOfInput): Promise<AsOfResult> {
  const { versions, bodies } = corpus();
  const q = (input.questionHasDate ? input.question : `D'après le texte en vigueur au ${frDate(input.date)}, ${input.question}`) + FORMAT;
  const user = historyPrefix() + "Question : " + q;

  const opts = { retries: input.retries };
  const [r, l0] = await Promise.all([chat(SYSTEM, user, opts), chat(SYSTEM, user + LOCATE, opts)]);
  let l: ChatResult = l0;
  let picked = pickedLabel(l0.text);
  let reasked = false;
  if (!l0.error && picked && versions[picked] && !inForceOn(picked, input.date)) {
    const right = inForceVersionOf(versions[picked].cid, input.date);
    if (right) {
      const note =
        `\n\nVérification de date : la version ${picked} n'était pas en vigueur au ${input.date}. ` +
        `Version de cet article en vigueur à cette date : ${header(right)}. Reprends la méthode avec cette version.`;
      const l1 = await chat(SYSTEM, user + LOCATE + "\n\n--- Ta première réponse ---\n" + l0.text + note, opts);
      if (!l1.error && l1.text.trim()) {
        l = l1;
        picked = right;
        reasked = true;
      }
    }
  }

  const d = decide(r.text, l.text, picked, input.date);
  const { status, answeredBy, versionInForce, sameArticle, readOk, locateOk, readValue, locateValue } = d;
  const v = picked ? versions[picked] : undefined;

  const answer = composeAnswer(d, r.text, l.text, picked);

  const u = [r, l0, ...(reasked ? [l] : [])].map((x) => x.usage);
  return {
    status,
    answer,
    answeredBy,
    version: v && picked ? { label: picked, article: v.num, code: v.code, from: v.debut, to: showEnd(v.fin), text: bodies[picked] } : null,
    checks: { versionInForce, sameArticle, valueInVersion: { read: readOk, locate: locateOk } },
    read: { text: r.text, value: readValue, seconds: r.seconds, error: r.error },
    locate: { text: l.text, value: locateValue, seconds: l0.seconds + (reasked ? l.seconds : 0), error: l.error ?? l0.error, picked, reasked },
    usage: {
      promptTokens: u.reduce((s, x) => s + (x.prompt_tokens ?? 0), 0),
      cachedTokens: u.reduce((s, x) => s + (x.prompt_tokens_details?.cached_tokens ?? 0), 0),
      completionTokens: u.reduce((s, x) => s + (x.completion_tokens ?? 0), 0),
    },
  };
}
