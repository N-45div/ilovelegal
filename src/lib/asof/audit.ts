// Whole-code audit: one Savant read of every version of every US section (the same ~2.76M-token prefix as an
// ordinary question, so it is served from cache) lists every rule written to apply only for a limited period:
// sunsets ("before January 1, 2026") and temporary overrides ("taxable years beginning in 2021").
// A date filter answers "what did § 24 say on 1 March 2021"; it cannot find, across 29 sections and 30 editions,
// which rules were written to expire. Code then checks each finding against the text, with no model:
//   quoteInVersion   the quote is copied word for word from the version it names
//   versionOfSection that version belongs to the section named
//   periodInQuote    every year in the stated period is in the quote itself
// and works out, from the text alone, every version (so every edition) that prints the quote.
import { endpointFor, type ChatResult } from "./savant";
import { corpus, showEnd, type Iso } from "./corpus";
import { cacheKey, historyPrefix, SYSTEM_EN } from "./pipeline";
import { flat } from "./changes";

export type Finding = {
  section: string;
  label: string;
  applies: string;
  quote: string;
  effect: string;
  checks: { quoteInVersion: boolean; versionOfSection: boolean; periodInQuote: boolean };
  status: "verified" | "flagged";
  /** every version of the section that prints the quote, oldest first, and the editions they cover */
  printedIn: string[];
  editions: string;
  /** the sunset year stated in the period, if any (e.g. 2026 for "before January 1, 2026") */
  ends?: number;
};

export type AuditResult = {
  country: Iso;
  ranAt: string;
  versions: number;
  sections: number;
  findings: Finding[];
  /** a plain text search, for comparison: sections whose text says "after December 31, 2025" or "before January 1, 2026" */
  textSearch: { phrase: string; sections: string[] };
  seconds: number;
  usage: { promptTokens: number; cachedTokens: number; completionTokens: number };
  raw: string;
  error?: string;
};

export const AUDIT_TASK =
  "Task: audit the whole corpus above for rules written to apply only for a limited period: provisions that end " +
  "on a stated date (sunsets) and rules that apply only to certain years and override the ordinary rule while they " +
  "last (temporary rules), for example rules for taxable years beginning after December 31, 2017, and before " +
  "January 1, 2026, or rules only for taxable years beginning in 2021. Go through every section.\n\n" +
  "For each distinct rule, write exactly this block:\n" +
  "FINDING\nSECTION: the section number only, e.g. 24\n" +
  "VERSION: Vnnnn, the most recent version above that prints the rule\n" +
  "APPLIES: the period as the text states it\n" +
  'QUOTE: "the sentence copied word for word from that version that states the rule and its period"\n' +
  "EFFECT: one sentence in plain English: what the rule does while it applies, and what the text says happens after\n\n" +
  'Copy only text that is there word for word; you may shorten a long sentence with "…", but keep the words that ' +
  "state the period. One block per rule; do not repeat a rule for each edition that prints it. Write nothing but the blocks.";

/** Is the quote in the body word for word? Pieces cut with "…" must each be 12+ characters and appear in order. */
export function quotedInOrder(quote: string, body: string): boolean {
  const b = flat(body);
  const pieces = flat(quote).split(/\[?(?:…|\.\.\.)\]?/).map((p) => p.trim().replace(/^[,;:.\s]+|[,;:\s]+$/g, "")).filter(Boolean);
  if (!pieces.length || pieces.some((p) => p.length < 12)) return false;
  let at = 0;
  for (const p of pieces) {
    const i = b.indexOf(p, at);
    if (i < 0) return false;
    at = i + p.length;
  }
  return true;
}

const field = (block: string, name: string) =>
  block.match(new RegExp(`^\\s*${name}\\s*:\\s*([\\s\\S]*?)(?=^\\s*[A-Z]{4,}\\s*:|$(?![\\s\\S]))`, "m"))?.[1]?.trim() ?? "";
