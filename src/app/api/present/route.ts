// Streams Savant's OpenUI Lang layout for a checked answer. The client renders it with the same component
// vocabulary (src/lib/present/spec.ts) and fills every figure from the facts, never from this text.
import { chatStream } from "@/lib/asof/savant";
import { allowLayout, hasSavantKey, visitorOf } from "@/lib/asof/limit";
import { PRESENT_SYSTEM, presentUser } from "@/lib/present/prompt";
import type { Facts } from "@/lib/present/facts";

export const maxDuration = 120;

export async function POST(req: Request) {
  const MAX_BYTES = 200_000; // facts are a few KB
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response("too large", { status: 413 });
  const raw = await req.text().catch(() => "");
  if (new TextEncoder().encode(raw).length > MAX_BYTES) return new Response("too large", { status: 413 });
  let facts: Facts | undefined;
  try {
    facts = (JSON.parse(raw) as { facts?: Facts }).facts;
  } catch {}
  if (!facts?.question || !facts.status) return new Response("facts required", { status: 400 });
  if (!hasSavantKey()) return new Response("Savant is not configured", { status: 503 });
  if (!allowLayout(visitorOf(req))) return new Response("busy", { status: 429 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctl) {
      try {
        for await (const d of chatStream(PRESENT_SYSTEM, presentUser(facts))) ctl.enqueue(enc.encode(d));
      } catch (e) {
        console.warn("[present]", (e as Error).message);
      }
      ctl.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
