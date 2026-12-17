// Live Savant calls are slow (30-90 s) and shared: a small per-visitor budget per instance.
const hits = new Map<string, number[]>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX = Number(process.env.LIVE_CALLS_PER_10_MIN ?? 6);

export function allowLive(visitor: string): boolean {
  const now = Date.now();
  const recent = (hits.get(visitor) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX) return false;
  hits.set(visitor, [...recent, now]);
  return true;
}

export const visitorOf = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";

export const hasSavantKey = () => !!(process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN);
