// "Qu'est-ce qui a changé ?": how one article changed between two dates, across every version in between.
//
// One Savant call on the same ~2.05M-token prefix as AsOf (served from the prompt cache) lists each change
// as DE / À version labels with a verbatim AVANT / APRÈS excerpt. Nothing it says is shown as confirmed until
// deterministic checks pass:
//   - both labels are versions of this article inside the requested period, in order;
//   - AVANT is copied word for word from DE, APRÈS from À (fragments around "…" are checked separately);
//   - the text really changed: AVANT is gone from À, or APRÈS was not yet in DE.
// The effective date of a change is the start of the À version, read from the corpus, never from the model.
// Every consecutive pair of versions whose text differs and that no confirmed change covers is listed as
// "non résumée", so a silent omission is visible.
import { chat } from "./savant";
import { corpus, textNumbers, inForceVersionOf, showEnd, type Iso } from "./corpus";
import { placeOf } from "../countries";
import { textFor, cacheKey, historyPrefix } from "./pipeline";
import { normalize, parseNumbers } from "./numbers";

export type ChangeInput = { cid: string; from: string; to: string; focus?: string; country?: Iso; deadline?: number };

export type Change = {
  from: string; // version label
  to: string;
  effective: string; // YYYY-MM-DD, start of `to`
  before: string;
  after: string;
  summary: string;
  checks: { labelsInRange: boolean; beforeQuoted: boolean; afterQuoted: boolean; textChanged: boolean };
  confirmed: boolean;
};

export type ChangesResult = {
  country?: Iso;
  article: { cid: string; num: string; code: string };
  start: { label: string; date: string } | null;
  end: { label: string; date: string } | null;
  versionsInRange: string[];
  changes: Change[];
  uncovered: { from: string; to: string; effective: string }[];
  raw: string;
  seconds: number;
  usage: { promptTokens: number; cachedTokens: number; completionTokens: number };
  error?: string;
};

