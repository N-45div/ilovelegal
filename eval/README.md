# Evaluation (France)

`results/*.json` are the scored runs of the pipeline in [`src/lib/asof/pipeline.ts`](../src/lib/asof/pipeline.ts)
on three sets of dated questions about the French tax code. Each file holds a `summary` and one row per question
(`qid`, verified or flagged, and which checks passed). The questions themselves, the gold answers and the raw model
outputs (`runs/`) are **not** published: they come from FiscalQA Pro / Fiscal-FR-Bench, whose test items carry a
contamination canary, and we rebuild them locally instead (`npm run data:fetch && npm run data:build`, see the main
README). A `qid` names the article and the date asked, for example `R3-WS-1519A-2021-06-12`.

| Set | Questions | What it is |
|---|---|---|
| `paper_r3` | 209 | the paper's dated questions (R3) |
| `heldout` | 100 | our held-out dates: late in a version's life (A) and versions the paper never asks about (B) |
| `fresh` | 100 | new dates drawn after the pipeline was frozen |

## Results

| Set | Final answer right (strict) | READ alone | LOCATE alone | Right version named | Verified | Wrong among verified | Flagged |
|---|---|---|---|---|---|---|---|
| paper_r3 | 206/209 (98.6%) | 97.6% | 96.7% | 100% | 206 | **0** | 3 |
| heldout | 99/100 (99%) | 94% | 95% | 99% | 98 | **0** | 2 |
| fresh | 100/100 (100%) | 100% | 97% | 98% | 99 | **0** | 1 |

"Strict" is the paper's check: the answer cites the article **and** states the gold value within the
benchmark's tolerance. Across the three sets, 403 answers passed the site's evidence checks, and all 403 also
pass the strict check; 6 were flagged for a human. A flagged answer shows both readings, and "final" scores that
combined text, so a flagged answer can still count as right under "final".

The two sets we wrote reuse the benchmark's question templates with other dates (late in a version's life, and
versions the paper never asks about): they test dates, not legal questions in general.

Rescore without any model call: `npx tsx scripts/eval.ts <set> --score` (needs the local `runs/`).

## The 6 flagged answers

Flagging is the intended failure mode: the site shows both readings and says the checks did not pass.

- **Right version, figure not matched (4):** `R3-WS-231-2007-12-28`, `R3-WS-199deciesH-2006-01-01`,
  `R3-WS-1586nonies-2021-06-12`, `HA-WS-1586nonies-2020-01-01->2020-07-24`. LOCATE named the version in force, but
  neither reading's value could be found in that version's text, so nothing was verified. All four were also wrong
  under the strict check: these are the four strict errors of the whole evaluation, and all four were flagged.
- **Right answer, second reading named another version (2):** `HB-WS-302bisZG-2012-05-07->2013-03-20` and
  `HA-WS-1586nonies-2017-05-05->2017-12-31`. The READ answer was right, but LOCATE named a different version (in the
  second case one of another article), so the checks could not confirm it. These count as right under "final" and
  as flagged under "verified".

Article 1586 nonies appears in three of the six: its versions differ by small changes in long tables, which is
where both readings most often disagree.

## Changes since these runs

Rates (`37 percent`, `20 %`) are now accepted as answer values when no amount is stated (`firstValue` in
`pipeline.ts`; amounts under 100 used to be ignored). Rescoring all 409 rows with this change gives identical
results: no row changed.

When the question asks for a rate, the value checked is now the rate, not a threshold in the same sentence ("37% on
income over $500,000" reads as 37), and the version in force must state it as a rate: a bare "37" elsewhere in the
text does not confirm it. The three sets contain no question whose gold value is a rate below 100, so they do not
measure this; rescoring all 409 rows again changed none.
