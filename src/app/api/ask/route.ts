import { askAsOf, type AsOfResult } from "@/lib/asof/pipeline";
import { scopeOf, articles } from "@/lib/asof/scope";
import { allowLive, hasSavantKey, liveDeadline, visitorOf } from "@/lib/asof/limit";
import { isIso, loadCorpus, outside } from "@/lib/asof/corpus";
import { MSG } from "@/lib/asof/messages";
import { buildFacts } from "@/lib/present/facts";
import { savedAnswer } from "@/lib/asof/saved";

export const maxDuration = 300;

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "1950-01-01" && d <= "2030-12-31";

export async function POST(req: Request) {
  const deadline = liveDeadline();
  const body = (await req.json().catch(() => ({}))) as { country?: string; date?: string; question?: string; live?: boolean; peek?: boolean };
  const iso = isIso(body.country) ? body.country : "fr";
  const c = await loadCorpus(iso);
  const M = MSG[c.language];
  if (!isDate(body.date)) return Response.json({ error: M.date }, { status: 400 });
  const date = body.date;

  const out = outside(date, iso);
  if (out) return Response.json({ error: "from" in out ? M.before(out.from) : M.beyond(out.until) }, { status: 422 });

  function factsFor(result: AsOfResult, question: string, date: string) {
    const cid = result.version ? c.versions[result.version.label]?.cid : undefined;
    const a = articles(iso).find((x) => x.cid === cid);
    const article = a && { ...a, versions: a.versions.map((l) => ({ label: l, from: c.versions[l].debut, to: c.versions[l].fin })) };
    return buildFacts(result, question, date, article, (l) => c.bodies[l]);
  }

  const question = (body.question ?? "").trim();
  if (question.length < 8 || question.length > 1000) return Response.json({ error: M.question }, { status: 400 });
  if (scopeOf(question, iso).outOfScope) return Response.json({ error: M.outOfScope(articles(iso).length) }, { status: 422 });
  if (!body.live || body.peek) {
    const saved = savedAnswer(iso, date, question);
    if (saved) return Response.json({ source: "recorded", recordedFor: saved.recordedFor, question, result: saved.result, facts: factsFor(saved.result, question, date) });
  }
  // A question link asks first whether the answer is recorded: never a live read, before any limit or Savant call.
  if (body.peek) return Response.json({ recorded: false });
  if (!hasSavantKey()) return Response.json({ error: M.noKey }, { status: 503 });
  if (!allowLive(visitorOf(req))) return Response.json({ error: M.busy }, { status: 429 });

  const result = await askAsOf({ question, date, country: iso, retries: Number(process.env.SAVANT_LIVE_RETRIES ?? 1), deadline });
  if (result.read.error && result.locate.error) return Response.json({ error: M.down }, { status: 503 });
  return Response.json({ source: "live", question, result, facts: factsFor(result, question, date) });
}
