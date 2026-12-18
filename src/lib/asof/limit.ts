import { savantKey } from "./savant";

// Live Savant calls are slow (30-90 s) and shared: a small per-visitor budget per instance.
const WINDOW_MS = 10 * 60 * 1000;

function limiter(max: number) {
  const hits = new Map<string, number[]>();
  return (visitor: string): boolean => {
    const now = Date.now();
    // Forget visitors with no call in the window, so the map stays small.
    if (hits.size > 1000) for (const [k, ts] of hits) if (!ts.some((t) => now - t < WINDOW_MS)) hits.delete(k);
    const recent = (hits.get(visitor) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= max) return false;
    hits.set(visitor, [...recent, now]);
    return true;
  };
}

/** Full-corpus reads (ask, changes). */
export const allowLive = limiter(Number(process.env.LIVE_CALLS_PER_10_MIN ?? 6));
/** Layout generation is small but still a Savant call: every answer, recorded ones included, makes one. */
export const allowLayout = limiter(Number(process.env.LAYOUT_CALLS_PER_10_MIN ?? 40));

/**
 * A live request must finish inside the host's function limit (Vercel: maxDuration 300 s): Savant calls stop at
 * this deadline and the route answers "try again" instead of being cut off. LIVE_DEADLINE_S overrides; locally none.
 */
export function liveDeadline(): number | undefined {
  const s = Number(process.env.LIVE_DEADLINE_S ?? (process.env.VERCEL ? 270 : 0));
  return s > 0 ? Date.now() + s * 1000 : undefined;
}

export const visitorOf = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";

export const hasSavantKey = () => !!savantKey();
