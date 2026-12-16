// Number normalization ported from FiscalQA Pro's scorer (scripts/score_nuggets.py, MIT, (c) 2026 The
// FiscalQA Pro Authors), so the pipeline reads numbers exactly the way the benchmark scores them.

export function normalize(text: string): string {
  if (!text) return "";
  let t = text.normalize("NFKC").toLowerCase();
  // "33 1/3" -> "33.3333"
  t = t.replace(/(\d+)\s*(?:1\/3|⅓)/g, (_, n) => (parseInt(n, 10) + 1 / 3).toFixed(4));
  // French thousands separators: "60 000", "60.000" -> "60000"
  t = t.replace(/(?<=\d)[\s  .](?=\d{3}\b)/gu, "");
  // decimal comma -> dot
  t = t.replace(/(?<=\d),(?=\d)/g, ".");
  return t;
}

export function parseNumbers(text: string): number[] {
  return (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/** The benchmark's strict check: article regex and the value (within tolerance) both present. */
export function strictHit(text: string, artPattern: string, target: number, tol: number): boolean {
  const t = normalize(text);
  return new RegExp(artPattern, "i").test(t) && parseNumbers(t).some((n) => Math.abs(n - target) <= tol);
}
