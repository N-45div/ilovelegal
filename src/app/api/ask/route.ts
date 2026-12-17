import { askAsOf, frDate } from "@/lib/asof/pipeline";
import { scopeOf } from "@/lib/asof/scope";
import { allExamples, recordedAnswer } from "@/lib/asof/recorded";
import { allowLive, hasSavantKey, visitorOf } from "@/lib/asof/limit";

export const maxDuration = 300;

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "1950-01-01" && d <= "2030-12-31";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { date?: string; question?: string; example?: string; live?: boolean };
  if (!isDate(body.date)) return Response.json({ error: "Choisissez une date entre 1950 et 2030." }, { status: 400 });
  const date = body.date;

  const example = body.example ? allExamples().find((e) => e.id === body.example) : undefined;
  if (example && !body.live) {
    const rec = recordedAnswer(example.id, date);
    if (rec) return Response.json({ source: "recorded", recordedFor: rec.date, record: rec });
  }

  const question = example ? example.template.replace("{date}", frDate(date)) : (body.question ?? "").trim();
  if (question.length < 8 || question.length > 1000) return Response.json({ error: "Posez une question (8 à 1 000 caractères)." }, { status: 400 });
  if (scopeOf(question).outOfScope)
    return Response.json({ error: "Cet article ne fait pas partie des 33 articles du corpus : nous ne répondons pas sans le texte." }, { status: 422 });
  if (!hasSavantKey()) return Response.json({ error: "Savant n'est pas configuré sur ce serveur." }, { status: 503 });
  if (!allowLive(visitorOf(req))) return Response.json({ error: "Trop de questions en direct : réessayez dans quelques minutes." }, { status: 429 });

  const result = await askAsOf({ question, date, questionHasDate: !!example, retries: Number(process.env.SAVANT_LIVE_RETRIES ?? 1) });
  if (result.read.error && result.locate.error)
    return Response.json({ error: "Savant est indisponible pour le moment (capacité). Réessayez dans quelques minutes ; aucune réponse n'est inventée." }, { status: 503 });
  return Response.json({ source: "live", question, result });
}
