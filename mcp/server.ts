#!/usr/bin/env -S npx tsx
// MCP server for ilovelegal.dev: lets a coding agent (Claude Code, Cursor, any MCP client) ask tax law as it stood
// on a date, compare two dates of one article, and ask any other country live. It calls the site's public API,
// so it needs no keys; set ILOVELEGAL_URL to point it at a local `npm run dev` instead.
//   claude mcp add ilovelegal -- npx tsx /path/to/ilovelegal/mcp/server.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = (process.env.ILOVELEGAL_URL || "https://ilovelegal.dev").replace(/\/$/, "");
const NOTICE = "AI-generated (SubQ Savant), checked in code against the official text. Not legal or tax advice.";
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");

type Content = { content: { type: "text"; text: string }[]; isError?: boolean };
const reply = (data: unknown): Content => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (text: string): Content => ({ content: [{ type: "text", text }], isError: true });

async function post(path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { res, json: res.headers.get("content-type")?.includes("json") ? await res.json() : null };
}

const server = new McpServer({ name: "ilovelegal", version: "0.1.0" });

server.registerTool(
  "list_articles",
  {
    title: "List the articles with a dated history",
    description: "Articles (France: Code général des impôts) or sections (US: 26 U.S.C.) whose every version is in the corpus, with each version's label and dates. Use the cid with what_changed.",
    inputSchema: { country: z.enum(["fr", "us"]) },
  },
  async ({ country }) => {
    const res = await fetch(`${BASE}/api/catalog?country=${country}`);
    if (!res.ok) return fail(`catalog: HTTP ${res.status}`);
    const c = await res.json();
    return reply({
      law: c.law, source: c.source?.publisher,
      articles: c.articles.map((a: { cid: string; num: string; title?: string; versions: { label: string; from: string; to: string }[] }) => ({
        cid: a.cid, num: a.num, title: a.title, versions: a.versions.length,
        first: a.versions[0]?.from, last: a.versions[a.versions.length - 1]?.to,
      })),
    });
  },
);

server.registerTool(
  "ask_law_as_of",
  {
    title: "Ask tax law as it stood on a date",
    description: "France (CGI, 1,051 versions) or US (26 U.S.C., editions 1994–2024). Savant reads every version of every article, then code checks that the version it names was in force on the date and that the value is in that version's text. status is 'verified' or 'flagged' (shown with both readings for a human). Takes up to a few minutes when not cached.",
    inputSchema: {
      country: z.enum(["fr", "us"]),
      date,
      question: z.string().min(8).max(1000).describe("Ask in French for France, English for the US"),
    },
  },
  async ({ country, date, question }) => {
    const { res, json } = await post("/api/ask", { country, date, question });
    if (!res.ok || !json) return fail(json?.error ?? `ask: HTTP ${res.status}`);
    const r = json.result;
    return reply({
      status: r.status, answer: r.answer, version: r.version, checks: r.checks,
      source: json.source === "recorded" ? `saved answer (recorded for ${json.recordedFor})` : "live",
      notice: NOTICE,
    });
  },
);

server.registerTool(
  "what_changed",
  {
    title: "What changed in an article between two dates",
    description: "Every change to one article between two dates, each with a quote that code checks is copied word for word from the versions it names. Get cid from list_articles.",
    inputSchema: { country: z.enum(["fr", "us"]), cid: z.string(), from: date, to: date },
  },
  async ({ country, cid, from, to }) => {
    const { res, json } = await post("/api/changes", { country, cid, from, to });
    if (!res.ok || !json) return fail(json?.error ?? `changes: HTTP ${res.status}`);
    const r = json.result ?? json;
    return reply({ article: r.article, start: r.start, end: r.end, versionsInRange: r.versionsInRange, changes: r.changes, uncovered: r.uncovered, notice: NOTICE });
  },
);

server.registerTool(
  "ask_live_country",
  {
    title: "Ask any country's tax law, live",
    description: "For countries without a dated corpus: an agent with Monid tools finds the official source, fetches the whole text, Savant reads all of it and quotes it, and code checks the quote is in the fetched text. Today's text only (US: pass asOf for text since the 2024 edition). Rate-limited; answers cached for six hours.",
    inputSchema: {
      country: z.string().min(2).max(80).describe("Country name in English, e.g. Germany"),
      question: z.string().min(8).max(500),
      asOf: date.optional(),
    },
  },
  async ({ country, question, asOf }) => {
    const res = await fetch(`${BASE}/api/live`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ country, question, asOf }) });
    if (!res.ok) return fail(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `live: HTTP ${res.status}`);
    const steps: string[] = [];
    for (const line of (await res.text()).split("\n").filter(Boolean)) {
      const e = JSON.parse(line);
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
    return fail("live: no result");
  },
);

await server.connect(new StdioServerTransport());
