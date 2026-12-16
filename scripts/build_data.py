"""Build the corpus and the two benchmark sets from the pinned FiscalQA Pro release.

    python scripts/build_data.py .cache/fiscal-fr-bench

Writes
  data/corpus/history.txt     every version of the 33 articles behind FiscalQA Pro's dated (R3) questions,
                              grouped by article, oldest first; each version has a label [Vnnnn] and its
                              validity dates. ~1.82M o200k tokens (Savant counts ~2.05M).
  data/corpus/versions.json   label -> {cid, id, num, code, debut, fin}
  bench/paper_r3.json         the paper's 209 scored dated questions + their nuggets      (not committed)
  bench/heldout.json          100 new dated questions on the same templates (see below)  (not committed)

Corpus and questions are derived from FiscalQA Pro (CC BY 4.0) and Légifrance (Licence Ouverte / Etalab 2.0).
The benchmark files are rebuilt here rather than redistributed, so the paper's contamination canary stays
in the paper's own files.

Held-out set (seed 2027)
  A "late date": same gold version as a paper question, asked on the LAST day that version was in force
     (or a random later date for versions still in force). The paper always asks on the first day.
  B "unused version": a version none of the 209 uses as gold, between the gold versions of two consecutive
     questions of the same template, asked on its middle day. Its value is the earlier question's value,
     kept only if that value is in the version's text and the later question's (different) value is not.
  CORRECTIONS: 5 set-B values this rule got wrong, fixed by reading the version text (reason recorded).
"""
import collections, datetime as dt, json, random, re, sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fiscal_numbers import normalize, parse_numbers

src = Path(sys.argv[1])
ROOT = Path(__file__).resolve().parent.parent
CORPUS, BENCH = ROOT / "data/corpus", ROOT / "bench"
CORPUS.mkdir(parents=True, exist_ok=True)
BENCH.mkdir(parents=True, exist_ok=True)
B = src / "data/benchmark"
CODES = {"LEGITEXT000006069577": "CGI", "LEGITEXT000006069568": "CGI annexe I", "LEGITEXT000006069569": "CGI annexe II",
         "LEGITEXT000006069574": "CGI annexe III", "LEGITEXT000006069576": "CGI annexe IV", "LEGITEXT000006069583": "LPF"}

# ---- corpus -------------------------------------------------------------------------------------------
scored = set((B / "scored209_qids.txt").read_text(encoding="utf-8").split())
questions = [q for q in json.load(open(B / "questions.json", encoding="utf-8")) if q["qid"] in scored]
assert len(questions) == 209
cids = sorted({q["gold"]["article_cid"] for q in questions})
df = pd.read_parquet(src / "data/articles_cgi_versioned.parquet")
df = df[df.cid.isin(cids)].copy()
df["code"] = df["code_id"].map(CODES)
df = df.sort_values(["cid", "date_debut", "version"])


def natkey(num):
    return [(0, int(p)) if p.isdigit() else (1, p.strip()) for p in re.findall(r"\d+|\D+", str(num))]


order = sorted(cids, key=lambda c: (df[df.cid == c].code.iloc[0], natkey(df[df.cid == c].num.iloc[0])))
show = lambda t: "à ce jour" if t.year >= 2999 else t.strftime("%Y-%m-%d")
V, blocks, bodies, n = {}, [], {}, 0
for c in order:
    for r in df[df.cid == c].itertuples():
        n += 1
        lab = f"V{n:04d}"
        V[lab] = {"cid": c, "id": r.id, "num": r.num, "code": r.code,
                  "debut": r.date_debut.strftime("%Y-%m-%d"), "fin": r.date_fin.strftime("%Y-%m-%d")}
        bodies[lab] = (r.texte_clean or "").strip()
        blocks.append(f"=== [{lab}] Article {r.num} ({r.code}) — version en vigueur du {show(r.date_debut)} au "
                      f"{show(r.date_fin)} ===\n{bodies[lab]}")
