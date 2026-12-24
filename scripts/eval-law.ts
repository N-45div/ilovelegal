// Paid check (about 25 cents): Savant on the Netherlands, Switzerland and Australia, 20 questions whose answers were
// read from the official texts by hand. Includes the days around a change, several income years in one version, and
// questions the collections cannot answer (which must not come back verified).
//   npx tsx scripts/eval-law.ts     (needs SUBQ_API_KEY)
import { loadCorpus, type Iso } from "../src/lib/asof/corpus";
import { askAsOf } from "../src/lib/asof/pipeline";

const Q: [Iso, string, string, number | null, string?][] = [
  ["nl", "2023-06-01", "What percentage applied to the first bracket of taxable income from work and home?", 9.28, "2.10"],
  ["nl", "2022-12-31", "What was the first-bracket rate on taxable income from work and home?", 9.42, "2.10"],
  ["nl", "2012-09-30", "What was the standard VAT rate?", 19, "9"],
  ["nl", "2012-10-01", "What was the standard VAT rate?", 21, "9"],
  ["nl", "2022-06-01", "What was the higher corporate income tax rate?", 25.8, "22"],
  ["nl", "2006-05-01", "What was the higher corporate income tax rate?", 29.6, "22"],
  ["nl", "2020-03-01", "How much was the self-employed deduction (zelfstandigenaftrek) for someone below pension age?", 7030, "3.76"],
  ["nl", "2024-05-01", "What is the Dutch inheritance tax rate for children?", null],
  ["ch", "2024-01-01", "Quel est le taux réduit de la TVA ?", 2.6, "25"],
  ["ch", "2022-05-01", "Quel est le taux de l'impôt sur le bénéfice des sociétés de capitaux ?", 8.5, "68"],
  ["ch", "2022-05-01", "Quel est le montant de la déduction sociale pour chaque enfant ?", 6500, "35"],
  ["ch", "2024-05-01", "Quel est le montant de la déduction sociale pour chaque enfant ?", 6700, "35"],
  ["ch", "2023-05-01", "Quel est le montant maximal déductible pour les frais de déplacement entre le domicile et le lieu de travail ?", 3200, "26"],
  ["ch", "2024-05-01", "Quel est le taux de l'impôt sur les successions dans le canton de Genève ?", null],
  ["au", "2024-06-30", "What was the resident tax rate on the part of taxable income between $45,000 and $120,000?", 32.5, "Schedule 7"],
  ["au", "2024-07-01", "What is the resident tax rate on the part of taxable income between $45,000 and $135,000?", 30, "Schedule 7"],
  ["au", "2026-08-01", "What is the resident tax rate just above the tax-free threshold, up to $45,000?", 15, "Schedule 7"],
  ["au", "2022-10-01", "What was the superannuation guarantee charge percentage?", 10.5, "19"],
  ["au", "2019-02-01", "What was the Medicare levy rate?", 2, "6"],
  ["au", "2024-08-01", "What is the rate of the goods and services tax (GST)?", null],
];
for (const iso of ["nl", "ch", "au"] as const) await loadCorpus(iso);
const next = Q.entries();
let good = 0, tokens = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (const [, [country, date, question, want, num]] of next) {
    const r = await askAsOf({ country, date, question });
    const value = r.answeredBy === "locate" ? r.locate.value : r.read.value;
    const pass = want === null ? r.status !== "verified" : r.status === "verified" && value === want && r.version?.article === num;
    if (pass) good++;
    tokens += r.usage.promptTokens;
    console.log(`${pass ? "ok  " : "MISS"} ${country} ${date} ${want ?? "(not held)"} -> ${r.status} ${value} [${r.version?.article ?? "-"}] read ${r.read.value} locate ${r.locate.value} ${r.read.seconds}s ${r.read.error ?? ""}${pass ? "" : `\n     ${question}\n     ${r.read.text.slice(0, 300)}\n     LOCATE ${r.locate.text.slice(0, 300)}`}`);
  }
}));
console.log(`\n${good}/${Q.length} right, ${tokens.toLocaleString("en-US")} prompt tokens`);
process.exit(good === Q.length ? 0 : 1);
