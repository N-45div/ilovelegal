import { whatChanged } from "@/lib/asof/changes";
import { isIso, loadCorpus, outside } from "@/lib/asof/corpus";
import { recordedChanges } from "@/lib/asof/recorded";
import { allowLive, hasSavantKey, liveDeadline, visitorOf } from "@/lib/asof/limit";
import { MSG } from "@/lib/asof/messages";

export const maxDuration = 300;

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export async function POST(req: Request) {
  const deadline = liveDeadline();
  const b = (await req.json().catch(() => ({}))) as { country?: string; cid?: string; from?: string; to?: string; focus?: string; live?: boolean };
  const iso = isIso(b.country) ? b.country : "fr";
  const c = await loadCorpus(iso);
  const M = MSG[c.language];
  if (!b.cid || !Object.values(c.versions).some((v) => v.cid === b.cid)) return Response.json({ error: M.article }, { status: 400 });
  if (!isDate(b.from) || !isDate(b.to) || b.from >= b.to) return Response.json({ error: M.dates }, { status: 400 });

  const out = outside(b.from, iso) ?? outside(b.to, iso);
  if (out) return Response.json({ error: "from" in out ? M.before(out.from) : M.beyond(out.until) }, { status: 422 });

  if (!b.live) {
    const rec = recordedChanges(b.cid, b.from, b.to, iso);
    if (rec) return Response.json({ source: "recorded", result: rec });
  }
  if (!hasSavantKey()) return Response.json({ error: M.noKey }, { status: 503 });
  if (!allowLive(visitorOf(req))) return Response.json({ error: M.busy }, { status: 429 });

  const result = await whatChanged({ cid: b.cid, from: b.from, to: b.to, focus: b.focus?.slice(0, 300), country: iso, deadline });
  if (result.error && !result.raw) return Response.json({ error: M.down, result }, { status: 503 });
  return Response.json({ source: "live", result });
}
