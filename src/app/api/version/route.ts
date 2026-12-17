import { isIso, loadCorpus, showEnd } from "@/lib/asof/corpus";
import { MSG } from "@/lib/asof/messages";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const country = q.get("country");
  const iso = isIso(country) ? country : "fr";
  const c = await loadCorpus(iso);
  const label = q.get("label") ?? "";
  const v = c.versions[label];
  if (!v) return Response.json({ error: MSG[c.language].version }, { status: 404 });
  return Response.json({
    country: iso, label, article: v.num, code: v.code, from: v.debut, to: showEnd(v.fin, c.language),
    legiId: v.id, editions: v.editions, url: v.url, text: c.bodies[label],
  });
}
