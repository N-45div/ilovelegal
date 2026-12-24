# ilovelegal.dev — ask the law as it stood on any date

> *"What was the farm-loss threshold in article 156 of the French tax code on 3 August 2005?"*

**We read the 1994–2024 editions of 29 US tax sections in one go and found 28 expiring rules. A text search for
the date misses 7 of the sections.** One Savant read of all 444 versions, with every quote checked word for word
by code: see the [whole-code audit](#whole-code-audit-what-was-written-to-run-out) (and `/#us/audit` on the site).

Tax law is rewritten constantly. Article 156 of the French Code général des impôts has **75 versions**, and
most of them change at least one number. To get the right answer you need the **one version in force on that date**,
not today's, and not the one from the year before.

Asked from memory, models get this right about **3%** of the time (the benchmark paper's pooled result over
eleven models). The published fix is a proprietary,
date-aware retrieval system.

**ilovelegal.dev does it without retrieval.** [SubQ Savant](https://subq.ai) gets **every version of every
article in the corpus at once**: for France, 1,051 versions spanning 1950–2026, about **2.05M tokens**, in a
single request. It reads the whole corpus twice, in two complementary ways, and then a deterministic check
either **verifies** the answer against the exact version in force on that date or **flags** it for a human.

The same works for the **United States**: 29 sections of 26 U.S.C. as printed in every annual U.S. Code edition
from 1994 to 2024 (GovInfo has no 2004 edition; 444 versions, about **2.8M tokens** per request).

The site opens on a globe: drag it, click a country, and a plane flies there. France, the United States,
the Netherlands, Switzerland and Australia have dated law; every other country is asked live. Each country page (`/#fr`, `/#us`,
`/#nl`, `/#ch`, `/#au`) is where you ask.

## Updates after the contest entry (from 24 December 2026)

1. **Same figures before and after.** US law is held as yearly editions, so a date inside a year in which a
   section's text changed cannot be confirmed. When the edition of the year before and the edition of that year
   both exist and state exactly the same money amounts and rates, the answer now shows its figure and quote with a
   middle verdict, "Same figures in the 2010 and 2011 editions", and says the exact date is not confirmed. It stays
   "flagged", never "verified" ([`bracketOn`](src/lib/asof/corpus.ts); `npx tsx scripts/check-bracket.ts` counts it
   over the corpus).
2. **The law's text at once.** While Savant reads, the page shows the section the question names (or whose heading
   it spells out, such as "child tax credit" for § 24) as printed in the edition for that date, from
   `GET /api/text`, with no model. It is the source text, not the answer.
3. **The finding first.** The homepage and this README lead with the audit's result, counted from
   `data/demo/audit-us.json`; `/#us/audit` opens the US page at the audit.
4. **The child tax credit by tax year.** The US page charts § 24 per child for tax years 1998–2024, each step
   quoted word for word from the corpus ([`data/demo/credit-us.json`](data/demo/credit-us.json), checked by
   `npx tsx scripts/check-credit.ts`). "Ask Savant about this year" fills in the question; it does not send it.
5. **Links to a question.** "Copy link" gives `/#us?q=…&d=…`. A recorded answer opens at once; any other question
   only fills in the form (`POST /api/ask` with `peek: true` never starts a live read).

## Why this needs Savant's 4M-token window

The hard part isn't finding the article. It's telling apart dozens of **near-identical versions of the same
article** that differ by one number. Long-context research finds that this kind of competition, more than
length, is what makes long-context reading fail
([arXiv:2611.04169](https://arxiv.org/abs/2611.04169)).

Here is how the approaches compare on the benchmark's dated questions:
- **Retrieval over today's text** (the paper's static RAG): 2.7%. It never sees the version that applied.
- **A date-aware retriever** (the paper's proprietary system): 98.3%. It works, with an index of every version,
  its dates and a routing step built for this corpus.
- **ilovelegal.dev**: Savant sees every version side by side with its validity dates, so the model does the
  choosing: 98.6% through the pipeline, with no index. A 2–3M-token prompt doesn't fit in most models' windows;
  Savant reads it in about 1–1.5 minutes.

### Why read everything when the versions have dates?

When the section and the date are known, a database lookup is enough, and we use one ourselves: code checks
that the version Savant names was in force on the date. A filter for one date cannot answer the questions
around it:

- **Which provision?** The question names a subject ("the child tax credit"), not a section; Savant finds the
  section without a separate retrieval step choosing for it.
- **What changed, and when?** Comparing two dates, or asking since when a value applies, needs every version
  in between, not one.
- **What was written to run out?** The [whole-code audit](#whole-code-audit-what-was-written-to-run-out) reads
  all 444 US versions in one request and lists every rule with an end date, including ones a text search for
  the date misses or cannot explain.
- **One context for every task.** Questions, comparisons and the audit share the same cached prefix: one US
  question is 5,521,184 prompt tokens, 5,520,896 of them from cache.

We have not shown that reading everything beats every date-aware retrieval system: on this benchmark it
matches the best published one without building an index. And a checked quote shows where an answer comes
from; it does not make the answer legal advice.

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

Both calls share the same prefix, so they are served from Savant's prompt cache. Code:
[`src/lib/asof/pipeline.ts`](src/lib/asof/pipeline.ts).

## How the project uses Savant

Every model call in the app goes to **SubQ Savant 1.4** through the SubQ API
([`src/lib/asof/savant.ts`](src/lib/asof/savant.ts)):

| Step | What Savant gets | Size per call |
|---|---|---|
| **READ** and **LOCATE** (each question) | the whole corpus of one country, every version with its dates, plus the question | ~2.05M tokens (France), ~2.8M (US) |
| **What changed** between two dates | the whole corpus, asked to list each change as version labels with verbatim before/after excerpts | same |
| **Layout** of the answer | only the checked facts (no corpus); it writes [OpenUI Lang](https://github.com/thesysdev/openui), rendered with our components | a few thousand tokens |

- **Prompt caching.** The corpus is a fixed prefix sent with a `prompt_cache_key` per country, so reads after the
  first are usually served from cache (a cold start is not). Measured on a saved US run: **5,521,184 prompt tokens, 5,520,896 of them cached**
  (two calls of ~2.76M); on a French run, 4,109,823 prompt tokens, 4,109,568 cached.
- **Rate limits.** Two US reads together would exceed SubQ's tokens-per-minute limit, so for corpora over ~2.7M
  tokens the pipeline runs LOCATE then READ one after the other; France runs both in parallel.
- **Nothing Savant says is trusted as is.** The value must appear in the text of the version that was in force on
  the date; a change summary is shown only if its numbers are in the quoted excerpts (dates, the section number and small
counts aside); the generated layout
  can only place components, and a line whose numbers are not in the checked facts is hidden
  ([`src/lib/present`](src/lib/present), [`src/app/ui/generated-answer.tsx`](src/app/ui/generated-answer.tsx)).
- **Yearly snapshots are not exact dates.** A US edition shows the Code in early January, so a date in year Y
  is confirmed only by the edition of year Y. GovInfo has no 2025 edition of Title 26 yet, so later dates are
  flagged as not confirmed ([`staleOn`](src/lib/asof/corpus.ts)).

## Whole-code audit: what was written to run out

A question about one date needs one version. This one needs all of them: **one Savant read of all 444 versions
of the 29 US sections** (1994–2024 editions; 2,760,742 prompt tokens, 2,760,704 served from the same cache as
ordinary questions; 470 s) lists every rule written to apply only for a limited period: sunsets and temporary
overrides. Code then checks each finding with no model:

- the quote is copied word for word, in order, from the version Savant names;
- that version belongs to the section named;
- every year of the stated period is in the quote itself;

and works out from the text which versions, and so which editions, print it.

Result (saved in `data/demo/audit-us.json`, shown on the US page and by the MCP tool `audit_sunsets`):
**30 findings, 28 with their quote checked, in 18 sections**. Among them: the 2018–2025 child tax credit and
its 2021-only override to $3,000/$3,600 (§ 24), the personal exemption set to zero while still counting as
allowed for other rules (§ 151), the $10,000 SALT cap (§ 164), bonus depreciation phasing down from 100%
(§ 168), and the 2021–2025 premium tax credit table (§ 36B). The two findings whose quotes did not match
(§ 1, § 55) are shown as not confirmed.

For comparison, a plain text search for "after December 31, 2025" or "before January 1, 2026" finds 13
sections. It misses the 7 sections where Savant found time-limited rules with other dates or wording (§ 25D,
§ 30D, § 32, § 45, § 223, § 402, § 1202), and it cannot say what any rule does.

Limits: the audit covers the 29 sections in the corpus, not the whole Code, and the list may be incomplete. The
quotes are checked; Savant's one-line reading of each rule is not. It shows what was scheduled as of the 2024
edition: a 2025 law (P.L. 119-21) changed several of these rules afterwards. Re-run with
`npx tsx scripts/audit.ts` (one ~2.76M-token read), or re-check the saved answer with `--check`.

## From a coding agent (MCP)

[`mcp/`](mcp/README.md) is an MCP server over the site's public API, no keys needed: `list_articles`,
`ask_law_as_of`, `what_changed`, `audit_sunsets` and `ask_live_country`, for Claude Code, Grok Build (formerly Cursor)
or any MCP client (`claude mcp add ilovelegal -- npx tsx /path/to/mcp/server.ts`).

## The Netherlands, Switzerland and Australia

Three smaller collections, built from the official open sources by [`scripts/build_law.py`](scripts/build_law.py) and
shipped in `data/law/`. Unlike the yearly US editions, every version has the exact days it was in force.

| Country | What it holds | From | Source and licence |
| --- | --- | --- | --- |
| Netherlands | 15 articles, 273 versions: income tax (Wet IB 2001), corporate tax rates, VAT rates | April 2002 | [Basiswettenbestand](https://wetten.overheid.nl/), CC0 1.0 |
| Switzerland | 14 articles, 41 versions: federal income tax (LIFD) and VAT (LTVA), in French | 2021 | [Fedlex](https://www.fedlex.admin.ch/), free reuse |
| Australia | 9 provisions, 27 versions: income tax rates, Medicare levy rate, super guarantee | July 2018 | [Federal Register of Legislation](https://www.legislation.gov.au/), CC BY 4.0 |

- **One version, several income years (Australia).** A figure counts as stated only if it is in the table for the income
  year asked about ([`forIncomeYear`](src/lib/asof/years.ts)).
- **Left out on purpose.** Medicare levy thresholds (raised after the fact), Australian text before July 2018 (tables
  that do not name their year, rates printed before they applied) and Swiss text before 2021 (footnote numbers run into
  the figures). Super guarantee text is missing from July 2018 to October 2019.
- **Dates outside a collection are refused** before any model call. The Dutch and Australian ones stop on 31 December
  2026: rebuild each January.
- **Checks.** `npx tsx scripts/check-law.ts` (free: overlaps, 20 known figures, the wrong-year guard) and
  `npx tsx scripts/eval-law.ts` (paid, about 25 cents: 20 questions with answers read by hand; 20 of 20 on 24 December
  2026). Twenty questions we wrote ourselves show it works, not how often it fails.

## Every other country: a live agent with Monid tools

France, the US, the Netherlands, Switzerland and Australia have dated corpora. Every other country on the globe gets **Ask live**: an agent that reaches
the official text through [Monid](https://monid.ai), one API for many paid data tools, and has Savant read all of it.
Code: [`src/lib/live/agent.ts`](src/lib/live/agent.ts), streamed step by step by [`/api/live`](src/app/api/live/route.ts).

| Step | Tool (through Monid) | What it does |
|---|---|---|
| Discover | `POST /v1/discover` | asks Monid which tools can reach the country's official legal text |
| Find | `parallel /search` (any country) or `vaquill /us/statutes/search` (US) | finds the official page; government and official legal databases are preferred |
| Fetch | `context.dev /web/scrape/markdown` or `vaquill /us/statutes/section/{act_id}/body` | fetches the whole page or section, not snippets |
| Read | SubQ Savant | reads the whole fetched text (Germany's income-tax act: 1.16M characters, 351k tokens, 21 s) and answers with a verbatim quote |
| Check | code, no model | the quote is word for word in the fetched text, the answer's figure is in the quote, the source is official |

Measured runs (18 Dec 2026), all verified: Germany's tax-free allowance €12,348 (gesetze-im-internet.de),
Japan's consumption tax 7.8% (e-Gov; the law writes 百分の七・八), the UK's VAT rate 20 per cent
(legislation.gov.uk), Brazil's corporate rate 15% (planalto.gov.br; the law writes *quinze por cento*). Tool cost
per answer: $0.003; Savant time 4–21 s.

**US "Since then".** The last annual U.S. Code edition is 2024. For a US date from 2025 on, the answer offers a live
check: the agent fetches 26 U.S.C. § 24 from the statutes index, which reports the current text took effect on
4 July 2025 (P.L. 119-21) and reads "$2,200" for "$1,000". When the index holds no text for the date asked, the card
says the text took effect after it instead of presenting it as the law on that date.

Live answers read **today's text** (or the US section as the index holds it), not a history of dated versions, and
the card says so. Answers are cached for six hours; `MONID_DAILY_USD` caps tool spending per instance (default $3).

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
| **Savant, all 1,051 versions in one prompt, no retrieval** (one READ call) | **98.1%** |

Through the shipped pipeline (READ + LOCATE + checks), on the paper's questions and on two sets we wrote:

| Set | Questions | Strict accuracy | Verified | **Wrong among verified** | Flagged for review |
|---|---:|---:|---:|---:|---:|
| Paper R3 | 209 | 98.6% | 206 | **0** | 3 |
| Held-out | 100 | 99.0% | 98 | **0** | 2 |
| Fresh | 100 | 100% | 99 | **0** | 1 |

Across 409 questions, **no verified answer failed the paper's strict check** (article cited and target value
present, within the benchmark's tolerance); the 6 the checks could not confirm were shown as
"needs review" with both readings. (The single-call figure above and the pipeline figures come from different
runs.) The benchmark files are rebuilt locally and not redistributed (see below).

**What the checks do not catch.** They confirm the value and the version, not every claim around them. Asked
whether the US child tax credit "was the same in every year since 2018", the READ answer said yes, $2,000,
and was verified on that value, while LOCATE, reading the same corpus, answered correctly that 2021 was
$3,000 ($3,600 under age 6) under § 24(i). We did not save that answer as an example; the whole-code audit
above lists the 2021 override with its quote.

## Run it

```bash
npm install
cp .env.example .env.local   # add SUBQ_API_KEY from console.subq.ai (and MONID_API_KEY for live answers)
npm run dev                  # http://localhost:3000 — corpora load from the agent (Cloudflare D1)
npx tsx --env-file=.env.local scripts/ask.ts us 2019-01-01 "How much was the child tax credit per child?"
npx tsx --env-file=.env.local scripts/record_changes.ts us 24 2003-01-01 2004-01-01   # record a "what changed" run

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
- **Netherlands:** Basiswettenbestand (wetten.overheid.nl), CC0 1.0. **Switzerland:** Fedlex, Federal Chancellery.
  **Australia:** based on content from the Federal Register of Legislation at 24 December 2026, CC BY 4.0, extracted and
  merged by section. For the latest versions see <https://www.legislation.gov.au>.
- **Globe outlines:** [Natural Earth](https://www.naturalearthdata.com/) 1:110m country boundaries (public domain)
  via [world-atlas](https://github.com/topojson/world-atlas) (ISC); see `public/world/NOTICE.md`.
- Code: MIT. `scripts/fiscal_numbers.py` and `src/lib/asof/numbers.ts` port FiscalQA Pro's MIT-licensed
  number normalization.

**Not legal or tax advice.** Answers are AI-generated (SubQ Savant) and checked by code against the source
text; the app says so on every answer. Coverage is limited to the provisions in the corpora: 33
French, 29 US, 15 Dutch, 14 Swiss and 9 Australian.
