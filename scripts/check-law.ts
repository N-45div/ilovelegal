// Free checks of the collections shipped in data/law (Netherlands, Switzerland, Australia), no model:
//   npx tsx scripts/check-law.ts
// No two versions of a provision overlap, every version has text and an official link, well-known figures are stated on
// their dates in the site's own number format (and the figures of the year before are not), and questions find their provision.
import { ABOUT, COUNTRIES, type Iso } from "../src/lib/countries";
import { checkText, corpus, inForceOn, inForceVersionOf, loadCorpus, outside, textNumbers } from "../src/lib/asof/corpus";
import { amountsIn, asksRate, ratesIn } from "../src/lib/asof/numbers";
import { decide } from "../src/lib/asof/pipeline";
import { incomeYear } from "../src/lib/asof/years";
import { scopeOf } from "../src/lib/asof/scope";

const fails: string[] = [];
const ok = (cond: boolean, what: string) => { if (!cond) fails.push(what); };
const local = COUNTRIES.filter((c) => ABOUT[c].local);
for (const iso of local) {
  const c = await loadCorpus(iso);
  const by = new Map<string, [string, string][]>();
  for (const [l, v] of Object.entries(c.versions)) {
    ok(v.debut < v.fin && !!c.bodies[l]?.trim() && /^https:\/\//.test(v.url ?? ""), `${iso} ${l}: empty period, text or link`);
    by.set(v.cid, [...(by.get(v.cid) ?? []), [v.debut, v.fin]]);
  }
  for (const [cid, spans] of by) spans.sort().forEach(([from], i) => ok(!i || spans[i - 1][1] <= from, `${cid} overlaps at ${from}`));
  ok(!!outside("1999-01-01", iso) && !!outside("2029-01-01", iso) && !outside(c.coverage_from!, iso), `${iso}: coverage limits`);
  ok(!Object.keys(c.versions).some((l) => inForceOn(l, c.coverage_until!, iso)), `${iso}: a version answers after the coverage ends`);
  console.log(`${iso}: ${by.size} provisions, ${Object.keys(c.versions).length} versions, ${c.coverage_from} to ${c.coverage_until}`);
}

const cidOf = (iso: Iso, num: string, code = "") => Object.values(corpus(iso).versions).find((v) => v.num === num && v.code.includes(code))!.cid;
/** [country, provision, law, date, figures stated, figures not stated, rates?] */
const KNOWN: [Iso, string, string, string, number[], number[], boolean][] = [
  ["nl", "2.10", "", "2023-06-01", [9.28, 36.93, 49.5], [9.42], true],
  ["nl", "2.10", "", "2022-06-01", [9.42, 37.07, 49.5], [9.28], true],
  ["nl", "2.10", "", "2024-06-01", [75518], [73031], false],
  ["nl", "9", "OB", "2012-09-30", [19, 6], [21], true],
  ["nl", "9", "OB", "2012-10-01", [21, 6], [19], true],
  ["nl", "9", "OB", "2019-01-01", [21, 9], [6], true],
  ["nl", "22", "Vpb", "2022-06-01", [15, 25.8], [19], true],
  ["nl", "22", "Vpb", "2023-01-01", [19, 25.8], [15], true],
  ["nl", "3.76", "", "2024-02-01", [3750], [5030], false],
  ["ch", "25", "", "2023-12-31", [7.7, 2.5], [8.1], true],
  ["ch", "25", "", "2024-01-01", [8.1, 2.6], [7.7], true],
  ["ch", "68", "", "2022-01-01", [8.5], [], true],
  ["ch", "36", "", "2024-06-01", [15000], [14800], false],
  ["au", "Schedule 7", "", "2023-09-01", [32.5, 37, 45], [30, 16], true],
  ["au", "Schedule 7", "", "2024-09-01", [16, 30, 37, 45], [32.5, 19], true],
  ["au", "Schedule 7", "", "2026-09-01", [15, 30, 37, 45], [16, 14], true],
  ["au", "23", "", "2020-09-01", [26, 30], [27.5], true],
  ["au", "19", "Super", "2022-09-01", [10.5], [10, 11], true],
  ["au", "17A", "", "2026-09-01", [12], [], true],
  ["au", "6", "Medicare", "2020-09-01", [2], [1.5], true],
];
for (const [iso, num, code, date, yes, no, rate] of KNOWN) {
  const label = inForceVersionOf(cidOf(iso, num, code), date, iso);
  const stated = label ? (rate ? ratesIn : amountsIn)(checkText(label, iso, date), textNumbers(iso)) : [];
  const where = `${iso} ${num} on ${date}`;
  yes.forEach((n) => ok(stated.includes(n), `${where}: ${n} not stated`));
  no.forEach((n) => ok(!stated.includes(n), `${where}: ${n} stated`));
}

ok(incomeYear("2024-06-30") === 2023 && incomeYear("2024-07-01") === 2024 && incomeYear("2024-07-01", "for 2019-20?") === 2019 &&
  incomeYear("2023-08-01", "on 2023-08-01?") === 2023, "income years");
// A figure of the wrong income year must not pass, the right one must.
const s7 = inForceVersionOf(cidOf("au", "Schedule 7"), "2023-09-01", "au")!;
const says = (x: string) => decide(`The rate is ${x} (Schedule 7 to the Income Tax Rates Act 1986).`, "", s7, "2023-09-01", "au", "What was the tax rate on income over $45,000?").status;
ok(says("32.5%") === "verified" && says("30%") === "flagged", `wrong-year guard: ${says("32.5%")}, ${says("30%")}`);

for (const [q, want] of [
  ["What was the first-bracket rate on taxable income from work and home?", true], ["What was the resident tax rate on income over $45,000?", true],
  ["What percentage applied to the first bracket of taxable income?", true], ["What was the top income tax rate?", true], ["Quel était le taux normal de la TVA ?", true],
  ["Above which income does the 37% rate apply?", false], ["What was the threshold for the 37% rate?", false], ["What was the income limit of the 10% rate?", false],
  ["What was the rate threshold in 2020?", false], ["How much was the child tax credit?", false], ["Quel est le montant de la déduction au taux réduit ?", false],
] as const) ok(asksRate(q) === want, `asksRate(${q}) is ${!want}`);

const SCOPE: [Iso, string, string][] = [
  ["nl", "What did article 2.10 say in 2023?", "2.10"], ["nl", "What does art. 3.79a say?", "3.79a"], ["ch", "Que dit l'article 36 LIFD ?", "36"],
  ["au", "What does section 23 say?", "23"], ["au", "What does Schedule 7 say?", "Schedule 7"], ["au", "What does s 17A say?", "17A"],
];
for (const [iso, q, num] of SCOPE) ok(scopeOf(q, iso).article?.num === num, `${iso} "${q}" finds ${scopeOf(q, iso).article?.num}`);

console.log(fails.length ? `FAILED\n${fails.join("\n")}` : `ok: ${KNOWN.length} known figures, ${SCOPE.length} references, wrong-year guard`);
process.exit(fails.length ? 1 : 0);
