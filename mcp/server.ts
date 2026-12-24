#!/usr/bin/env -S npx tsx
// MCP server for ilovelegal.dev: lets a coding agent (Claude Code, Grok Build, any MCP client) ask tax law as it stood
// on a date, compare two dates of one article, and ask any other country live. It calls the site's public API,
// so it needs no keys; set ILOVELEGAL_URL to point it at a local `npm run dev` instead.
//   claude mcp add ilovelegal -- npx tsx /path/to/ilovelegal/mcp/server.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = (process.env.ILOVELEGAL_URL || "https://ilovelegal.dev").replace(/\/$/, "");
const NOTICE = "AI-generated (SubQ Savant), checked in code against the official text. Not legal or tax advice.";
const countryCode = z.enum(["fr", "us", "nl", "ch", "au"]).describe("fr France, us United States, nl Netherlands, ch Switzerland, au Australia");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");

type Content = { content: { type: "text"; text: string }[]; isError?: boolean };
const reply = (data: unknown): Content => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (text: string): Content => ({ content: [{ type: "text", text }], isError: true });

// The site's routes may take up to 300 s (two whole-corpus reads); give them a little more.
const TIMEOUT = 320_000;
const send = (path: string, body: unknown) =>
  fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT) });
async function post(path: string, body: unknown) {
  const res = await send(path, body);
  return { res, json: res.headers.get("content-type")?.includes("json") ? await res.json() : null };
}
const excerpt = (s: string | undefined, n = 600) => (s && s.length > n ? s.slice(0, n) + " …" : s);
// The live agent takes the US statutes path only for this exact name.
const US = /^(?:us|usa|u\.s\.a?\.?|united states(?: of america)?|america)$/i;

const server = new McpServer({ name: "ilovelegal", version: "0.1.0" });

