"""Build the exact-date corpora the site ships itself: data/law/{nl,ch,au}.json (France and the US are served by agent/).

  python scripts/build_law.py [nl] [ch] [au]      downloads are cached in .cache/law

Official sources only, all open for reuse; every version carries the day it came into force and the day it stopped:
  nl  Basiswettenbestand (wetten.overheid.nl), XML, CC0. For each date the latest corrected view is used.
  ch  Fedlex, French HTML. Starts in 2021: older consolidations are only PDF or Word, where footnote numbers run
      into the figures ("8,5 %77"), so they are left out rather than guessed.
  au  Federal Register of Legislation, EPUB, CC BY 4.0, from July 2018 (see AU_FROM). A compilation the Register does not publish leaves a gap.
Consecutive identical texts of an article are merged. Nothing is claimed after `coverage_until`: rebuild each January.
"""
import csv, io, json, re, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / ".cache" / "law", ROOT / "data" / "law"
TODAY = date.today().isoformat()
NEXT_YEAR = f"{date.today().year + 1}-01-01"
OPEN = "9999-12-31"


def get(url, name, data=None, headers=None, fresh=False):
    f = CACHE / name
    if f.exists() and not fresh:
        return f.read_bytes()
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "Mozilla/5.0 (corpus builder)", **(headers or {})})
            with urllib.request.urlopen(req, timeout=90) as r:
                body = r.read()
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(body)
            return body
        except urllib.error.HTTPError as e:
            if e.code == 404:
                print("  404, left as a gap:", url)
                return None
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


def clean(text):
    text = text.replace("\u00a0", " ").replace("\u202f", " ").replace("\u2011", "-").replace("\u00ad", "")
    lines = [re.sub(r"[ \t\r\f]+", " ", l).strip(" |") for l in text.split("\n")]
    return "\n".join(l for l in lines if l)


def day_after(d):
    return OPEN if d >= "9999" else (date.fromisoformat(d) + timedelta(days=1)).isoformat()


# --- Netherlands ---------------------------------------------------------------------------------------------------
NL = {
    ("BWBR0011353", "Wet IB 2001"): ["2.10", "2.12", "2.13", "3.76", "3.79a", "3.112", "3.114", "5.2", "5.5", "8.10", "8.11", "8.14a", "10.1"],
    ("BWBR0002672", "Wet Vpb 1969"): ["22"],
    ("BWBR0002629", "Wet OB 1968"): ["9"],
}
REPO = "https://repository.officiele-overheidspublicaties.nl/bwb"


def nl_text(el):
    out = []

    def walk(e):
        tag = e.tag
        if tag in ("meta-data", "redactie", "jcis", "brondata"):
            return
        if tag == "row":
            out.append("\n" + " | ".join(re.sub(r"\s+", " ", "".join(c.itertext())).strip() for c in e.findall("entry")) + "\n")
            return
        if tag in ("al", "kop", "lid", "li", "lijst", "table", "artikel"):
            out.append("\n")
        out.append(re.sub(r"\s+", " ", e.text or ""))
        for c in e:
            walk(c)
            out.append(re.sub(r"\s+", " ", c.tail or ""))
        if tag in ("lidnr", "li.nr", "label", "nr"):
            out.append(" ")
        if tag in ("al", "kop", "lid", "li"):
            out.append("\n")

    walk(el)
    text = clean("".join(out))
    return re.sub(r"^(\d+[a-z]?|[a-z]\.|\d+°\.?)\n", r"\1 ", text, flags=re.M)  # "1\nDe belasting" -> "1 De belasting"


