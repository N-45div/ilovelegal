import { whatChanged } from "@/lib/asof/changes";
import { corpus } from "@/lib/asof/corpus";
import { recordedChanges } from "@/lib/asof/recorded";
import { allowLive, hasSavantKey, visitorOf } from "@/lib/asof/limit";

export const maxDuration = 300;

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { cid?: string; from?: string; to?: string; focus?: string; live?: boolean };
  if (!b.cid || !Object.values(corpus().versions).some((v) => v.cid === b.cid))
    return Response.json({ error: "Article inconnu." }, { status: 400 });
  if (!isDate(b.from) || !isDate(b.to) || b.from >= b.to) return Response.json({ error: "Choisissez deux dates dans l'ordre." }, { status: 400 });

  if (!b.live) {
    const rec = recordedChanges(b.cid, b.from, b.to);
    if (rec) return Response.json({ source: "recorded", result: rec });
  }
  if (!hasSavantKey()) return Response.json({ error: "Savant n'est pas configuré sur ce serveur." }, { status: 503 });
  if (!allowLive(visitorOf(req))) return Response.json({ error: "Trop de questions en direct : réessayez dans quelques minutes." }, { status: 429 });

  const result = await whatChanged({ cid: b.cid, from: b.from, to: b.to, focus: b.focus?.slice(0, 300) });
  if (result.error && !result.raw)
    return Response.json({ error: "Savant est indisponible pour le moment (capacité). Réessayez dans quelques minutes.", result }, { status: 503 });
  return Response.json({ source: "live", result });
}
