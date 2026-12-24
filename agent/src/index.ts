// ilovelegal agent: builds each country's dated-law corpus into D1, checks it, serves it, and takes reader feedback.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { fetchSection, type Section } from "./govinfo";
import us from "../../kb/countries/us.json";
import fr from "../../kb/countries/fr.json";

type Country = typeof us;
const BUILT: Record<string, Country> = { us };                       // countries the agent fetches itself
const KB: Record<string, { name: string; tier: string; notes: string[]; [k: string]: unknown }> = { us, fr }; // every country it serves
const SITE_LAW = new Set(["nl", "ch", "au"]); // shipped with the site (data/law): only reader feedback comes here

export interface Env {
  DB: D1Database;
  BUILD: Workflow;
  FETCH: Workflow;
  ADMIN_TOKEN: string;
}

type Params = { iso: string };
type FetchParams = { iso: string; article: string; editions: number[] };
const CHUNK = 6; // editions per child run: a missing page costs up to 4 requests (2 names × redirect), so 6 stays under the free plan's ~50 per run

/** Child run: fetch some editions of one article into snapshots (skips what is stored: editions never change). */
export class FetchArticle extends WorkflowEntrypoint<Env, FetchParams> {
  async run(event: WorkflowEvent<FetchParams>, step: WorkflowStep) {
    const { iso, article, editions } = event.payload;
    const c = BUILT[iso];
    const sec = (c.sections as unknown as Record<string, Section>)[article];
    for (const ed of editions) {
      await step.do(`fetch ${ed}`, { retries: { limit: 4, delay: "15 seconds", backoff: "exponential" }, timeout: "2 minutes" }, async () => {
        const have = await this.env.DB.prepare("SELECT 1 FROM snapshots WHERE iso=? AND article=? AND edition=?").bind(iso, article, ed).first();
        if (have) return "cached";
        const f = await fetchSection(ed, sec, c.names_without_subtitle);
        await this.env.DB.prepare("INSERT OR REPLACE INTO snapshots (iso, article, edition, status, url, sha, text, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(iso, article, ed, f.status, f.url, f.text ? await sha(f.text) : "", f.text, now())
          .run();
        return f.status;
      });
    }
  }
}
const now = () => new Date().toISOString();

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

const range = (eds: number[]) => (eds.length === 1 ? `${eds[0]}` : `${eds[0]}–${eds[eds.length - 1]}`);

export class BuildCountry extends WorkflowEntrypoint<Env, Params> {
  async run(event: WorkflowEvent<Params>, step: WorkflowStep) {
    const { iso } = event.payload;
    const c = BUILT[iso];
    if (!c) throw new Error(`no adapter for ${iso}`);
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
        // Sections dropped from the kb leave the corpus too.
        this.env.DB.prepare(`DELETE FROM versions WHERE iso = ? AND article NOT IN (${Object.keys(sections).map(() => "?").join(",")})`).bind(iso, ...Object.keys(sections)),
      ]);
      return true;
    });

    // 1. Fetch: hand every missing (article, editions) chunk to a child run, then wait until all snapshots are in.
    const want = Object.keys(sections).length * c.editions.length;
    await step.do("spawn fetchers", async () => {
      const { results } = await this.env.DB.prepare("SELECT article, edition FROM snapshots WHERE iso=?").bind(iso).all<{ article: string; edition: number }>();
      const have = new Set(results.map((r) => `${r.article}|${r.edition}`));
      const batch: { params: FetchParams }[] = [];
      for (const article of Object.keys(sections)) {
        const missing = c.editions.filter((ed) => !have.has(`${article}|${ed}`));
        for (let i = 0; i < missing.length; i += CHUNK) batch.push({ params: { iso, article, editions: missing.slice(i, i + CHUNK) } });
      }
      for (let i = 0; i < batch.length; i += 50) await this.env.FETCH.createBatch(batch.slice(i, i + 50));
      return batch.length;
    });
    for (let i = 0; i < 90; i++) {
      const got = await step.do(`count ${i}`, async () =>
        (await this.env.DB.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE iso=?").bind(iso).first<{ n: number }>())!.n);
      if (got >= want) break;
      await step.sleep(`wait ${i}`, "40 seconds");
    }

    const perArticle: Record<string, { versions: number; chars: number; absent: number[] }> = {};
    for (const [article] of Object.entries(sections)) {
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

// The corpus is served in pages: building all 12 MB in one request exceeds the free plan's CPU time (error 1102).
// /corpus/:iso/meta lists every version (no text) and the page count; /corpus/:iso/page/:k returns the labelled
// texts of one page. The pipeline joins all pages' parts with "\n", which gives the same history as /corpus/:iso.
const PAGE = 30;
type Row = { rid: number; article: string; valid_from: string; valid_until: string; editions: string; url: string; seq: number; meta: string | null };
type Laid = { rid: number; label: string; version: Record<string, unknown>; head: string };

async function layout(env: Env, iso: string): Promise<Laid[]> {
  const { results } = await env.DB.prepare(
    "SELECT rowid AS rid, article, valid_from, valid_until, editions, url, seq, meta FROM versions WHERE iso=?",
  ).bind(iso).all<Row>();
  if (iso === "fr") {
    return results
      .map((r) => ({ r, m: JSON.parse(r.meta ?? "{}") }))
      .sort((x, y) => x.m.label.localeCompare(y.m.label))
      .map(({ r, m }) => ({
        rid: r.rid,
        label: m.label,
        version: { cid: r.article, id: m.id, num: m.num, code: m.code, debut: r.valid_from, fin: r.valid_until, url: r.url },
        head: `=== [${m.label}] Article ${m.num} (${m.code}) — version en vigueur du ${r.valid_from} au ${r.valid_until >= "2999" ? "à ce jour" : r.valid_until} ===`,
      }));
  }
  const order = Object.keys((KB[iso] as Country).sections);
  results.sort((x, y) => order.indexOf(x.article) - order.indexOf(y.article) || x.valid_from.localeCompare(y.valid_from));
  return results.map((r, i) => {
    const label = `V${String(i + 1).padStart(4, "0")}`;
    return {
      rid: r.rid,
      label,
      version: { cid: `${iso}-${r.article}`, id: label, num: r.article, code: "26 U.S.C.", debut: r.valid_from, fin: r.valid_until, editions: r.editions, url: r.url },
      head: `=== [${label}] 26 U.S.C. § ${r.article} — as it stood on 1 January ${r.valid_from.slice(0, 4)} (edition${r.editions.includes("–") ? "s" : ""} ${r.editions}), until ${human(r.valid_until)} ===`,
    };
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const [, a, b] = url.pathname.split("/");

    if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST", "access-control-allow-headers": "content-type" } });

    if (req.method === "GET" && a === "countries") {
      const { results } = await env.DB.prepare("SELECT iso, name, tier, stats, updated_at FROM countries").all();
      return json(results.map((r: any) => ({ ...r, stats: r.stats ? JSON.parse(r.stats) : null })));
    }

    const c3 = url.pathname.split("/")[3];
    const c4 = url.pathname.split("/")[4];
    if (req.method === "GET" && a === "corpus" && b && c3 === "meta") {
      const c = KB[b];
      if (!c) return json({ error: "unknown country" }, 404);
      const laid = await layout(env, b);
      const { notes: _n, sections: _s, ...about } = c as any;
      return json({ ...about, versions: Object.fromEntries(laid.map((l) => [l.label, l.version])), page_size: PAGE, pages: Math.ceil(laid.length / PAGE) });
    }
    if (req.method === "GET" && a === "corpus" && b && c3 === "page" && /^\d+$/.test(c4 ?? "")) {
      if (!KB[b]) return json({ error: "unknown country" }, 404);
      const k = Number(c4);
      const slice = (await layout(env, b)).slice(k * PAGE, (k + 1) * PAGE);
      if (!slice.length) return json({ error: "no such page" }, 404);
      const { results } = await env.DB.prepare(`SELECT rowid AS rid, text FROM versions WHERE rowid IN (${slice.map(() => "?").join(",")})`)
        .bind(...slice.map((l) => l.rid)).all<{ rid: number; text: string }>();
      const text = new Map(results.map((r) => [r.rid, r.text]));
      return json({ page: k, parts: slice.map((l) => `${l.head}\n${text.get(l.rid)}\n`) });
    }

    // Whole corpus in the format the AsOf pipeline reads: labelled versions plus one history text.
    // Over the free plan's CPU limit for big corpora: prefer /meta + /page/:k.
    if (req.method === "GET" && a === "corpus" && b && !c3) {
      const c = KB[b];
      if (!c) return json({ error: "unknown country" }, 404);
      const { results } = await env.DB.prepare("SELECT article, valid_from, valid_until, editions, url, text, seq, meta FROM versions WHERE iso=?").bind(b).all<any>();
      const versions: Record<string, unknown> = {};
      const parts: string[] = [];
      if (b === "fr") {
        // Imported official corpus: keep its stable labels and French headers.
        const rows = results.map((r) => ({ ...r, m: JSON.parse(r.meta) })).sort((x, y) => x.m.label.localeCompare(y.m.label));
        for (const r of rows) {
          versions[r.m.label] = { cid: r.article, id: r.m.id, num: r.m.num, code: r.m.code, debut: r.valid_from, fin: r.valid_until, url: r.url };
          parts.push(`=== [${r.m.label}] Article ${r.m.num} (${r.m.code}) — version en vigueur du ${r.valid_from} au ${r.valid_until >= "2999" ? "à ce jour" : r.valid_until} ===\n${r.text}\n`);
        }
      } else {
        const order = Object.keys((c as Country).sections);
        results.sort((x, y) => order.indexOf(x.article) - order.indexOf(y.article) || x.valid_from.localeCompare(y.valid_from));
        results.forEach((r, i) => {
          const label = `V${String(i + 1).padStart(4, "0")}`;
          versions[label] = { cid: `${b}-${r.article}`, id: label, num: r.article, code: "26 U.S.C.", debut: r.valid_from, fin: r.valid_until, editions: r.editions, url: r.url };
          parts.push(`=== [${label}] 26 U.S.C. § ${r.article} — as it stood on 1 January ${r.valid_from.slice(0, 4)} (edition${r.editions.includes("–") ? "s" : ""} ${r.editions}), until ${human(r.valid_until)} ===\n${r.text}\n`);
        });
      }
      const { notes: _n, sections: _s, ...about } = c as any;
      return json({ ...about, versions, history: parts.join("\n") });
    }

    // Import a corpus built elsewhere (France: Légifrance via FiscalQA Pro). Admin only.
    if (req.method === "POST" && a === "import" && b) {
      if (req.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "unauthorized" }, 401);
      const c = KB[b];
      if (!c) return json({ error: "unknown country" }, 404);
      const { rows } = (await req.json()) as { rows: { article: string; valid_from: string; valid_until: string; seq: number; url: string; text: string; meta: unknown }[] };
      await env.DB.prepare("DELETE FROM versions WHERE iso=?").bind(b).run();
      for (let i = 0; i < rows.length; i += 50) {
        await env.DB.batch(
          await Promise.all(rows.slice(i, i + 50).map(async (r) =>
            env.DB.prepare("INSERT INTO versions (iso, article, valid_from, valid_until, editions, url, sha, text, seq, meta) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?)")
              .bind(b, r.article, r.valid_from, r.valid_until, r.url, await sha(r.text), r.text, r.seq, JSON.stringify(r.meta)))),
        );
      }
      const chars = rows.reduce((n, r) => n + r.text.length, 0);
      const report = { articles: new Set(rows.map((r) => r.article)).size, versions: rows.length, chars, est_tokens: Math.round(chars / 3.65), context_tokens: 4_194_304, fits_context: chars / 3.65 < 3_900_000 };
      await env.DB.batch([
        env.DB.prepare("INSERT INTO countries (iso, name, tier, config, stats, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(iso) DO UPDATE SET name=excluded.name, tier=excluded.tier, config=excluded.config, stats=excluded.stats, updated_at=excluded.updated_at")
          .bind(b, c.name, c.tier, JSON.stringify(c), JSON.stringify(report), now()),
        env.DB.prepare("DELETE FROM notes WHERE iso = ? AND origin = 'kb'").bind(b),
        ...c.notes.map((n) => env.DB.prepare("INSERT INTO notes (iso, text, origin, created_at) VALUES (?, ?, 'kb', ?)").bind(b, n, now())),
      ]);
      return json(report);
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
      if (!body || !(KB[body.iso] || SITE_LAW.has(body.iso)) || !kinds.includes(body.kind)) return json({ error: "iso and kind (wrong|confirmed|source) required" }, 400);
      const msg = typeof body.message === "string" ? body.message.slice(0, 2000) : null;
      await env.DB.prepare("INSERT INTO feedback (iso, article, version_from, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(body.iso, body.article ?? null, body.version_from ?? null, body.kind, msg, now())
        .run();
      return json({ ok: true });
    }

    if (req.method === "POST" && a === "build" && b) {
      if (req.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "unauthorized" }, 401);
      if (!BUILT[b]) return json({ error: "no adapter for this country" }, 404);
      const inst = await env.BUILD.create({ params: { iso: b } });
      return json({ id: inst.id });
    }

    if (req.method === "GET" && a === "build" && b) {
      const inst = await env.BUILD.get(b);
      return json(await inst.status());
    }

    return json({ service: "ilovelegal-agent", endpoints: ["GET /countries", "GET /corpus/:iso/meta", "GET /corpus/:iso/page/:k", "GET /corpus/:iso", "GET /kb/:iso", "POST /feedback", "POST /build/:iso", "POST /import/:iso"] });
  },

  // Daily: rebuild every country (fetched editions are cached, so only new or changed pages cost anything).
  async scheduled(_e: ScheduledController, env: Env) {
    for (const iso of Object.keys(BUILT)) await env.BUILD.create({ params: { iso } });
  },
};