server.registerTool(
  "list_articles",
  {
    title: "List the articles with a dated history",
    description: "Articles (France: Code général des impôts) or sections (US: 26 U.S.C.; also the Netherlands, Switzerland and Australia) in the corpus, with how many versions each has and the dates they span. Use the cid with what_changed.",
    inputSchema: { country: countryCode },
  },
  async ({ country }) => {
    const res = await fetch(`${BASE}/api/catalog?country=${country}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return fail(`catalog: HTTP ${res.status}`);
    const c = await res.json();
    return reply({
      law: c.law, source: c.source?.publisher,
      articles: c.articles.map((a: { cid: string; num: string; versions: { label: string; from: string; to: string }[] }) => ({
        cid: a.cid, num: a.num, versions: a.versions.length,
        first: a.versions[0]?.from, last: a.versions[a.versions.length - 1]?.to,
      })),
    });
  },
);

server.registerTool(
  "ask_law_as_of",
  {
    title: "Ask tax law as it stood on a date",
    description: "France (CGI, since 1950), US (26 U.S.C., editions 1994–2024), Netherlands (since 2002), Switzerland (since 2021) or Australia (since 2005). Savant reads every version of every article, then code checks that the version it names was in force on the date and that the answer's value is in that version's text. 'verified' means those checks passed, not that the answer is legal advice; 'flagged' answers show both readings for a human. A 'flagged' answer with 'bracket' set ({ before, after }) passed every check but the date: the US editions of the years before and after state the same amounts, but nothing confirms the exact date, so it is not verified; its answer says so first. Up to a few minutes when not cached.",
    inputSchema: {
      country: countryCode,
      date,
      question: z.string().min(8).max(1000).describe("Ask in French for France and Switzerland, in English for the others"),
    },
  },
  async ({ country, date, question }) => {
    const { res, json } = await post("/api/ask", { country, date, question });
    if (!res.ok || !json) return fail(json?.error ?? `ask: HTTP ${res.status}`);
    const r = json.result;
    const v = r.version;
    return reply({
      status: r.status, answer: r.answer, checks: r.checks,
      bracket: r.bracket && { before: r.bracket.before, after: r.bracket.after, afterLabel: r.bracket.afterLabel },
      version: v && { label: v.label, section: v.article, code: v.code, from: v.from, to: v.to, editions: v.editions, url: v.url, excerpt: excerpt(v.text) },
      fullText: v && `${BASE}/api/version?country=${country}&label=${v.label}`,
      source: json.source === "recorded" ? `saved answer (recorded for ${json.recordedFor})` : "live",
      notice: NOTICE,
    });
  },
);

server.registerTool(
  "what_changed",
  {
    title: "What changed in an article between two dates",
    description: "A checked comparison of one article between two dates: the changes Savant finds, each with quotes that code checks are copied from the versions named ('confirmed'). It may miss a change; 'uncovered' lists version steps no change accounts for. Get cid from list_articles.",
    inputSchema: { country: countryCode, cid: z.string().min(1), from: date, to: date },
  },
  async ({ country, cid, from, to }) => {
    if (from >= to) return fail("from must be before to");
    const { res, json } = await post("/api/changes", { country, cid, from, to });
    if (!res.ok || !json) return fail(json?.error ?? `changes: HTTP ${res.status}`);
    const r = json.result ?? json;
    return reply({
      article: r.article, start: r.start, end: r.end, versionsInRange: r.versionsInRange, changes: r.changes, uncovered: r.uncovered,
      source: json.source === "recorded" ? "saved comparison" : "live", notice: NOTICE,
    });
  },
);

server.registerTool(
  "audit_sunsets",
  {
    title: "US rules written to run out (whole-corpus audit)",
    description: "The saved result of one Savant read of all 444 versions of 29 US sections (1994–2024 editions): every rule it found that applies only for a limited period, each with a quote that code checked is in the version named and the editions that print it. What was scheduled under the 2024 edition, not what Congress did later. The list may be incomplete.",
    inputSchema: {},
  },
  async () => {
    const res = await fetch(`${BASE}/api/audit`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return fail(`audit: HTTP ${res.status}`);
    const a = await res.json();
    return reply({ ranAt: a.ranAt, versions: a.versions, sections: a.sections, usage: a.usage, findings: a.findings, notice: NOTICE });
  },
);

server.registerTool(
  "ask_live_country",
  {
    title: "Ask any country's tax law, live",
    description: "For countries without a dated corpus: an agent with Monid tools searches for the source, fetches the whole text, Savant reads all of it and quotes it, and code checks the quote is in the fetched text and the source's domain looks official. Today's text only (US: pass asOf for the statute text after the 2024 edition). Rate-limited; answers cached for six hours.",
    inputSchema: {
      country: z.string().min(2).max(80).describe("Country name in English, e.g. Germany"),
      question: z.string().min(8).max(500),
      asOf: date.optional().describe("US only"),
    },
  },
  async ({ country, question, asOf }) => {
    const name = US.test(country.trim()) ? "United States of America" : country.trim();
    if (asOf && name !== "United States of America") return fail("asOf is supported for the United States only");
    const res = await send("/api/live", { country: name, question, asOf });
    if (!res.ok) return fail(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `live: HTTP ${res.status}`);
    const steps: string[] = [];
    for (const line of (await res.text()).split("\n").filter((l) => l.trim())) {
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (e.type === "step" && e.step.state !== "running") steps.push(`${e.step.kind}: ${e.step.text}`);
      if (e.type === "error") return fail(e.message);
      if (e.type === "result") {
        const r = e.result;
        return reply({
          status: r.status, answer: r.answer, quote: r.quote, asWritten: r.asWritten, inForceSince: r.inForceSince,
          source: r.source, checks: r.checks, steps, tools: r.tools, costUsd: r.costUsd, cached: !!r.cached, notice: NOTICE,
        });
      }
    }
    return fail("live: the stream ended without a result");
  },
);

await server.connect(new StdioServerTransport());
