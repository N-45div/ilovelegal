// The law's own text at once, while Savant reads: the section a question names (or whose heading it spells out),
// as it stood on the date. No model: a lookup in the corpus. It is the source text, not the answer.
import { isIso, loadCorpus, inForceVersionOf, showEnd } from "@/lib/asof/corpus";
import { headingOf, matchHeading, scopeOf } from "@/lib/asof/scope";
import { MSG } from "@/lib/asof/messages";

const MAX = 20_000; // characters of text returned; the full version is at /api/version
const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "1950-01-01" && d <= "2030-12-31";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const country = p.get("country");
  const iso = isIso(country) ? country : "fr";
  const c = await loadCorpus(iso);
  const M = MSG[c.language];
  const date = p.get("date");
  if (!isDate(date)) return Response.json({ error: M.date }, { status: 400 });
  const question = (p.get("q") ?? "").trim();
  if (question.length < 8 || question.length > 1000) return Response.json({ error: M.question }, { status: 400 });

  const scope = scopeOf(question, iso);
  const heading = scope.article || scope.outOfScope ? null : matchHeading(question, iso);
  const article = scope.article ?? heading?.article;
  const label = article ? inForceVersionOf(article.cid, date, iso) : null;
  if (!article || !label) return Response.json({ match: null });
  const v = c.versions[label];
  const body = c.bodies[label] ?? "";
  return Response.json({
    match: {
      section: v.num, code: v.code, heading: heading?.heading ?? headingOf(label, iso), how: scope.article ? "named" : "heading",
      label, from: v.debut, to: showEnd(v.fin, c.language), editions: v.editions, url: v.url,
      text: body.slice(0, MAX), cut: body.length > MAX, length: body.length,
    },
  });
}
