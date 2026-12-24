import AsOfApp from "./ui/asof-app";
import audit from "../../data/demo/audit-us.json";
import type { AuditResult } from "@/lib/asof/audit";

// The homepage's finding, counted at build time from the saved audit (the same counts as the US page's audit):
// rules whose quote code checked, and the sections among theirs that a plain text search for the date misses.
const a = audit as AuditResult;
const checked = a.findings.filter((f) => f.status === "verified");
const sections = [...new Set(checked.map((f) => f.section))];
const finding = { rules: checked.length, sections: a.sections, missed: sections.filter((s) => !a.textSearch.sections.includes(s)).length };

export default function Home() {
  return <AsOfApp finding={finding} />;
}
