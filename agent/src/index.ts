// ilovelegal agent: builds each country's dated-law corpus into D1, checks it, serves it, and takes reader feedback.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { fetchSection, type Section } from "./govinfo";
import us from "../../kb/countries/us.json";

type Country = typeof us;
const KB: Record<string, Country> = { us };

export interface Env {
  DB: D1Database;
  BUILD: Workflow;
  ADMIN_TOKEN: string;
}

type Params = { iso: string };
const now = () => new Date().toISOString();

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

const range = (eds: number[]) => (eds.length === 1 ? `${eds[0]}` : `${eds[0]}–${eds[eds.length - 1]}`);

export class BuildCountry extends WorkflowEntrypoint<Env, Params> {
  async run(event: WorkflowEvent<Params>, step: WorkflowStep) {
    const { iso } = event.payload;
    const c = KB[iso];
    if (!c) throw new Error(`no kb entry for ${iso}`);
    const runId = event.instanceId;
    const sections = c.sections as unknown as Record<string, Section>;

    await step.do("start", async () => {
      await this.env.DB.batch([
        this.env.DB.prepare("INSERT OR REPLACE INTO runs (id, iso, started_at, status) VALUES (?, ?, ?, 'running')").bind(runId, iso, now()),
        this.env.DB.prepare(
          "INSERT INTO countries (iso, name, tier, config, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(iso) DO UPDATE SET name=excluded.name, config=excluded.config",
        ).bind(iso, c.name, c.tier, JSON.stringify(c), now()),
        this.env.DB.prepare("DELETE FROM notes WHERE iso = ? AND origin = 'kb'").bind(iso),
        ...c.notes.map((n) => this.env.DB.prepare("INSERT INTO notes (iso, text, origin, created_at) VALUES (?, ?, 'kb', ?)").bind(iso, n, now())),
      ]);
      return true;
    });

    const perArticle: Record<string, { versions: number; chars: number; absent: number[] }> = {};
    for (const [article, sec] of Object.entries(sections)) {
      // 1. Fetch every edition of this article (editions are immutable: skip what is already stored).
      // The free plan allows ~50 outside requests per run: fetch 10 editions, then pause so the Workflow resumes as a fresh run.
      for (let i = 0; i < c.editions.length; i += 10) {
        await Promise.all(
          c.editions.slice(i, i + 10).map((ed) =>
            step.do(`fetch ${article} ${ed}`, { retries: { limit: 4, delay: "15 seconds", backoff: "exponential" }, timeout: "2 minutes" }, async () => {
              const have = await this.env.DB.prepare("SELECT 1 FROM snapshots WHERE iso=? AND article=? AND edition=?").bind(iso, article, ed).first();
              if (have) return "cached";
              const f = await fetchSection(ed, sec, c.names_without_subtitle);
              await this.env.DB.prepare("INSERT OR REPLACE INTO snapshots (iso, article, edition, status, url, sha, text, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(iso, article, ed, f.status, f.url, f.text ? await sha(f.text) : "", f.text, now())
                .run();
              return f.status;
            }),
          ),
        );
        await step.sleep(`pause ${article} ${i}`, "2 seconds");
      }
      // 2. Merge consecutive identical snapshots into versions dated by the snapshot (1 January after the edition year).
      perArticle[article] = await step.do(`versions ${article}`, async () => {
        const { results } = await this.env.DB.prepare("SELECT edition, status, sha, url FROM snapshots WHERE iso=? AND article=? ORDER BY edition")
          .bind(iso, article)
          .all<{ edition: number; status: string; sha: string; url: string }>();
        const groups: { sha: string; eds: number[]; url: string }[] = [];
        const absent: number[] = [];
        for (const r of results) {
          if (r.status !== "ok") { absent.push(r.edition); groups.push({ sha: "", eds: [r.edition], url: r.url }); continue; }
          const g = groups[groups.length - 1];
          if (g && g.sha === r.sha) g.eds.push(r.edition);
          else groups.push({ sha: r.sha, eds: [r.edition], url: r.url });
        }
        const stmts: D1PreparedStatement[] = [this.env.DB.prepare("DELETE FROM versions WHERE iso=? AND article=?").bind(iso, article)];
        let chars = 0, n = 0;
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i];
          if (!g.sha) continue;
          const from = `${g.eds[0] + 1}-01-01`;
          const until = i + 1 < groups.length ? `${groups[i + 1].eds[0] + 1}-01-01` : c.coverage_until;
          const row = await this.env.DB.prepare("SELECT text FROM snapshots WHERE iso=? AND article=? AND edition=?").bind(iso, article, g.eds[0]).first<{ text: string }>();
          chars += row!.text.length; n++;
          stmts.push(
            this.env.DB.prepare("INSERT INTO versions (iso, article, valid_from, valid_until, editions, url, sha, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
              .bind(iso, article, from, until, range(g.eds), g.url, g.sha, row!.text),
          );
        }
        await this.env.DB.batch(stmts);
        return { versions: n, chars, absent };
      });
    }

    // 3. Check the whole corpus and record the report.
    await step.do("check", async () => {
      const arts = Object.values(perArticle);
      const chars = arts.reduce((a, x) => a + x.chars, 0);
      const report = {
        articles: arts.length,
        versions: arts.reduce((a, x) => a + x.versions, 0),
        empty_articles: Object.entries(perArticle).filter(([, x]) => x.versions === 0).map(([a]) => a),
        not_yet_enacted: Object.fromEntries(Object.entries(perArticle).filter(([, x]) => x.absent.length).map(([a, x]) => [a, range(x.absent)])),
        chars,
        est_tokens: Math.round(chars / 3.65), // ratio measured on the French corpus
        context_tokens: 4_194_304,
        fits_context: chars / 3.65 < 3_900_000,
        editions: c.editions.length,
        missing_editions_note: c.notes[0],
      };
      await this.env.DB.batch([
        this.env.DB.prepare("UPDATE runs SET finished_at=?, status='done', report=? WHERE id=?").bind(now(), JSON.stringify(report), runId),
        this.env.DB.prepare("UPDATE countries SET stats=?, updated_at=? WHERE iso=?").bind(JSON.stringify(report), now(), iso),
      ]);
      return report;
    });
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" } });

const human = (d: string) => (d >= "2999" ? "to date" : d);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const [, a, b] = url.pathname.split("/");

    if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST", "access-control-allow-headers": "content-type" } });

    if (req.method === "GET" && a === "countries") {
      const { results } = await env.DB.prepare("SELECT iso, name, tier, stats, updated_at FROM countries").all();
      return json(results.map((r: any) => ({ ...r, stats: r.stats ? JSON.parse(r.stats) : null })));
    }

    // Whole corpus in the format the AsOf pipeline reads: labelled versions plus one history text.
    if (req.method === "GET" && a === "corpus" && b) {
      const c = KB[b];
      if (!c) return json({ error: "unknown country" }, 404);
      const order = Object.keys(c.sections);
      const { results } = await env.DB.prepare("SELECT article, valid_from, valid_until, editions, url, text FROM versions WHERE iso=?").bind(b).all<any>();
      results.sort((x, y) => order.indexOf(x.article) - order.indexOf(y.article) || x.valid_from.localeCompare(y.valid_from));
      const versions: Record<string, unknown> = {};
      const parts: string[] = [];
      results.forEach((r, i) => {
        const label = `V${String(i + 1).padStart(4, "0")}`;
        versions[label] = { cid: `${b}-${r.article}`, id: label, num: r.article, code: "26 U.S.C.", debut: r.valid_from, fin: r.valid_until, editions: r.editions, url: r.url };
        parts.push(`=== [${label}] 26 U.S.C. § ${r.article} — as it stood on 1 January ${r.valid_from.slice(0, 4)} (edition${r.editions.includes("–") ? "s" : ""} ${r.editions}), until ${human(r.valid_until)} ===\n${r.text}\n`);
      });
      return json({ iso: b, name: c.name, law: c.law, source: c.source, snapshot: c.snapshot, versions, history: parts.join("\n") });
    }

    if (req.method === "GET" && a === "kb" && b) {
      const notes = await env.DB.prepare("SELECT text, origin, created_at FROM notes WHERE iso=? ORDER BY id").bind(b).all();
      const fb = await env.DB.prepare("SELECT kind, status, COUNT(*) AS n FROM feedback WHERE iso=? GROUP BY kind, status").bind(b).all();
      const runs = await env.DB.prepare("SELECT id, started_at, finished_at, status, report FROM runs WHERE iso=? ORDER BY started_at DESC LIMIT 5").bind(b).all();
      return json({ config: KB[b] ?? null, notes: notes.results, feedback: fb.results, runs: runs.results });
    }

    // Reader feedback: "this is wrong", "I confirmed it against the official source", "better source".
    if (req.method === "POST" && a === "feedback") {
      const body = (await req.json().catch(() => null)) as any;
      const kinds = ["wrong", "confirmed", "source"];
      if (!body || !KB[body.iso] && body.iso !== "fr" || !kinds.includes(body.kind)) return json({ error: "iso and kind (wrong|confirmed|source) required" }, 400);
      const msg = typeof body.message === "string" ? body.message.slice(0, 2000) : null;
      await env.DB.prepare("INSERT INTO feedback (iso, article, version_from, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(body.iso, body.article ?? null, body.version_from ?? null, body.kind, msg, now())
        .run();
      return json({ ok: true });
    }

    if (req.method === "POST" && a === "build" && b) {
      if (req.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "unauthorized" }, 401);
      if (!KB[b]) return json({ error: "unknown country" }, 404);
      const inst = await env.BUILD.create({ params: { iso: b } });
      return json({ id: inst.id });
    }

    if (req.method === "GET" && a === "build" && b) {
      const inst = await env.BUILD.get(b);
      return json(await inst.status());
    }

    return json({ service: "ilovelegal-agent", endpoints: ["GET /countries", "GET /corpus/:iso", "GET /kb/:iso", "POST /feedback", "POST /build/:iso"] });
  },

  // Daily: rebuild every country (fetched editions are cached, so only new or changed pages cost anything).
  async scheduled(_e: ScheduledController, env: Env) {
    for (const iso of Object.keys(KB)) await env.BUILD.create({ params: { iso } });
  },
};
