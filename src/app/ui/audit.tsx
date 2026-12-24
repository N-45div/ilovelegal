"use client";
import { useEffect, useRef, useState } from "react";
import type { AuditResult, Finding } from "@/lib/asof/audit";

type Audit = Omit<AuditResult, "raw">;

const group = (f: Finding) => (f.ends ? `Written to end by 1 January ${f.ends}` : "Other limited periods");

function Item({ f }: { f: Finding }) {
  const ok = f.status === "verified";
  return (
    <li className={`auditItem ${ok ? "ok" : "flag"}`}>
      <div className="auditHead">
        <b>§ {f.section}</b>
        <span>{f.editions ? `printed in the ${f.editions} editions` : "edition not confirmed"}</span>
        <span className="auditBadge">{ok ? "✓ Quote checked" : "Not confirmed"}</span>
      </div>
      <blockquote>“{f.quote}” <cite>[{f.label}]</cite></blockquote>
      <p className="auditApplies">Applies: {f.applies}</p>
      <p><span className="auditReading">Savant&rsquo;s reading:</span> {f.effect}</p>
      {!ok && <p className="auditWhy">
        {!f.checks.versionOfSection ? "The version named is not one of this section's. " : ""}
        {!f.checks.quoteInVersion ? "The quote is not word for word in that version. " : ""}
        {!f.checks.periodInQuote ? "The years of the period are not in the quote. " : ""}
      </p>}
    </li>
  );
}

/** US page: the saved whole-code audit, every rule written to apply only for a limited period. */
export function AuditSection({ open = false }: { open?: boolean }) {
  const [a, setA] = useState<Audit | null>(null);
  const [failed, setFailed] = useState(false);
  const self = useRef<HTMLElement>(null);
  useEffect(() => {
    fetch("/api/audit").then((r) => (r.ok ? r.json() : Promise.reject())).then(setA, () => setFailed(true));
  }, []);
  // #us/audit: once it has loaded, bring the audit into view and move focus to its heading.
  useEffect(() => {
    if (!open || !a || !self.current) return;
    self.current.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    self.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [open, a]);
  if (failed) return null;
  if (!a) return <section className="audit"><h2>Whole-code audit</h2><p>Loading…</p></section>;
  const ok = a.findings.filter((f) => f.status === "verified");
  const flagged = a.findings.filter((f) => f.status !== "verified");
  const sections = new Set(ok.map((f) => f.section));
  const missed = [...sections].filter((x) => !a.textSearch.sections.includes(x));
  const groups = new Map<string, Finding[]>();
  for (const f of ok) groups.set(group(f), [...(groups.get(group(f)) ?? []), f]);
  const order = [...groups.keys()].sort((x, y) => (x.startsWith("Written") ? 0 : 1) - (y.startsWith("Written") ? 0 : 1) || x.localeCompare(y));
  return (
    <section className="audit" id="audit" ref={self} aria-labelledby="auditTitle">
      <p className="auditKicker">Whole-code audit · one read of {a.versions} versions</p>
      <h2 id="auditTitle" tabIndex={-1}>What was scheduled to run out, as of the 2024 edition?</h2>
      <p>
        Savant read every version of all {a.sections} sections, as printed in the 1994–2024 editions
        ({(a.usage.promptTokens / 1e6).toFixed(2)}M tokens, {a.usage.cachedTokens ? `${(a.usage.cachedTokens / 1e6).toFixed(2)}M from cache` : "one request"}),
        and listed every rule that applies only for a limited period. Code then checked each quote word for word in
        the version it names and found every edition that prints it. The quote is checked; Savant&rsquo;s reading of
        what the rule does is not.
      </p>
      <div className="auditStats">
        <span><b>{ok.length}</b> rules checked, in <b>{sections.size}</b> sections</span>
        <span>A text search for {a.textSearch.phrase} finds {a.textSearch.sections.length} sections. It misses the {missed.length} sections where Savant found time-limited rules with other dates or wording (§ {missed.join(", § ")}), and it cannot say what any rule does</span>
      </div>
      {order.map((g) => (
        <div key={g} className="auditGroup">
          <h3>{g}</h3>
          <ul>{groups.get(g)!.map((f, i) => <Item key={`${f.section}-${f.label}-${i}`} f={f} />)}</ul>
        </div>
      ))}
      {flagged.length > 0 && (
        <details className="auditFlagged">
          <summary>{flagged.length} more the checks could not confirm</summary>
          <ul>{flagged.map((f, i) => <Item key={`${f.section}-${f.label}-${i}`} f={f} />)}</ul>
        </details>
      )}
      <p className="auditNote">
        The last edition is 2024 (the law on 1 January 2025). A 2025 law (P.L. 119-21) changed some of these
        rules afterwards: for § 24, ask a 2025 date above and use “Since then”. AI-generated, checked in code; not
        legal or tax advice.
      </p>
    </section>
  );
}
