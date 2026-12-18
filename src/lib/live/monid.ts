// Monid (https://monid.ai): one API for many third-party data tools. The live agent discovers which tools exist,
// then runs a web search, a page fetch or a US-statute lookup through it, paying per call from the wallet.
// Docs: https://docs.monid.ai/api/overview.html. Auth: MONID_API_KEY (app.monid.ai/access/api-keys).

const API = "https://api.monid.ai";
export const hasMonidKey = () => !!process.env.MONID_API_KEY;

export type ToolCall = {
  provider: string;
  endpoint: string;
  /** What the agent used it for, shown in the UI. */
  purpose: string;
  ok: boolean;
  costUsd: number;
  ms: number;
  error?: string;
};

type Run = {
  runId?: string;
  status?: string;
  output?: unknown;
  providerResponse?: { httpStatus?: number; error?: unknown };
  billing?: { reportedCost?: { value?: number } };
  code?: number;
  message?: string;
};

// Spending cap per server instance and UTC day: every visitor's question costs real money.
let day = "";
let spent = 0;
const budget = () => Number(process.env.MONID_DAILY_USD ?? 3);
export function canSpend(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; spent = 0; }
  return spent < budget();
}

const headers = () => ({ Authorization: `Bearer ${process.env.MONID_API_KEY}`, "Content-Type": "application/json" });

/** POST /v1/discover: which tools Monid offers for a task (free). */
export async function discover(query: string, limit = 5): Promise<{ provider: string; endpoint: string; description: string }[]> {
  const res = await fetch(`${API}/v1/discover`, { method: "POST", headers: headers(), body: JSON.stringify({ query, limit }), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Monid discover: HTTP ${res.status}`);
  const d = (await res.json()) as { results?: { provider: string; endpoint: string; description: string }[] };
  return d.results ?? [];
}

/** POST /v1/run, then poll /v1/runs/:id for asynchronous providers, until done or the deadline. */
export async function runTool<T = unknown>(provider: string, endpoint: string, input: unknown, purpose: string, deadline?: number): Promise<{ output: T | null; call: ToolCall }> {
  const t0 = Date.now();
  const left = () => Math.max(1000, (deadline ?? t0 + 120_000) - Date.now());
  const call: ToolCall = { provider, endpoint, purpose, ok: false, costUsd: 0, ms: 0 };
  try {
    let res = await fetch(`${API}/v1/run`, { method: "POST", headers: headers(), body: JSON.stringify({ provider, endpoint, input }), signal: AbortSignal.timeout(left()) });
    let run = (await res.json()) as Run;
    while (res.status === 202 || run.status === "RUNNING" || run.status === "PENDING") {
      if (!run.runId || left() <= 1000) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 1200));
      res = await fetch(`${API}/v1/runs/${run.runId}`, { headers: headers(), signal: AbortSignal.timeout(left()) });
      run = (await res.json()) as Run;
    }
    call.costUsd = (run.billing?.reportedCost?.value ?? 0) / 1e6;
    spent += call.costUsd;
    const http = run.providerResponse?.httpStatus ?? res.status;
    if (!res.ok || run.status === "FAILED" || http >= 400) throw new Error(run.message ?? `provider HTTP ${http}`);
    call.ok = true;
    return { output: (run.output ?? null) as T | null, call };
  } catch (e) {
    call.error = (e as Error).message.slice(0, 200);
    return { output: null, call };
  } finally {
    call.ms = Date.now() - t0;
  }
}