const unquote = (s: string) => s.replace(/^["“«]\s*|\s*["”»]$/g, "").trim();
const years = (s: string) => [...new Set(s.match(/\b(?:19|20)\d\d\b/g) ?? [])];

export function parseAudit(raw: string) {
  return raw
    .split(/^\s*FINDING\s*$/m)
    .slice(1)
    .map((b) => ({
      section: field(b, "SECTION").replace(/^§\s*/, "").split(/\s/)[0],
      label: field(b, "VERSION").match(/V\d{4}/)?.[0] ?? "",
      applies: field(b, "APPLIES"),
      quote: unquote(field(b, "QUOTE")),
      effect: field(b, "EFFECT"),
    }))
    .filter((f) => f.section && f.quote);
}

export function checkAudit(parsed: ReturnType<typeof parseAudit>, iso: Iso = "us"): Finding[] {
  const c = corpus(iso);
  const bySection = new Map<string, string[]>();
  for (const [l, v] of Object.entries(c.versions).sort((a, b) => a[1].debut.localeCompare(b[1].debut)))
    bySection.set(v.num, [...(bySection.get(v.num) ?? []), l]);
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of parsed) {
    const v = c.versions[f.label];
    const versionOfSection = !!v && v.num === f.section;
    const quoteInVersion = !!v && quotedInOrder(f.quote, c.bodies[f.label] ?? "");
    const ys = years(f.applies);
    const periodInQuote = ys.length > 0 && ys.every((y) => flat(f.quote).includes(y));
    const printedIn = (bySection.get(f.section) ?? []).filter((l) => quotedInOrder(f.quote, c.bodies[l] ?? ""));
    const first = printedIn.length ? c.versions[printedIn[0]] : undefined;
    const last = printedIn.length ? c.versions[printedIn[printedIn.length - 1]] : undefined;
    const editions = first && last
      ? `${(first.editions ?? first.debut.slice(0, 4)).split("–")[0]}–${(last.editions ?? showEnd(last.fin, "en")).split("–").pop()}`
      : "";
    const key = `${f.section}|${flat(f.quote).slice(0, 120)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // The end year, from the text only: "before January 1, 2026", or "shall not apply … after December 31, 2025".
    const before = f.applies.match(/before January 1, ((?:19|20)\d\d)/)?.[1] ?? f.quote.match(/before January 1, ((?:19|20)\d\d)/)?.[1];
    const after = f.quote.match(/(?:shall not apply|terminat\w*|cease\w*)[^.]*?after December 31, ((?:19|20)\d\d)/i)?.[1];
    const ends = before ?? (after ? String(Number(after) + 1) : undefined);
    const checks = { quoteInVersion, versionOfSection, periodInQuote };
    out.push({
      ...f, checks, printedIn, editions, ends: ends ? Number(ends) : undefined,
      status: quoteInVersion && versionOfSection && periodInQuote ? "verified" : "flagged",
    });
  }
  return out.sort((a, b) => Number(b.status === "verified") - Number(a.status === "verified") || a.section.localeCompare(b.section, "en", { numeric: true }));
}

export function textSearch(iso: Iso = "us") {
  const c = corpus(iso);
  const re = /after December 31, 2025|before January 1, 2026/;
  const sections = [...new Set(Object.entries(c.versions).filter(([l]) => re.test(c.bodies[l] ?? "")).map(([, v]) => v.num))];
  return { phrase: '"after December 31, 2025" or "before January 1, 2026"', sections: sections.sort((a, b) => a.localeCompare(b, "en", { numeric: true })) };
}

/** One long read, streamed so the connection never sits silent (a silent request was cut at 37 s and at 300 s). */
async function longChat(system: string, user: string, ep: ReturnType<typeof endpointFor>, cache: string, timeoutMs = 30 * 60_000): Promise<ChatResult> {
  const https = await import("node:https");
  const body = JSON.stringify({
    model: ep.model, max_tokens: 100000, stream: true, stream_options: { include_usage: true },
    // OpenRouter caps 1.5 at 32,768 output tokens, reasoning included: SAVANT_REASONING_EFFORT can leave room to answer.
    ...(process.env.SAVANT_REASONING_EFFORT ? { reasoning_effort: process.env.SAVANT_REASONING_EFFORT } : {}),
    ...(ep.route === "subq" ? { prompt_cache_key: cache } : {}),
    ...(ep.route === "openrouter" ? { usage: { include: true } } : {}),
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
  });
  const t = Date.now();
  return new Promise((resolve) => {
    const req = https.request(ep.url, {
      method: "POST", timeout: timeoutMs,
      headers: { Authorization: `Bearer ${ep.key}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "x-session-id": cache },
    }, (res) => {
      let buf = "", text = "", raw = "";
      let usage: ChatResult["usage"] = {};
      let finish = "";
      res.setEncoding("utf8");
      res.on("data", (d: string) => {
        raw += d.length < 2000 && raw.length < 2000 ? d : "";
        buf += d;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          const data = line.replace(/^data:\s*/, "").trim();
          if (!data || data === "[DONE]" || !line.startsWith("data:")) continue;
          try {
            const j = JSON.parse(data);
            text += j.choices?.[0]?.delta?.content ?? "";
            finish = j.choices?.[0]?.finish_reason ?? finish;
            if (j.usage) usage = j.usage;
          } catch { /* a partial or non-JSON line */ }
        }
      });
      res.on("end", () => {
        const seconds = (Date.now() - t) / 1000;
        if ((res.statusCode ?? 500) >= 400) return resolve({ text: "", usage: {}, seconds, error: `HTTP ${res.statusCode}: ${(raw + buf).slice(0, 400)}` });
        resolve({ text, usage, seconds, error: text ? undefined : `empty answer (finish: ${finish || "none"}, ${JSON.stringify(usage)}, ${Math.round(seconds)} s)` });
      });
      res.on("error", (e) => resolve({ text, usage, seconds: (Date.now() - t) / 1000, error: e.message }));
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", (e) => resolve({ text: "", usage: {}, seconds: (Date.now() - t) / 1000, error: e.message }));
    req.end(body);
  });
}

