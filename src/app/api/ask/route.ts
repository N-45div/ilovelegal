import { askAsOf, TEXT, type AsOfResult } from "@/lib/asof/pipeline";
import { scopeOf, articles } from "@/lib/asof/scope";
import { allExamples, recordedAnswer } from "@/lib/asof/recorded";
import { allowLive, hasSavantKey, liveDeadline, visitorOf } from "@/lib/asof/limit";
import { isIso, loadCorpus, showEnd } from "@/lib/asof/corpus";
import { MSG } from "@/lib/asof/messages";
import { buildFacts } from "@/lib/present/facts";
import { savedAnswer } from "@/lib/asof/saved";

export const maxDuration = 300;

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "1950-01-01" && d <= "2030-12-31";

export async function POST(req: Request) {
  const deadline = liveDeadline();
  const body = (await req.json().catch(() => ({}))) as { country?: string; date?: string; question?: string; example?: string; live?: boolean };
  const iso = isIso(body.country) ? body.country : "fr";
  const c = await loadCorpus(iso);
  const M = MSG[c.language];
  if (!isDate(body.date)) return Response.json({ error: M.date }, { status: 400 });
  const date = body.date;

  function factsFor(result: AsOfResult, question: string, date: string) {
    const cid = result.version ? c.versions[result.version.label]?.cid : undefined;
    const a = articles(iso).find((x) => x.cid === cid);
    const article = a && { ...a, versions: a.versions.map((l) => ({ label: l, from: c.versions[l].debut, to: c.versions[l].fin })) };
    return buildFacts(result, question, date, article, (l) => c.bodies[l]);
  }

  // Recorded runs exist for the French examples only.
  const example = iso === "fr" && body.example ? allExamples().find((e) => e.id === body.example) : undefined;
  if (example && !body.live) {
    const rec = recordedAnswer(example.id, date);
    if (rec) {
      const v = rec.picked ? c.versions[rec.picked] : undefined;
      const result: AsOfResult = {
        country: "fr", status: rec.status, answer: rec.answer, answeredBy: rec.answeredBy,
        version: v && rec.picked ? { label: rec.picked, article: v.num, code: v.code, from: v.debut, to: showEnd(v.fin), text: c.bodies[rec.picked], url: v.url } : null,
        checks: { ...rec.checks, stale: false },
        read: rec.read, locate: { ...rec.locate, picked: rec.picked, reasked: rec.reasked },
        usage: { promptTokens: 0, cachedTokens: rec.cachedTokens, completionTokens: 0 },
      };
      const q = rec.prompt.split("\n\nForme de la réponse")[0];
      return Response.json({ source: "recorded", recordedFor: rec.date, question: q, result, facts: factsFor(result, q, rec.date) });
    }
  }

  const question = example ? example.template.replace("{date}", TEXT.fr.date(date)) : (body.question ?? "").trim();
  if (question.length < 8 || question.length > 1000) return Response.json({ error: M.question }, { status: 400 });
  if (scopeOf(question, iso).outOfScope) return Response.json({ error: M.outOfScope(articles(iso).length) }, { status: 422 });
  if (!body.live) {
    const saved = savedAnswer(iso, date, question);
    if (saved) return Response.json({ source: "recorded", recordedFor: saved.recordedFor, question, result: saved.result, facts: factsFor(saved.result, question, date) });
  }
  if (!hasSavantKey()) return Response.json({ error: M.noKey }, { status: 503 });
  if (!allowLive(visitorOf(req))) return Response.json({ error: M.busy }, { status: 429 });

  const result = await askAsOf({ question, date, country: iso, questionHasDate: !!example, retries: Number(process.env.SAVANT_LIVE_RETRIES ?? 1), deadline });
  if (result.read.error && result.locate.error) return Response.json({ error: M.down }, { status: 503 });
  return Response.json({ source: "live", question, result, facts: factsFor(result, question, date) });
}
