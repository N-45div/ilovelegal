import { corpus, showEnd } from "@/lib/asof/corpus";

export async function GET(req: Request) {
  const label = new URL(req.url).searchParams.get("label") ?? "";
  const { versions, bodies } = corpus();
  const v = versions[label];
  if (!v) return Response.json({ error: "Version inconnue." }, { status: 404 });
  return Response.json({ label, article: v.num, code: v.code, from: v.debut, to: showEnd(v.fin), legiId: v.id, text: bodies[label] });
}
