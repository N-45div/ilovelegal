// The live agent for countries without a dated corpus (and for US dates after the last Code edition).
// Tools, all through Monid: discover → find the official text (web search, or the US statutes index) → fetch it
// (page to Markdown, or the statute body as of a date) → Savant reads the whole text → code checks the answer.
// It reads today's text (or, for the US, the text as of a date), not a history of dated versions: the UI says so.

import { chat, MODEL, type Route } from "../asof/savant";
import { discover, runTool, type ToolCall } from "./monid";

export type StepKind = "discover" | "find" | "fetch" | "read" | "check";
export type Step = { kind: StepKind; state: "running" | "done" | "failed"; text: string; tool?: string; costUsd?: number; ms?: number };

export type LiveResult = {
  country: string;
  question: string;
  asOf: string | null;
  /** US Code: the date the fetched text took effect (the latest amendment), when the statutes index knows it. */
  inForceSince: string | null;
  status: "verified" | "flagged" | "not_found";
  answer: string;
  quote: string;
  source: { url: string; title: string; domain: string; official: boolean; fetchedAt: string; chars: number };
  checks: { quoteInText: boolean; numberInQuote: boolean; officialSource: boolean };
  /** The figure as the law writes it, when that is in words ("quinze por cento"). */
  asWritten: string | null;
  tools: ToolCall[];
  costUsd: number;
  savant: { promptTokens: number; seconds: number; model?: string; cachedTokens?: number; completionTokens?: number; costUsd?: number };
  /** Served from the route's cache: no tool was called again. */
  cached?: boolean;
};

export type LiveEvent = { type: "step"; step: Step } | { type: "result"; result: LiveResult } | { type: "error"; message: string; detail?: string };

// Government and official legal databases: a source on one of these counts as official.
// Official: a government suffix (legislation.gov.uk, e-gov.go.jp, planalto.gov.br, fedlex.admin.ch, a US .gov) or a
// known official publisher of law. Only the end of the hostname counts, so "tax.example.com" is not official.
const GOV_SUFFIX = /(?:^|\.)(?:gov|gouv|gob|govt|gv|go|gc|nic|fgov|admin|bund)\.[a-z]{2}$|(?:^|\.)gov$/i;
const OFFICIAL_SITES = [
  "gesetze-im-internet.de", "elster.de", "europa.eu", "parliament.uk", "boe.es", "normattiva.it", "lovdata.no", "finlex.fi",
  "retsinformation.dk", "riksdagen.se", "riigiteataja.ee", "overheid.nl", "irishstatutebook.ie", "revenue.ie", "dre.pt",
  "diariodarepublica.pt", "sii.cl", "canada.ca",
];
const domainOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
export const isOfficial = (url: string) => {
  const h = domainOf(url);
  return !!h && (GOV_SUFFIX.test(h) || OFFICIAL_SITES.some((d) => h === d || h.endsWith(`.${d}`)));
};

