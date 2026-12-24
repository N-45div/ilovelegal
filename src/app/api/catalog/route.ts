// What a country holds: its sections and their versions (no text), for the date picker, timelines and scope.
import { isIso, loadCorpus } from "@/lib/asof/corpus";
import { articles } from "@/lib/asof/scope";

export async function GET(req: Request) {
  const country = new URL(req.url).searchParams.get("country");
  const iso = isIso(country) ? country : "fr";
  const c = await loadCorpus(iso);
  return Response.json({
    country: iso, name: c.name, law: c.law, language: c.language, currency: c.currency,
    source: c.source, snapshot: c.snapshot, editions: c.editions,
    from: c.coverage_from, until: c.coverage_until,
    articles: articles(iso).map((a) => ({
      cid: a.cid, num: a.num, code: a.code,
      versions: a.versions.map((l) => ({ label: l, from: c.versions[l].debut, to: c.versions[l].fin, editions: c.versions[l].editions, url: c.versions[l].url })),
    })),
  });
}
