// One-time import of the French corpus (Légifrance via FiscalQA Pro, built by scripts/build_data.py) into the agent's D1.
// Usage: AGENT_ADMIN_TOKEN=... tsx scripts/import_fr.ts <dir with versions.json + history.txt> [agent-url]
import { readFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const agent = process.argv[3] ?? "https://ilovelegal-agent.ndivij2004.workers.dev";
const token = process.env.AGENT_ADMIN_TOKEN;
if (!dir || !token) throw new Error("usage: AGENT_ADMIN_TOKEN=... tsx scripts/import_fr.ts <dir> [agent-url]");

type V = { cid: string; id: string; num: string; code: string; debut: string; fin: string };
const versions = JSON.parse(readFileSync(path.join(dir, "versions.json"), "utf8")) as Record<string, V>;
const history = readFileSync(path.join(dir, "history.txt"), "utf8");

const bodies: Record<string, string> = {};
const marks = [...history.matchAll(/^=== \[(V\d{4})\][^\n]*\n/gm)];
marks.forEach((m, i) => {
  const end = i + 1 < marks.length ? marks[i + 1].index! : history.length;
  bodies[m[1]] = history.slice(m.index! + m[0].length, end).trim();
});

const seen: Record<string, number> = {};
const rows = Object.entries(versions).map(([label, v]) => {
  const key = `${v.cid}|${v.debut}`;
  const seq = (seen[key] = (seen[key] ?? -1) + 1);
  if (bodies[label] === undefined) throw new Error(`no text for ${label}`);
  return {
    article: v.cid, valid_from: v.debut, valid_until: v.fin, seq,
    url: `https://www.legifrance.gouv.fr/codes/article_lc/${v.id}`,
    text: bodies[label], meta: { label, id: v.id, num: v.num, code: v.code },
  };
});

const res = await fetch(`${agent}/import/fr`, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  body: JSON.stringify({ rows }),
});
console.log(res.status, await res.text());
