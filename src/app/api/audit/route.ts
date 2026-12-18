import saved from "../../../../data/demo/audit-us.json";
import type { AuditResult } from "@/lib/asof/audit";

// The whole-code audit is one ~2.76M-token read, run once with scripts/audit.ts and served from the saved file.
export async function GET() {
  const { raw: _raw, ...rest } = saved as AuditResult;
  return Response.json(rest, { headers: { "cache-control": "public, max-age=3600" } });
}
