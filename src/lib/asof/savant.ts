// SubQ Savant, called directly on SubQ's OpenAI-compatible API (https://api.subq.ai/v1). The site runs 1.4;
// SAVANT_MODEL names another checkpoint for a whole process (subq-savant-1.5), and one call can pass its own.
// Auth: SUBQ_API_KEY from console.subq.ai. AI_GATEWAY_API_KEY (Vercel AI Gateway) still works as a fallback.

export const MODEL = process.env.SAVANT_MODEL || "subq-savant-1.4";
const SUBQ = { endpoint: "https://api.subq.ai/v1/chat/completions", model: MODEL };
const GATEWAY = { endpoint: "https://ai-gateway.vercel.sh/v1/chat/completions", model: `subquadratic/${MODEL}` };

export const savantKey = () => process.env.SUBQ_API_KEY ?? process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN;

export type ChatResult = {
  text: string;
  usage: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  seconds: number;
  error?: string;
};

export type ChatOpts = {
  maxTokens?: number;
  retries?: number;
  /** Requests that share a long prefix (one country's corpus) share this key, so SubQ serves the prefix from cache. */
  cacheKey?: string;
  /** Epoch ms after which no call or retry is started and a running call is cut (a serverless request's limit). */
  deadline?: number;
  /** A SubQ model id for this call only (subq-savant-1.5); otherwise MODEL. */
  model?: string;
};

export async function chat(system: string, user: string, opts: ChatOpts = {}): Promise<ChatResult> {
  const direct = !!process.env.SUBQ_API_KEY;
  const key = savantKey();
  if (!key) throw new Error("Set SUBQ_API_KEY (console.subq.ai)");
  const api = direct ? SUBQ : GATEWAY;
  const body = JSON.stringify({
    model: opts.model ? (direct ? opts.model : `subquadratic/${opts.model}`) : api.model,
    // SubQ accepts only temperature 1 and rejects anything else; the gateway took 0 (the measured French runs).
    ...(direct ? {} : { temperature: 0 }),
    max_tokens: opts.maxTokens ?? 32000, // Savant reasons before answering: a 4k cap returned empty answers
    ...(direct && opts.cacheKey ? { prompt_cache_key: opts.cacheKey } : {}),
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  // Batch jobs (evals) can set SAVANT_RETRIES high to ride out capacity limits on long requests.
  const retries = opts.retries ?? Number(process.env.SAVANT_RETRIES ?? 4);
  let error = "";
  const t0 = Date.now();
  for (let attempt = 0; attempt <= retries; attempt++) {
    const t = Date.now();
    let wait = 0;
    try {
      const res = await fetch(api.endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          ...(direct && opts.cacheKey ? { "x-session-id": opts.cacheKey } : {}),
        },
        body,
        signal: AbortSignal.timeout(opts.deadline ? Math.max(1000, opts.deadline - Date.now()) : 30 * 60 * 1000),
      });
      if (res.ok) {
        const d = await res.json();
        return { text: d.choices?.[0]?.message?.content ?? "", usage: d.usage ?? {}, seconds: (Date.now() - t) / 1000 };
      }
      error = `HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`;
      if (res.status < 500 && res.status !== 429) break; // not worth retrying
      // Tokens-per-minute limit (5.5M on SubQ's start tier): wait out the minute.
      if (res.status === 429) wait = Math.max(Number(res.headers.get("retry-after") ?? 0) * 1000, 61_000);
    } catch (e) {
      error = `${(e as Error).name}: ${(e as Error).message}`;
    }
    const pause = wait || Math.min(30_000 * (attempt + 1), 300_000);
    if (opts.deadline && Date.now() + pause > opts.deadline) break; // no time left for another attempt
    if (attempt < retries) {
      console.warn(`[savant] attempt ${attempt + 1} failed after ${Math.round((Date.now() - t) / 1000)}s: ${error.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, pause));
    }
  }
  return { text: "", usage: {}, seconds: (Date.now() - t0) / 1000, error };
}

/** Stream a short completion (no corpus): yields text deltas as Savant writes them. */
export async function* chatStream(system: string, user: string, opts: { maxTokens?: number } = {}): AsyncGenerator<string> {
  const direct = !!process.env.SUBQ_API_KEY;
  const key = savantKey();
  if (!key) throw new Error("Set SUBQ_API_KEY (console.subq.ai)");
  const api = direct ? SUBQ : GATEWAY;
  const res = await fetch(api.endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: api.model,
      ...(direct ? { reasoning_effort: "low" } : { temperature: 0 }),
      max_tokens: opts.maxTokens ?? 8000,
      stream: true,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const data = line.replace(/^data:\s*/, "").trim();
      if (!line.startsWith("data:") || !data || data === "[DONE]") continue;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (delta) yield delta as string;
      } catch {
        /* keep-alive or partial line */
      }
    }
  }
}
