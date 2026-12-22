// Run the whole-code audit of the US corpus once and save it for the site (data/demo/audit-us.json).
//   npx tsx scripts/audit.ts            (needs SUBQ_API_KEY; one ~2.76M-token Savant read)
//   npx tsx scripts/audit.ts --check    (re-run only the checks on the saved answer, no model call)
//   SAVANT_MODEL=subq-savant-1.5 npx tsx scripts/audit.ts   (another model: saved to data/release/, not to the site's file)
//   SAVANT_ROUTE=openrouter (or gateway) sends the read there instead of SubQ.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { loadCorpus } from "../src/lib/asof/corpus";
import { MODEL, defaultRoute } from "../src/lib/asof/savant";
import { auditSunsets, checkAudit, parseAudit, textSearch, type AuditResult } from "../src/lib/asof/audit";

const file = MODEL === "subq-savant-1.4" ? "data/demo/audit-us.json" : `data/release/audit-us.${MODEL}.json`;
await loadCorpus("us");
let r: AuditResult;
if (process.argv.includes("--check")) {
  if (!existsSync(file)) throw new Error(`${file} not found`);
  const saved: AuditResult = JSON.parse(readFileSync(file, "utf8"));
  r = { ...saved, findings: checkAudit(parseAudit(saved.raw)), textSearch: textSearch() };
} else {
  r = await auditSunsets();
}
const v = r.findings.filter((f) => f.status === "verified");
console.log(JSON.stringify({ error: r.error, seconds: r.seconds, usage: r.usage, findings: r.findings.length, verified: v.length, textSearch: r.textSearch.sections }, null, 1));
for (const f of r.findings) console.log(`${f.status === "verified" ? "✓" : "✗"} § ${f.section} ${f.label} [${f.editions}] ${JSON.stringify(f.checks)} | ${f.applies} | ${f.effect.slice(0, 120)}`);
if (r.error || !v.length) { console.log("not saved"); process.exit(2); }
mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true });
writeFileSync(file, JSON.stringify({ model: MODEL, route: defaultRoute(), reasoningEffort: process.env.SAVANT_REASONING_EFFORT ?? null, ...r }, null, 1) + "\n");
console.log(`saved to ${file}`);
