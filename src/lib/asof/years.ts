// Australia: one version of a provision can hold a table for each of several income years (1 July to 30 June).
// The text the checks and the quote use keeps only the year asked about, so a figure from another year does not pass.

/** The income year (by its starting year) a question names ("2023-24"), else the one its date falls in. */
export function incomeYear(date: string, question = ""): number {
  const named = [...question.matchAll(/\b(20\d\d)\s*[-–—/]\s*(?:20)?(\d\d)\b(?![-–/]\d)/g)].filter((m) => (Number(m[1]) + 1) % 100 === Number(m[2]));
  if (new Set(named.map((m) => m[1])).size === 1) return Number(named[0][1]);
  return Number(date.slice(0, 4)) - (date.slice(5) < "07-01" ? 1 : 0);
}

const TABLE = /^Tax rates for .* year of income\b/;
const ROW = /^\d+ \| Year starting on (or after )?1 July (20\d\d) \| [\d.]+$/;

/** The text without the tables and rows of other income years. The super guarantee's percentages, bare numbers in the Act, get their "%". */
export function forIncomeYear(text: string, year: number): string {
  let skip = false;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const row = line.match(ROW);
    if (row) {
      if (row[1] ? year >= Number(row[2]) : year === Number(row[2])) out.push(line + "%");
      continue;
    }
    if (TABLE.test(line)) {
      const years = [...line.matchAll(/(20\d\d)[-–—]\d\d/g)].map((m) => Number(m[1]));
      skip = !(years.includes(year) || (/or a later year/.test(line) && year >= Math.max(...years)));
    } else if (skip && !/^(?:Item \||\d+ \||Note:)/.test(line)) skip = false; // the table is over
    if (!skip) out.push(line);
  }
  return out.join("\n").replace(/(charge percentage means \d+(?:\.\d+)?)\.(?=\s|$)/g, "$1%.");
}
