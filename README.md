# ilovelegal.dev — ask the law as it stood on any date

> *"What was the farm-loss threshold in article 156 of the French tax code on 3 August 2005?"*

Tax law is rewritten constantly. Article 156 of the French Code général des impôts has **75 versions**, and
each one has different numbers. To get the right answer you need the **one version in force on that date**,
not today's, and not the one from the year before.

Asked from memory, frontier models get this right **1–3%** of the time. The published fix is a proprietary,
date-aware retrieval system.

**ilovelegal.dev does it with one read.** [SubQ Savant](https://subq.ai) gets **every version of every article
in the corpus at once**: 1,051 versions spanning 1979–2026, about **2.05M tokens**, in a single request. It
answers, and then a deterministic check either **verifies** the answer against the exact version in force on
that date or **flags** it for a human.

## Why this needs Savant's 4M-token window

The hard part isn't finding the article. It's telling apart dozens of **near-identical versions of the same
article** that differ by one number. Long-context research finds that this kind of competition, more than
length, is what makes long-context reading fail
([arXiv:2611.04169](https://arxiv.org/abs/2611.04169)).

Here is how the two approaches compare:
- **Chunking + retrieval**: has to pick the right version *before* the model reads it. Keyword search scores
  2.7% on this benchmark.
- **ilovelegal.dev**: Savant sees every version side by side with its validity dates, so the model does the
  choosing. A ~2M-token prompt doesn't fit in most models' windows; Savant reads it in about 25–80 s.

## How it works

```
                ┌─ READ:   full history + question                      ─► answer
2.05M-token ────┤
prefix (cached) └─ LOCATE: full history + question + "name the version  ─► VERSION: V0163
                            in force, quote it, then answer"
                                     │
              deterministic checks (no model, no gold data):
              • was V0163 in force on the asked date?  (else: one re-ask naming the version that was)
              • is it the article the answer cites?
              • does the answer's value appear in V0163's text?
                                     │
                 ✅ verified + exact source version   or   ⚠️ flagged: both readings shown
```

Both calls share the same prefix, so the second is served from Savant's prompt cache. Code:
[`src/lib/asof/pipeline.ts`](src/lib/asof/pipeline.ts).

## Results

Benchmark: **FiscalQA Pro**, the dated ("R3") questions: 209 questions over 33 articles. Scoring uses the
paper's own strict check (article cited **and** exact value).

| System | Strict accuracy |
|---|---|
| Frontier models from memory (paper, 11 models) | 3.0% |
| Static RAG (paper) | 2.7% |
| Proprietary date-aware retriever "C-prod" (paper) | 98.3% |
| Gold version handed to the model "C-oracle" (paper) | 99.1% |
| Savant from memory | 1.0% |
| Savant, gold version handed over | 99.5% |
| **Savant, all 1,051 versions in one prompt, no retrieval** | **98.1%** |

Results through the shipped pipeline, including verified/flagged rates on our held-out and fresh question sets, are
in [`eval/README.md`](eval/README.md).

## Run it

```bash
npm install
cp .env.example .env.local   # add SUBQ_API_KEY from console.subq.ai
npm run dev                  # http://localhost:3000 — corpora load from the agent (Cloudflare D1)
npx tsx scripts/ask.ts us 2019-01-01 "How much was the child tax credit per child?"   # one live answer

# Benchmark (France): rebuild the questions locally, then run or rescore
npm run data:fetch        # FiscalQA Pro at a pinned commit (checksum-verified)
pip install -r scripts/requirements.txt && npm run data:build
npm run eval -- fresh        # or paper_r3 / heldout
```

## Data and credits

- **Corpus and benchmark:** derived from **FiscalQA Pro / Fiscal-FR-Bench v0 (Talia)**, CC BY 4.0.
  Cymbler, Guez & Fabre, *Temporal Misgrounding in Legal RAG: A Versioned-Corpus Benchmark for French Tax Law*,
  ICML 2026 Workshop on AI for Law. <https://github.com/rosecymbler/fiscal-fr-bench>
- **Legislation:** Légifrance (DILA), Licence Ouverte / Open Licence Etalab 2.0.
- The benchmark questions are **rebuilt locally**, not redistributed, so the paper's contamination canary stays
  in the paper's files. The French corpus (law text with version labels) is served by the agent under CC BY 4.0
  with the attribution above; `npm run data:build` rebuilds it locally for `POST /import/fr`.
- **United States:** 26 U.S.C. from GovInfo's annual U.S. Code editions (public domain, 17 U.S.C. § 105), fetched
  and versioned by the agent.
- Code: MIT. `scripts/fiscal_numbers.py` and `src/lib/asof/numbers.ts` port FiscalQA Pro's MIT-licensed
  number normalization.

Not legal advice. Coverage is limited to the 33 French articles and 29 US sections in the corpora.