def build_nl():
    rows = []
    for (bwb, code), nums in NL.items():
        man = ET.fromstring(get(f"{REPO}/{bwb}/manifest.xml", f"nl/{bwb}.xml", fresh=True))
        views = {}
        for e in man.findall("expression"):
            m = e.find("metadata")
            f = lambda t: (m.findtext(t) or "").strip()
            views.setdefault(f("datum_inwerkingtreding"), []).append((f("zichtdatum_eind"), f("zichtdatum_start"), e.get("label"), f("einddatum")))
        picked = [(d, max(v)) for d, v in sorted(views.items()) if d <= TODAY]

        def load(item):
            d, (_, _, label, end) = item
            raw = get(f"{REPO}/{bwb}/{label}/xml/{bwb}_{label}.xml", f"nl/{bwb}_{label}.xml")
            found = {}
            for a in ET.fromstring(raw).iter("artikel"):
                num = (a.get("label") or "").replace("Artikel ", "")
                if num in nums and num not in found:
                    found[num] = nl_text(a)
            return d, day_after(end or OPEN), found

        with ThreadPoolExecutor(4) as pool:
            for d, end, found in pool.map(load, picked):
                for num, text in found.items():
                    rows.append((bwb, num, code, d, end, f"https://wetten.overheid.nl/{bwb}/{d}#Artikel{num}", text))
    return rows, [(b, n) for (b, _), ns in NL.items() for n in ns]


# --- HTML (Switzerland, Australia) -----------------------------------------------------------------------------------
class Blocks(HTMLParser):
    """Paragraphs as (class, text); a table row is one block with its cells joined by " | "; footnotes are dropped."""

    def __init__(self, footnote=None):
        super().__init__()
        self.blocks, self.buf, self.cls, self.row, self.skip, self.stack = [], [], "", None, 0, []
        self.footnote = footnote

    def flush(self):
        text = clean("".join(self.buf).replace("\n", " "))
        self.buf = []
        return text

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "img" and a.get("alt"):
            self.buf.append(f" {a['alt']} ")
        if tag in ("br", "img", "meta", "link", "hr", "input", "col"):
            return
        if self.skip:
            self.skip += 1
            return
        if self.footnote and self.footnote(tag, a):
            self.skip = 1
            return
        if tag == "tr":
            self.end_block()
            self.row = []
        elif tag in ("p", "h1", "h2", "h3", "h4", "h5", "h6", "dt", "dd", "li", "div") and self.row is None:
            self.end_block()
            self.cls = a.get("class", "")

    def end_block(self):
        text = self.flush()
        if text:
            self.blocks.append((self.cls, text))

    def handle_endtag(self, tag):
        if self.skip:
            self.skip -= 1
            return
        if tag in ("td", "th") and self.row is not None:
            self.row.append(self.flush())
        elif tag == "tr" and self.row is not None:
            text = " | ".join(c for c in self.row if c)
            if text:
                self.blocks.append(("row", text))
            self.row = None
        elif self.row is not None and tag == "p":
            self.buf.append(" ")
        elif tag in ("p", "h1", "h2", "h3", "h4", "h5", "h6", "dt", "dd", "li", "div"):
            self.end_block()

    def handle_data(self, data):
        if not self.skip:
            self.buf.append(data)


CH = {
    ("https://fedlex.data.admin.ch/eli/cc/1991/1184_1184_1184", "LIFD"): ["24", "26", "33", "33_a", "35", "36", "37_b", "38", "68", "71", "72"],
    ("https://fedlex.data.admin.ch/eli/cc/2009/615", "LTVA"): ["10", "25", "37"],
}
SPARQL = """PREFIX jolux: <http://data.legilux.public.lu/resource/ontology/jolux#>
SELECT ?from ?end ?file WHERE { ?c jolux:isMemberOf <%s> ; jolux:dateApplicability ?from ; jolux:isRealizedBy ?e .
 OPTIONAL { ?c jolux:dateEndApplicability ?end }
 ?e jolux:language <http://publications.europa.eu/resource/authority/language/FRA> ; jolux:isEmbodiedBy ?m .
 ?m jolux:userFormat <https://fedlex.data.admin.ch/vocabulary/user-format/html> ; jolux:isExemplifiedBy ?file . } ORDER BY ?from"""