/** Collapse whitespace, unify apostrophes, quotes and dashes, so a faithful copy matches. */
export const flat = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[’‘`´]/g, "'")
    .replace(/[«»“”"]/g, " ")
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Is `excerpt` copied from `body`? Each fragment between ellipses (>= 12 chars) must appear verbatim. */
export function quoted(excerpt: string, body: string): boolean {
  const b = flat(body);
  const frags = flat(excerpt)
    .split(/\[?(?:…|\.\.\.)\]?/)
    .map((f) => f.trim().replace(/^[,;:.\s]+|[,;:\s]+$/g, ""))
    .filter((f) => f.length >= 12);
  return frags.length > 0 && frags.every((f) => b.includes(f));
}

const field = (block: string, name: string) => {
  const m = block.match(new RegExp(`^\\s*\\**(?:${name})\\**\\s*:\\s*(.*)$`, "im"));
  return (m?.[1] ?? "").trim();
};
const unquote = (s: string) => {
  const t = s.replace(/^[«"“\s]+|[»"”\s]+$/g, "").trim();
  return /^(vide|néant|\(vide\)|-|—|aucun|none|empty|\(empty\)|n\/a)$/i.test(t) ? "" : t;
};

export function parseChanges(raw: string) {
  return raw
    .split(/^\s*\**(?:CHANGEMENT|CHANGE)\**\s*$/im)
    .slice(1)
    .map((b) => ({
      from: (field(b, "DE|FROM").match(/V\d{4}/) ?? [""])[0],
      to: (field(b, "À|A|TO").match(/V\d{4}/) ?? [""])[0],
      before: unquote(field(b, "AVANT|BEFORE")),
      after: unquote(field(b, "APRÈS|APRES|AFTER")),
      summary: field(b, "RÉSUMÉ|RESUME|SUMMARY"),
    }));
}

/** Deterministic checks on Savant's list, plus the consecutive changes it did not cover. */
export function checkChanges(cid: string, range: string[], parsed: ReturnType<typeof parseChanges>, iso: Iso = "fr") {
  const { versions, bodies } = corpus(iso);
  const idx = (l: string) => range.indexOf(l);
  const changes: Change[] = parsed.map((p) => {
    const labelsInRange = idx(p.from) >= 0 && idx(p.to) > idx(p.from) && versions[p.from]?.cid === cid;
    const bf = bodies[p.from] ?? "";
    const bt = bodies[p.to] ?? "";
    const beforeQuoted = p.before === "" ? p.after !== "" : quoted(p.before, bf);
    const afterQuoted = p.after === "" ? p.before !== "" : quoted(p.after, bt);
    const textChanged =
      (p.before !== "" && !quoted(p.before, bt)) || (p.after !== "" && !quoted(p.after, bf));
    const checks = { labelsInRange, beforeQuoted, afterQuoted, textChanged };
    // The one-line summary is Savant's own words: shown only if every number in it is in the quoted excerpts
    // or the two versions' dates (small counts aside).
    const lang = corpus(iso).language;
    const known = new Set(parseNumbers(normalize([p.before, p.after, versions[p.from]?.debut, versions[p.to]?.debut, versions[p.from]?.num].join(" ").replace(/-/g, " "), textNumbers(iso))));
    const summaryOk = parseNumbers(normalize(p.summary, lang)).every((n) => known.has(n) || (Number.isInteger(n) && n <= 12));
    return {
      ...p,
      summary: summaryOk ? p.summary : "",
      effective: versions[p.to]?.debut ?? "",
      checks,
      confirmed: labelsInRange && beforeQuoted && afterQuoted && textChanged,
    };
  });
  const uncovered = range
    .slice(1)
    .map((to, i) => ({ from: range[i], to }))
    .filter(({ from, to }) => flat(bodies[from]) !== flat(bodies[to]))
    .filter(({ to }) => !changes.some((c) => c.confirmed && idx(c.from) < idx(to) && idx(to) <= idx(c.to)))
    .map((p) => ({ ...p, effective: versions[p.to].debut }));
  return { changes, uncovered };
}

/** Versions of an article in force at some point between two dates, oldest first. */
export function versionsBetween(cid: string, from: string, to: string, iso: Iso = "fr"): string[] {
  const { versions } = corpus(iso);
  const a = inForceVersionOf(cid, from, iso);
  const b = inForceVersionOf(cid, to, iso);
  if (!a || !b) return [];
  const all = Object.keys(versions).filter((l) => versions[l].cid === cid);
  return all.slice(all.indexOf(a), all.indexOf(b) + 1);
}

export async function whatChanged(input: ChangeInput): Promise<ChangesResult> {
  const iso = input.country ?? "fr";
  const c = corpus(iso);
  const { versions } = c;
  const first = Object.values(versions).find((v) => v.cid === input.cid);
  if (!first) throw new Error(`unknown article ${input.cid}`);
  const article = { cid: input.cid, num: first.num, code: first.code };
  const range = versionsBetween(input.cid, input.from, input.to, iso);
  const base = {
    country: iso,
    article,
    start: range.length ? { label: range[0], date: input.from } : null,
    end: range.length ? { label: range[range.length - 1], date: input.to } : null,
    versionsInRange: range,
    raw: "",
    seconds: 0,
    usage: { promptTokens: 0, cachedTokens: 0, completionTokens: 0 },
  };
  if (range.length < 2) return { ...base, changes: [], uncovered: [] };

  const v0 = versions[range[0]];
  const v1 = versions[range[range.length - 1]];
  const T = textFor(iso);
  const dt = T.date;
  const frTask =
    `Tâche : retrace l'évolution de l'article ${article.num} ${article.code} entre le ${dt(input.from)} et le ${dt(input.to)}. ` +
    `La version en vigueur au ${dt(input.from)} est [${range[0]}] (du ${v0.debut} au ${showEnd(v0.fin)}) ; ` +
    `celle en vigueur au ${dt(input.to)} est [${range[range.length - 1]}] (du ${v1.debut} au ${showEnd(v1.fin)}). ` +
    `Lis toutes les versions intermédiaires (${range.length} versions au total).` +
    (input.focus ? ` Concentre-toi sur : ${input.focus}.` : "") +
    `\n\nPour chaque modification de fond (montant, taux, seuil, plafond, condition, ajout ou suppression d'une règle), ` +
    `dans l'ordre chronologique, écris exactement ce bloc :\n` +
    `CHANGEMENT\nDE: Vnnnn\nÀ: Vnnnn\nAVANT: « phrase recopiée mot pour mot de la version DE (vide si ajout) »\n` +
    `APRÈS: « phrase recopiée mot pour mot de la version À (vide si suppression) »\nRÉSUMÉ: une phrase en français simple\n\n` +
    `Utilise de préférence des versions consécutives. Ne recopie que du texte présent mot pour mot ; tu peux couper une ` +
    `phrase longue avec « … ». Ignore les changements purement rédactionnels. N'écris rien d'autre que les blocs.`;

  const task =
    c.language === "fr"
      ? frTask
      : `Task: trace how ${placeOf(iso, article.num, article.code)} changed between ${dt(input.from)} and ${dt(input.to)}. ` +
        `The version that stood on ${dt(input.from)} is [${range[0]}] (from ${v0.debut} until ${showEnd(v0.fin, "en")}); ` +
        `the one that stood on ${dt(input.to)} is [${range[range.length - 1]}] (from ${v1.debut} until ${showEnd(v1.fin, "en")}). ` +
        `Read every version in between (${range.length} versions in all).` +
        (input.focus ? ` Focus on: ${input.focus}.` : "") +
        `\n\nFor each change of substance (amount, rate, threshold, cap, condition, a rule added or removed), ` +
        `in date order, write exactly this block:\n` +
        `CHANGE\nFROM: Vnnnn\nTO: Vnnnn\nBEFORE: "sentence copied word for word from the FROM version (empty if added)"\n` +
        `AFTER: "sentence copied word for word from the TO version (empty if removed)"\nSUMMARY: one sentence in plain English\n\n` +
        `Prefer consecutive versions. Copy only text that is there word for word; you may cut a long sentence with "…". ` +
        `Ignore purely editorial changes. Write nothing but the blocks.`;

  const r = await chat(T.system, historyPrefix(iso) + task, {
    retries: Number(process.env.SAVANT_LIVE_RETRIES ?? 1),
    cacheKey: cacheKey(iso),
    deadline: input.deadline,
  });
  const { changes, uncovered } = checkChanges(input.cid, range, parseChanges(r.text), iso);
  return {
    ...base,
    changes,
    uncovered,
    raw: r.text,
    seconds: r.seconds,
    usage: {
      promptTokens: r.usage.prompt_tokens ?? 0,
      cachedTokens: r.usage.prompt_tokens_details?.cached_tokens ?? 0,
      completionTokens: r.usage.completion_tokens ?? 0,
    },
    error: r.error,
  };
}
