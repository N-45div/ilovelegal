// The share card for /release: the three headline results, read from the same saved runs as the page, at build time.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Savant 1.5 against 1.4, scored in code: the US tax code in one read, every country's VAT law in one prompt, each country's own page.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const OLD = "subq-savant-1.4", NEW = "subq-savant-1.5";
const INK = "#13294b", MUTED = "#4a5a73", S1 = "#257de0", S2 = "#f47230";

function load<T>(rel: string): T | null {
  const f = path.join(/*turbopackIgnore: true*/ process.cwd(), rel);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : null;
}
type Audit = { usage: { promptTokens: number }; findings: { status: string }[] };
type Sum = { summary: { corpus?: { documents: number; tokens: number }; models: { model: string; answerable: { n: number; right: number } }[] } };

const millions = (n: number) => `${(n / 1e6).toFixed(2)}M`;

export default function Image() {
  const audits: Record<string, Audit | null> = { [OLD]: load<Audit>("data/demo/audit-us.json"), [NEW]: load<Audit>(`data/release/audit-us.${NEW}.json`) };
  const hay = load<Sum>("data/release/haystack.json"), live = load<Sum>("data/release/live.json");
  const verified = (m: string) => audits[m]?.findings.filter((f) => f.status === "verified").length;
  const right = (s: Sum | null, m: string) => s?.summary.models.find((x) => x.model === m)?.answerable;

  const rows: { what: string; unit: string; a?: number; b?: number }[] = [
    { what: `US tax code, ${millions(audits[NEW]?.usage.promptTokens ?? 0)} tokens in one read`, unit: "verified rules", a: verified(NEW), b: verified(OLD) },
    { what: `${hay?.summary.corpus?.documents ?? ""} countries' VAT law in one ${millions(hay?.summary.corpus?.tokens ?? 0)}-token prompt`, unit: `of ${right(hay, NEW)?.n ?? ""} right`, a: right(hay, NEW)?.right, b: right(hay, OLD)?.right },
    { what: "Each country's own page", unit: `of ${right(live, NEW)?.n ?? ""} right`, a: right(live, NEW)?.right, b: right(live, OLD)?.right },
  ];

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "56px 64px", background: "#fbf7f0", color: INK }}>
        <div style={{ display: "flex", fontSize: 26, color: MUTED, letterSpacing: 1 }}>ILOVELEGAL.DEV · RELEASE CHECK</div>
        <div style={{ display: "flex", fontSize: 64, marginTop: 12, lineHeight: 1.1 }}>Savant 1.5 vs 1.4, scored in code</div>
        <div style={{ display: "flex", gap: 28, marginTop: 30, fontSize: 26, color: MUTED }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}><div style={{ width: 22, height: 22, borderRadius: 4, background: S2 }} />Savant 1.5</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}><div style={{ width: 22, height: 22, borderRadius: 4, background: S1 }} />Savant 1.4</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 30, gap: 18 }}>
          {rows.map((r) => (
            <div key={r.what} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "#ffffff", borderRadius: 18, padding: "20px 28px" }}>
              <div style={{ display: "flex", fontSize: 28 }}>{r.what}</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12, fontSize: 30, color: MUTED }}>
                <div style={{ display: "flex", fontSize: 48, color: S2 }}>{r.a ?? "–"}</div>
                <div style={{ display: "flex" }}>vs</div>
                <div style={{ display: "flex", fontSize: 48, color: S1 }}>{r.b ?? "–"}</div>
                <div style={{ display: "flex", fontSize: 24 }}>{r.unit}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