def build_ch():
    rows = []
    for (act, code), nums in CH.items():
        q = urllib.parse.urlencode({"query": SPARQL % act}).encode()
        key = act.split("/cc/")[1].replace("/", "_")
        listing = get("https://fedlex.data.admin.ch/sparqlendpoint", f"ch/{key}.csv", q, {"Accept": "text/csv"}, fresh=True).decode()
        for r in csv.DictReader(io.StringIO(listing)):
            if r["from"] >= f"{date.today().year + 2}":
                continue
            html = get(r["file"], f"ch/{key}_{r['from']}.html")
            if html is None:
                continue
            html = html.decode("utf8")
            for num in nums:
                m = re.search(rf'<article id="art_{num}">(.*?)</article>', html, re.S)
                if not m:
                    continue
                p = Blocks(lambda tag, a: (tag == "a" and a.get("href", "").startswith("#fn")) or "footnotes" in a.get("class", ""))
                p.feed(m[1])
                p.end_block()
                url = f"https://www.fedlex.admin.ch/eli/cc/{act.split('/cc/')[1]}/{r['from'].replace('-', '')}/fr#art_{num}"
                rows.append((key, num.replace("_", ""), code, r["from"], day_after(r["end"] or OPEN), url, clean("\n".join(t for _, t in p.blocks))))
    return rows, [(a.split("/cc/")[1].replace("/", "_"), n.replace("_", "")) for (a, _), ns in CH.items() for n in ns]


# Only what a text alone can answer: a rate that an amending Act switches on later (the 2% Medicare levy was in the
# text from May 2013, for 2014-15 on), or a threshold raised after the fact for a past year, would read as right and be
# wrong. Hence no Medicare thresholds, and nothing before July 2018, when the rate tables began to name their years.
AU_FROM = "2018-07-01"
AU = {
    ("C2004A03348", "Income Tax Rates Act 1986"): ["3", "12", "23", "28", "Schedule 7", "Schedule 8"],
    ("C2004A03351", "Medicare Levy Act 1986"): ["6"],
    ("C2004A04402", "Superannuation Guarantee (Administration) Act 1992"): ["19", "17A"],
}
API = "https://api.prod.legislation.gov.au/v1"


def build_au():
    rows = []
    for (title, code), nums in AU.items():
        q = urllib.parse.urlencode({"$filter": f"titleId eq '{title}'", "$select": "start,end,registerId", "$top": 500})
        versions = json.loads(get(f"{API}/versions?{q}", f"au/{title}.json", fresh=True))["value"]
        q = urllib.parse.urlencode({"$filter": f"titleId eq '{title}' and format eq 'Epub'", "$select": "start", "$top": 500})
        held = {d["start"][:10] for d in json.loads(get(f"{API}/documents?{q}", f"au/{title}_docs.json", fresh=True))["value"]}

        def load(v):
            d = v["start"][:10]
            raw = get(f"https://www.legislation.gov.au/{title}/{d}/{d}/text/original/epub", f"au/{title}_{d}.epub")
            if raw is None:
                return d, (v["end"] or OPEN)[:10], {}
            z = zipfile.ZipFile(io.BytesIO(raw))
            p = Blocks()
            for n in sorted((n for n in z.namelist() if re.search(r"document_\d+\.x?html$", n)), key=lambda n: [int(x) for x in re.findall(r"\d+", n)]):
                p.feed(z.read(n).decode("utf8"))
                p.end_block()
            found, cur = {}, None
            for cls, text in p.blocks:
                if cls.startswith("ActHead5"):
                    m = re.match(r"(\d+[A-Z]*)\b", text)
                    cur = m[1] if m else None
                elif re.match(r"ActHead1\b", cls) and text.startswith("Schedule"):
                    m = re.match(r"Schedule (\d+[A-Z]*)", text)
                    cur = f"Schedule {m[1]}" if m else None
                elif re.match(r"ENotesHeading|ActHead[1-4]\b", cls) and not (cur or "").startswith("Schedule"):
                    cur = None
                elif cls.startswith("ENotesHeading"):
                    cur = None
                if cur in nums and not cls.startswith("Header"):
                    found.setdefault(cur, []).append(text)
            return d, (v["end"] or OPEN)[:10], found

        items = sorted((v for v in versions if v["start"][:10] in held and v["start"][:10] <= TODAY), key=lambda v: v["start"])
        with ThreadPoolExecutor(4) as pool:
            for d, end, found in pool.map(load, items):
                for num, blocks in found.items():
                    rows.append((title, num, code, d, end, f"https://www.legislation.gov.au/{title}/{d}/{d}/text", clean("\n".join(blocks))))
    return rows, [(t, n) for (t, _), ns in AU.items() for n in ns]


