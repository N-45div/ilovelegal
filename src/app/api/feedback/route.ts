// Reader feedback on an answer ("wrong", "confirmed against the official source"), stored by the agent in D1.
import { AGENT_URL, isIso } from "@/lib/asof/corpus";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { country?: string; kind?: string; article?: string; version?: string; message?: string };
  if (!isIso(b.country) || !["wrong", "confirmed"].includes(b.kind ?? "")) return Response.json({ error: "country and kind required" }, { status: 400 });
  const res = await fetch(`${AGENT_URL}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ iso: b.country, kind: b.kind, article: b.article?.slice(0, 40), version_from: b.version?.slice(0, 20), message: b.message?.slice(0, 2000) }),
  });
  return Response.json(await res.json().catch(() => ({ ok: res.ok })), { status: res.ok ? 200 : 502 });
}