(CORPUS / "history.txt").write_text("\n\n".join(blocks), encoding="utf-8", newline="\n")
json.dump(V, open(CORPUS / "versions.json", "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=0)
by_id = {v["id"]: k for k, v in V.items()}

# ---- paper set ----------------------------------------------------------------------------------------
nugs = collections.defaultdict(list)
for x in json.load(open(B / "nuggets.json", encoding="utf-8")):
    nugs[x["qid"]].append(x)


def nug(qid):
    art = [x for x in nugs[qid] if x["kind"] == "regex"]
    num = [x for x in nugs[qid] if x["kind"] == "numeric_tol"]
    return (art[0]["pattern"], num[0]["target"], num[0].get("tol", 0.01)) if len(art) == 1 and len(num) == 1 else None


paper = []
for q in questions:
    pat, target, tol = nug(q["qid"])
    paper.append({"qid": q["qid"], "set": "paper", "prompt": q["prompt"], "date": q["date_anchor"],
                  "cid": q["gold"]["article_cid"], "gold_label": by_id[q["gold"]["version_id"]],
                  "gold_version_id": q["gold"]["version_id"], "art_pattern": pat, "target": target, "tol": tol})
json.dump(paper, open(BENCH / "paper_r3.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---- held-out set -------------------------------------------------------------------------------------
def has(lab, val):
    return any(abs(x - val) <= 1.0 for x in parse_numbers(normalize(bodies[lab])))


MO = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
DATE = re.compile(r"(en vigueur au )(1er|\d{1,2}) (" + "|".join(MO) + r") (\d{4})")
fr = lambda d: f"{'1er' if d.day == 1 else d.day} {MO[d.month - 1]} {d.year}"
D = dt.date.fromisoformat
random.seed(2027)
existing = {(q["cid"], q["date"]) for q in paper}
A, Bs, tmpl = [], [], collections.defaultdict(list)
labs = list(V)
for q in paper:
    if not DATE.search(q["prompt"]):
        continue
    tmpl[(q["cid"], DATE.sub("<D>", q["prompt"]))].append(q)
    v = V[q["gold_label"]]
    if v["fin"] >= "2999":
        lo, hi = D(v["debut"]) + dt.timedelta(days=30), dt.date(2026, 7, 1)
        if hi <= lo:
            continue
        d = lo + dt.timedelta(days=random.randrange((hi - lo).days))
    else:
        d = D(v["fin"]) - dt.timedelta(days=1)
    if d <= D(q["date"]) or (q["cid"], d.isoformat()) in existing or not has(q["gold_label"], q["target"]):
        continue
    A.append({**q, "qid": f"HA-{q['qid'][3:]}->{d}", "set": "A_late_date", "src": q["qid"], "date": d.isoformat(),
              "prompt": DATE.sub(lambda m: m.group(1) + fr(d), q["prompt"], count=1)})
used = {q["gold_label"] for q in paper}
for (cid, _), group in tmpl.items():
    group.sort(key=lambda q: q["date"])
    for qa, qb in zip(group, group[1:]):
        for lab in labs:
            v = V[lab]
            if v["cid"] != cid or lab in used or not (V[qa["gold_label"]]["debut"] < v["debut"] < V[qb["gold_label"]]["debut"]):
                continue
            if not has(lab, qa["target"]) or (abs(qa["target"] - qb["target"]) > 1.0 and has(lab, qb["target"])):
                continue
            a, b = D(v["debut"]), D(v["fin"])
            d = a + (b - a) // 2
            if (b - a).days < 2 or (cid, d.isoformat()) in existing:
                continue
            Bs.append({**qa, "qid": f"HB-{qa['qid'][3:]}->{d}", "set": "B_unused_version", "src": qa["qid"],
                       "date": d.isoformat(), "gold_label": lab, "gold_version_id": v["id"],
                       "prompt": DATE.sub(lambda m: m.group(1) + fr(d), qa["prompt"], count=1)})
Bs = list({x["qid"]: x for x in Bs}.values())


def spread(items, k):  # round-robin over articles
    by = collections.defaultdict(list)
    for x in items:
        by[x["cid"]].append(x)
    for g in by.values():
        random.shuffle(g)
    out = []
    while len(out) < k and any(by.values()):
        for c in sorted(by):
            if by[c] and len(out) < k:
                out.append(by[c].pop())
    return out


CORRECTIONS = {  # found by reading the gold version's text after the first held-out run (Dec 16 2026)
    "HB-WS-156-1990-06-15->1996-10-26": (200000, "V0145 says 'excède 200.000 F'; 100 000 F is an unrelated déficit foncier limit"),
    "HB-WS-156-1990-06-15->1998-04-05": (200000, "same 200.000 F sentence in V0146"),
    "HB-WS-156-1990-06-15->1999-11-15": (200000, "same 200.000 F sentence in V0147"),
    "HB-WS-156-1990-06-15->2000-09-30": (200000, "same 200.000 F sentence in V0148"),
    "HB-WS-196B-1989-12-30->1991-07-01": (21450, "V0353 says 'abattement de 21.450 F'; 20.780 F is a footnote for 1989 income"),
}
held = spread(A, 100 - len(Bs)) + Bs
for x in held:
    if x["qid"] in CORRECTIONS:
        x["target_as_generated"] = x["target"]
        x["target"], x["correction"] = CORRECTIONS[x["qid"]]
assert all(V[x["gold_label"]]["debut"] <= x["date"] < V[x["gold_label"]]["fin"] for x in held)
json.dump(held, open(BENCH / "heldout.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# Fresh set: the late-date candidates the held-out set did not use. Built after the pipeline's rules were
# fixed (article check, fallback answer) and never looked at while designing them.
taken = {x["qid"] for x in held}
fresh = [dict(x, set="fresh_late_date") for x in spread([a for a in A if a["qid"] not in taken], 100)]
json.dump(fresh, open(BENCH / "fresh.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"corpus: {len(cids)} articles, {len(V)} versions | paper set {len(paper)} | held-out {len(held)} "
      f"({collections.Counter(x['set'] for x in held)}), corrections applied {sum('correction' in x for x in held)} "
      f"| fresh {len(fresh)} over {len({x['cid'] for x in fresh})} articles")