META = {
    "nl": {"name": "Netherlands", "law": "Income tax, corporate tax and VAT acts", "language": "en", "numbers": "nl", "currency": "EUR",
           "source": {"publisher": "Overheid.nl, Basiswettenbestand", "url": "https://wetten.overheid.nl/BWBR0011353/", "licence": "CC0 1.0", "short": "wetten.overheid.nl"},
           "coverage_until": NEXT_YEAR},
    "ch": {"name": "Suisse", "law": "Impôt fédéral direct (LIFD) et TVA (LTVA)", "language": "fr", "numbers": "fr", "currency": "CHF",
           "source": {"publisher": "Chancellerie fédérale, Fedlex", "url": "https://www.fedlex.admin.ch/eli/cc/1991/1184_1184_1184/fr", "licence": "Free reuse, commercial use included (Fedlex terms)", "short": "Fedlex"},
           "coverage_until": f"{date.today().year + 2}-01-01"},
    "au": {"name": "Australia", "law": "Income tax rates, Medicare levy and super acts", "language": "en", "numbers": "en", "currency": "AUD",
           "source": {"publisher": "Federal Register of Legislation", "url": "https://www.legislation.gov.au/C2004A03348/latest/text", "licence": f"CC BY 4.0. Based on content from the Federal Register of Legislation at {TODAY}, extracted and merged by section", "short": "legislation.gov.au"},
           "coverage_until": NEXT_YEAR},
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for iso in sys.argv[1:] or ["nl", "ch", "au"]:
        rows, order = {"nl": build_nl, "ch": build_ch, "au": build_au}[iso]()
        until = META[iso]["coverage_until"]
        # Claimed from the day every law in the collection is held.
        since = max(min(r[3] for r in rows if r[0] == act) for act in {r[0] for r in rows})
        since = max(since, AU_FROM) if iso == "au" else since
        merged = []
        for act, num, code, frm, to, url, text in sorted(rows, key=lambda r: (order.index((r[0], r[1])), r[3])):
            if not text or frm >= min(to, until) or to <= since:
                continue
            to = OPEN if to >= until else to  # still running where the collection stops; no later date is answered
            last = merged[-1] if merged else None
            if last and (last["act"], last["num"], last["text"]) == (act, num, text) and last["to"] == frm:
                last["to"] = to
            else:
                merged.append({"act": act, "num": num, "code": code, "from": frm, "to": to, "url": url, "text": text})
        versions, texts = {}, {}
        for i, v in enumerate(merged, 1):
            label = f"V{i:04d}"
            versions[label] = {"cid": f"{iso}-{v['act']}-{v['num']}".replace(" ", ""), "id": label, "num": v["num"], "code": v["code"], "debut": v["from"], "fin": v["to"], "url": v["url"]}
            texts[label] = v["text"]
        for a, b in zip(merged, merged[1:]):
            assert (a["act"], a["num"]) != (b["act"], b["num"]) or a["to"] <= b["from"], ("overlap", a["num"], a["from"], a["to"], b["from"])
        got = {(v["act"], v["num"]) for v in merged}
        corpus = {**META[iso], "built": TODAY, "coverage_from": since, "versions": versions, "texts": texts}
        (OUT / f"{iso}.json").write_text(json.dumps(corpus, ensure_ascii=False, indent=0) + "\n", encoding="utf8", newline="\n")
        print(iso, len(got), "articles", len(merged), "versions", sum(map(len, texts.values())), "chars", corpus["coverage_from"], "->", until, "| missing:", [n for n in order if n not in got])


if __name__ == "__main__":
    main()
