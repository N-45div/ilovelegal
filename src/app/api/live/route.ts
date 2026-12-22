// Live answers through the Monid tool agent (src/lib/live/agent.ts), streamed as NDJSON: one line per step, then
// the result. Answers are cached per instance for six hours, so a repeated question costs nothing.
import { liveAnswer, type LiveEvent, type LiveResult } from "@/lib/live/agent";
import { canSpend, hasMonidKey } from "@/lib/live/monid";
import { allowLive, hasSavantKey, liveDeadline, visitorOf } from "@/lib/asof/limit";
import { keyOf } from "@/lib/asof/saved";

export const maxDuration = 300;

const cache = new Map<string, { at: number; events: LiveEvent[] }>();
const TTL = 6 * 3600 * 1000;
const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { country?: string; question?: string; asOf?: string };
  const country = (body.country ?? "").trim();
  const question = (body.question ?? "").trim();
  if (!country || country.length > 80) return Response.json({ error: "Pick a country." }, { status: 400 });
  if (question.length < 8 || question.length > 500) return Response.json({ error: "Ask a question (8 to 500 characters)." }, { status: 400 });
  const asOf = isDate(body.asOf) ? body.asOf : undefined;
  if (!hasMonidKey() || !hasSavantKey()) return Response.json({ error: "Live answers are not configured on this server." }, { status: 503 });

  const key = `${country}|${asOf ?? ""}|${keyOf(question)}`;
  const hit = cache.get(key);
  const fresh = hit && Date.now() - hit.at < TTL ? hit.events : null;
  if (!fresh) {
    if (!allowLive(visitorOf(req))) return Response.json({ error: "Too many live questions from you just now. Try again in a few minutes." }, { status: 429 });
    if (!canSpend()) return Response.json({ error: "Today's budget for live tool calls is used up. Try again tomorrow." }, { status: 429 });
  }

  const deadline = liveDeadline();
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: LiveEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      if (fresh) {
        for (const e of fresh) send(e.type === "result" ? { type: "result", result: { ...e.result, cached: true } as LiveResult } : e);
        controller.close();
        return;
      }
      const events: LiveEvent[] = [];
      try {
        for await (const e of liveAnswer({ country, question, asOf, deadline })) {
          events.push(e);
          // The provider's own error text goes to the log, not to the visitor.
          if (e.type === "error" && e.detail) console.error("[live]", e.detail.slice(0, 200));
          send(e.type === "error" ? { type: "error", message: e.message } : e);
        }
        if (events.some((e) => e.type === "result")) cache.set(key, { at: Date.now(), events });
      } catch (e) {
        send({ type: "error", message: "The live agent failed. Try again in a minute." });
        console.error("[live]", (e as Error).message);
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