export async function auditSunsets(): Promise<AuditResult> {
  const iso: Iso = "us";
  const c = corpus(iso);
  // SubQ by default; SAVANT_ROUTE=openrouter (or gateway) sends the read there instead.
  const ep = endpointFor();
  if (!ep.key) throw new Error(`Set the key for the ${ep.route} route (SUBQ_API_KEY for SubQ)`);
  let r = await longChat(SYSTEM_EN, historyPrefix(iso) + AUDIT_TASK, ep, cacheKey(iso));
  // Rate limits (5.5M tokens a minute, 5M in flight) and dropped connections: wait and try again, up to ~16 minutes.
  for (let i = 0; i < 15 && r.error && /HTTP 429|ECONNRESET|socket hang up/.test(r.error); i++) {
    console.warn(`[audit] ${r.error.slice(0, 120)}; trying again in 65 s`);
    await new Promise((ok) => setTimeout(ok, 65_000));
    r = await longChat(SYSTEM_EN, historyPrefix(iso) + AUDIT_TASK, ep, cacheKey(iso));
  }
  return {
    country: iso,
    ranAt: new Date().toISOString(),
    versions: Object.keys(c.versions).length,
    sections: new Set(Object.values(c.versions).map((v) => v.num)).size,
    findings: checkAudit(parseAudit(r.text), iso),
    textSearch: textSearch(iso),
    seconds: r.seconds,
    usage: {
      promptTokens: r.usage.prompt_tokens ?? 0,
      cachedTokens: r.usage.prompt_tokens_details?.cached_tokens ?? 0,
      completionTokens: r.usage.completion_tokens ?? 0,
    },
    raw: r.text,
    error: r.error,
  };
}