// Compared without whitespace or Markdown marks: line breaks and spacing differ between a page and a quote of it
// (Japanese and Chinese text has no spaces at all), while every other character must match.
/** Text as the quote check compares it: no markup, quotes or spaces, lower case. */
export const norm = (s: string) => s.normalize("NFKC").replace(/[*_`#>|\\]/g, "").replace(/[‘’“”«»"']/g, "").replace(/\s+/g, "").toLowerCase();

// Kanji numerals in rates ("百分の七・八" = 7.8%), so the figure check can read Japanese and Chinese law.
const KANJI: Record<string, number> = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function kanjiNumber(k: string): string {
  const [int, frac = ""] = k.split("・");
  let n = 0, cur = 0;
  for (const ch of int) {
    if (ch === "十") { n += (cur || 1) * 10; cur = 0; } else if (ch in KANJI) cur = cur * 10 + KANJI[ch];
  }
  n += cur;
  const f = [...frac].map((ch) => KANJI[ch] ?? "").join("");
  return f ? `${n}.${f}` : String(n);
}
const arabic = (s: string) => s.replace(/(?:百分の|百分之)([〇零一二三四五六七八九十・]+)/g, (_, k: string) => `${kanjiNumber(k)}%`);

/** Figures as digit strings: "$2,200" and "2 200 €" both give "2200". */
export const figures = (s: string) => (arabic(s).match(/\d[\d\s.,  ]*\d|\d/g) ?? []).map((n) => n.replace(/[\s.,  ]/g, "")).filter((n) => n.length >= 2 && !/^(19|20)\d\d$/.test(n));

const STOP = new Set("what is the was are of in on a an to for how much many does do did it its this that per as at by from with and or today now current currently which who when law laws rule".split(" "));
const keywords = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w && !STOP.has(w)).slice(0, 6).join(" ");

type SearchOut = { results?: { url: string; title?: string; excerpts?: string[] }[] };
// Pages are fetched with links kept so that link text stays apart from the words around it; links are then
// reduced to their text, and legislation.gov.uk's amendment markers ([F3](…)) are dropped, so "[F3](…)20 per cent"
// reads "20 per cent" and not "F320 per cent".
const unlink = (md: string) => md
  .replace(/\[(?:[FCMEXIP]\d{1,4})\]\((?:[^()]|\([^)]*\))*\)/g, "")
  .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1");

type ScrapeOut = { markdown?: string; metadata?: { title?: string; finalUrl?: string }; content_status?: string };
type StatuteHit = { actId: string; citation: string; title?: string };
type StatuteBody = { plain?: string; content?: string; sourceUrl?: string; available?: boolean; asOf?: { currentVersionEffective?: string | null; isBounded?: boolean } };

const MAX_CHARS = 2_500_000; // about 700k tokens: Savant reads the whole act, not snippets

/** The official text one run fetched: another run can read the same text (a model comparison) without fetching it again. */
export type Fetched = { text: string; url: string; title: string; statutes: boolean; inForceSince: string | null };

export async function* liveAnswer(input: {
  country: string; question: string; asOf?: string; deadline?: number;
  /** A SubQ model id for the read (subq-savant-1.5); otherwise the site's model. */
  model?: string;
  /** Read this text instead of finding and fetching one (no tool is called). */
  prefetched?: Fetched;
  /** Called with the text once it is fetched. */
  onFetched?: (f: Fetched) => void;
  /** Where the read goes (a benchmark sends each model through its own route), and its temperature (null: none). */
  route?: Route;
  temperature?: number | null;
}): AsyncGenerator<LiveEvent> {
  const { country, question, deadline } = input;
  const us = country === "United States of America";
  const tools: ToolCall[] = [];
  const step = (s: Step): LiveEvent => ({ type: "step", step: s });
  const done = (kind: StepKind, text: string, call?: ToolCall): LiveEvent =>
    step({ kind, state: call && !call.ok ? "failed" : "done", text, tool: call && `${call.provider} ${call.endpoint}`, costUsd: call?.costUsd, ms: call?.ms });

  let statutes = false;
  let text = "", url = "", title = "";
  let inForceSince: string | null = null;
  if (input.prefetched) {
    ({ text, url, title, statutes, inForceSince } = input.prefetched);
    yield done("fetch", `${text.length.toLocaleString("en-US")} characters, fetched by an earlier run`);
  } else {
    // 1. Discover: ask Monid which tools it has for official legal text in this country.
    yield step({ kind: "discover", state: "running", text: "Asking Monid which tools can reach the official text" });
    try {
      const found = await discover(us ? "official US statute text by section as of a date" : `official legislation text ${country}`, 5);
      statutes = us && found.some((t) => t.provider === "vaquill");
      yield done("discover", `${found.length} tools found${statutes ? " · US statutes index available" : " · using web search and page fetch"}`);
    } catch {
      yield done("discover", "Discovery unavailable · using web search and page fetch");
    }

    // 2 and 3. Find the official text and fetch all of it.
    if (statutes) {
      yield step({ kind: "find", state: "running", text: "Searching the US Code for the section" });
      const s = await runTool<{ results?: StatuteHit[] }>("vaquill", "/us/statutes/search", { body: { query: question, corpusType: "USC", limit: 3 } }, "find the section", deadline);
      tools.push(s.call);
      const hit = s.output?.results?.[0];
      yield done("find", hit ? `${hit.citation}${hit.title ? ` · ${hit.title}` : ""}` : "No section found", s.call);
      if (hit) {
        const when = input.asOf ?? new Date().toISOString().slice(0, 10);
        yield step({ kind: "fetch", state: "running", text: `Fetching the official text as of ${when}` });
        const body = (asOf?: string) => runTool<StatuteBody>("vaquill", "/us/statutes/section/{act_id}/body",
          { pathParams: { act_id: hit.actId }, queryParams: { format: "operative", ...(asOf ? { asOf } : {}) } }, "fetch the text", deadline);
        let b = await body(when);
        tools.push(b.call);
        let later = false;
        const effective = b.output?.asOf?.currentVersionEffective ?? null;
        // The index may hold only a text that took effect after the date asked (a later amendment): then the agent
        // fetches that current text and says so, instead of serving it as the law on the date asked.
        if (b.output?.available === false && b.output.asOf?.currentVersionEffective) {
          yield done("fetch", `No text held for ${when}: the current text took effect ${b.output.asOf.currentVersionEffective}`, b.call);
          yield step({ kind: "fetch", state: "running", text: "Fetching the current text instead" });
          b = await body();
          tools.push(b.call);
          later = true;
        }
        text = b.output?.content || b.output?.plain || "";
        inForceSince = b.output?.asOf?.currentVersionEffective ?? effective;
        url = b.output?.sourceUrl ?? `https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title26-section${hit.citation.match(/§\s*(\w+)/)?.[1] ?? ""}`;
        title = later ? `${hit.citation}, current text` : `${hit.citation} as of ${when}`;
        yield done("fetch", text ? `${text.length.toLocaleString("en-US")} characters${inForceSince ? ` · in force since ${inForceSince}${later ? `, after ${when}` : ""}` : ""}` : "The text could not be fetched", b.call);
      }
    } else {
      yield step({ kind: "find", state: "running", text: `Searching for ${country}'s official legal text` });
      const objective = `The official, current legislation text of ${country} (from its government's legal database, in its official language) that states the answer to: ${question}`;
      const s = await runTool<SearchOut>("parallel", "/search", { body: { objective, search_queries: [`${country} ${keywords(question)} law`, `${country} official legislation ${keywords(question)}`], mode: "fast", max_chars_total: 3000 } }, "find the official text", deadline);
      tools.push(s.call);
      const results = s.output?.results ?? [];
      const pick = results.find((r) => isOfficial(r.url)) ?? results[0];
      yield done("find", pick ? `${domainOf(pick.url)}${isOfficial(pick.url) ? " · official source" : " · not an official domain"}` : "Nothing found", s.call);
      if (pick) {
        yield step({ kind: "fetch", state: "running", text: `Fetching the whole page from ${domainOf(pick.url)}` });
        const f = await runTool<ScrapeOut>("context.dev", "/web/scrape/markdown", { queryParams: { url: pick.url, includeLinks: true } }, "fetch the page", deadline);
        tools.push(f.call);
        text = unlink(f.output?.markdown ?? "");
        url = f.output?.metadata?.finalUrl ?? pick.url;
        title = f.output?.metadata?.title ?? pick.title ?? domainOf(url);
        yield done("fetch", text ? `${text.length.toLocaleString("en-US")} characters of law text` : "The page could not be fetched", f.call);
      }
    }
  }
  const costUsd = () => tools.reduce((a, t) => a + t.costUsd, 0);
  if (!text) { yield { type: "error", message: "No official text could be fetched for this question." }; return; }
  text = text.slice(0, MAX_CHARS);
  input.onFetched?.({ text, url, title, statutes, inForceSince });

  // 4. Savant reads the whole fetched text.
  yield step({ kind: "read", state: "running", text: `Savant reads all ${text.length.toLocaleString("en-US")} characters` });
  const system = [
    `You answer a question about the law of ${country} using only the document below, fetched today from ${url}.`,
    "Reply in the language of the question. Use exactly this format and nothing else:",
    "ANSWER: <one or two sentences, giving the figure or rule>",
    "QUOTE: <one verbatim excerpt of the document, at most 300 characters, copied character for character, that states it>",
    "AS WRITTEN: <the figure exactly as the quote writes it, in digits or words, e.g. 20 per cent, quinze por cento, 百分の七・八>",
    "If the document does not answer the question, reply exactly: ANSWER: NOT_FOUND",
  ].join("\n");
  const r = await chat(system, `DOCUMENT (${title}):\n${text}\n\nQUESTION: ${question}`, { maxTokens: 16000, retries: 1, cacheKey: `live:${url}`, deadline, model: input.model, route: input.route, temperature: input.temperature });
  const answer = r.text.match(/ANSWER:\s*([\s\S]*?)(?:\n\s*QUOTE:|$)/)?.[1]?.trim() ?? "";
  const quote = (r.text.match(/QUOTE:\s*([\s\S]*?)(?:\n\s*AS WRITTEN:|$)/)?.[1] ?? "").trim().replace(/^["“«]\s*|\s*["”»]$/g, "");
  const asWritten = (r.text.match(/AS WRITTEN:\s*(.+)/)?.[1] ?? "").trim().replace(/^["“«]\s*|\s*["”»]$/g, "");
  yield step({ kind: "read", state: r.error ? "failed" : "done", text: r.error ? "Savant could not read it in time" : `Read in ${Math.round(r.seconds)} s`, ms: Math.round(r.seconds * 1000) });
  if (r.error || !answer) { yield { type: "error", message: "Savant could not answer in time. Try again in a minute.", detail: r.error || "empty answer" }; return; }

  // 5. Checks in code, no model: the quote is in the fetched text, the answer's figure is in the quote, the source is official.
  yield step({ kind: "check", state: "running", text: "Checking the answer against the fetched text" });
  const notFound = /NOT_FOUND/.test(answer);
  const quoteInText = !!quote && quote.length >= 12 && norm(text).includes(norm(quote));
  const nums = figures(answer);
  // The answer's figure is in the quote in digits; or, where the law writes it in words, that wording is in the quote
  // (the card shows the wording, so the reader sees the conversion).
  const inWords = !!asWritten && figures(asWritten).length === 0 && norm(quote).includes(norm(asWritten));
  const numberInQuote = nums.length === 0 || nums.some((n) => figures(quote).includes(n)) || inWords;
  const officialSource = statutes || isOfficial(url);
  const status = notFound ? "not_found" : quoteInText && numberInQuote && officialSource ? "verified" : "flagged";
  yield done("check", status === "verified" ? "Quote found in the official text · figure matches" : status === "not_found" ? "The text does not answer this" : [!quoteInText && "quote not found in the text", !numberInQuote && "figure not in the quote", !officialSource && "not an official domain"].filter(Boolean).join(" · "));

  yield {
    type: "result",
    result: {
      country, question, asOf: statutes ? input.asOf ?? null : null, inForceSince, status, answer: notFound ? "" : answer, quote,
      source: { url, title, domain: domainOf(url), official: officialSource, fetchedAt: new Date().toISOString(), chars: text.length },
      checks: { quoteInText, numberInQuote, officialSource }, asWritten: inWords ? asWritten : null, tools, costUsd: costUsd(),
      savant: { promptTokens: r.usage.prompt_tokens ?? 0, seconds: r.seconds, model: input.model ?? MODEL,
        cachedTokens: r.usage.prompt_tokens_details?.cached_tokens ?? 0, completionTokens: r.usage.completion_tokens ?? 0, costUsd: r.usage.cost },
    },
  };
}
