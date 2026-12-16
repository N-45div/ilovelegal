// SubQ Savant 1.4 through the Vercel AI Gateway (OpenAI-compatible chat completions).
// Auth: AI_GATEWAY_API_KEY locally; on Vercel the deployment's OIDC token works too.

const ENDPOINT = "https://ai-gateway.vercel.sh/v1/chat/completions";
export const MODEL = "subquadratic/subq-savant-1.4";

export type ChatResult = {
  text: string;
  usage: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  seconds: number;
  error?: string;
};

export async function chat(system: string, user: string, opts: { maxTokens?: number; retries?: number } = {}): Promise<ChatResult> {
  const key = process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN;
  if (!key) throw new Error("Set AI_GATEWAY_API_KEY (or deploy on Vercel with OIDC)");
  const body = JSON.stringify({
    model: MODEL,
    temperature: 0,
    max_tokens: opts.maxTokens ?? 32000, // Savant reasons before answering: a 4k cap returned empty answers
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
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(30 * 60 * 1000),
      });
      if (res.ok) {
        const d = await res.json();
        return { text: d.choices?.[0]?.message?.content ?? "", usage: d.usage ?? {}, seconds: (Date.now() - t) / 1000 };
      }
      error = `HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`;
      if (res.status < 500 && res.status !== 429) break; // not worth retrying
    } catch (e) {
      error = `${(e as Error).name}: ${(e as Error).message}`;
    }
    if (attempt < retries) {
      console.warn(`[savant] attempt ${attempt + 1} failed after ${Math.round((Date.now() - t) / 1000)}s: ${error.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, Math.min(30_000 * (attempt + 1), 300_000)));
    }
  }
  return { text: "", usage: {}, seconds: (Date.now() - t0) / 1000, error };
}
