"use client";
// The generated answer: Savant writes the layout in OpenUI Lang (streamed from /api/present), OpenUI renders it
// with our components, and every figure, date and quote comes from the checked facts. Any line Savant writes
// that holds a number the checks did not confirm is hidden. If the layout fails, a fixed layout is shown instead.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { createParser } from "@openuidev/lang-core";
import { SPECS, type ComponentName } from "@/lib/present/spec";
import { numbersOk, overclaims, type Facts } from "@/lib/present/facts";
import { AmountPanel, Caution, FollowUps, GuardNote, Lead, Proof, Readings, Timeline } from "./answer-parts";

type Ctx = { facts: Facts; onAsk: (q: string) => void; onDate: (d: string) => void; hide: (key: string) => void };
const AnswerCtx = createContext<Ctx | null>(null);
const useAnswer = () => useContext(AnswerCtx)!;

const MONTHS = {
  fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};
export const fmtDate = (d: string, lang: "fr" | "en") => {
  if (d >= "2999") return lang === "fr" ? "aujourd'hui" : "today";
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[lang][m - 1]} ${y}`;
};

const CHECK_LABELS = {
  fr: { inForce: "En vigueur à la date indiquée", sameSection: "Même article cité", valueInText: "Montant présent dans le texte", stale: "Aucune édition annuelle ne confirme la date" },
  en: { inForce: "In force on that date", sameSection: "Same section cited", valueInText: "Amount in the text", stale: "No edition confirms the date" },
};

/**
 * A generated line is shown only if its numbers pass and it does not call an unverified answer verified;
 * otherwise it is hidden and counted.
 */
function Guarded({ id, text, kind, children }: { id: string; text: string; kind: "statement" | "followup"; children: ReactNode }) {
  const { facts, hide } = useAnswer();
  const ok = numbersOk(text, facts, kind) && !overclaims(text, facts);
  useEffect(() => {
    if (!ok) hide(id);
  }, [ok, id, hide]);
  return ok ? <>{children}</> : null;
}

/** The middle verdict: neither verified nor plain "needs review". */
export const bracketVerdict = (b: { before: number; after: number }, lang: "fr" | "en") =>
  lang === "fr" ? `Mêmes montants dans les éditions ${b.before} et ${b.after}` : `Same figures in the ${b.before} and ${b.after} editions`;
export const bracketSentence = (lang: "fr" | "en") =>
  lang === "fr"
    ? "Les éditions annuelles de part et d’autre de cette date indiquent les mêmes montants, mais la date exacte n’est pas confirmée : vérifiez la source officielle."
    : "The yearly editions on both sides of this date state the same amounts, but the exact date is not confirmed, so check the official source.";

const versionStep = (f: Facts, dir: -1 | 1) => {
  const i = f.timeline.findIndex((t) => t.current);
  const t = f.timeline[i + dir];
  return i >= 0 && t ? t.from : undefined;
};

function FigureView({ label }: { label: string }) {
  const { facts: f, onDate } = useAnswer();
  // Only a verified answer, or one with the same figures in the editions around its date (marked as such), has a figure.
  if (!f.figure || !f.version || (f.status !== "verified" && !f.bracket)) return null;
  const prev = versionStep(f, -1);
  const next = versionStep(f, 1);
  const first = f.timeline[0]?.from ?? "1950-01-01";
  const last = f.timeline[f.timeline.length - 1]?.to ?? "2030-12-31";
  return (
    <Guarded id="figure" text={label} kind="statement">
      <AmountPanel
        country={f.country}
        lang={f.lang}
        label={label}
        figure={f.figure}
        date={f.date}
        versionLabel={`${f.lang === "fr" ? "Version" : "Version"} ${f.version.label} · ${fmtDate(f.version.from, f.lang)} → ${fmtDate(f.version.to, f.lang)}`}
        minDate={first}
        maxDate={last >= "2999" ? new Date().toISOString().slice(0, 10) : last}
        onDate={onDate}
        onPrev={prev ? () => onDate(prev) : undefined}
        onNext={next ? () => onDate(next) : undefined}
        caveat={f.status !== "verified" && f.bracket ? bracketVerdict(f.bracket, f.lang) + (f.lang === "fr" ? " · date non confirmée" : " · date not confirmed") : undefined}
      />
    </Guarded>
  );
}

export function ProofView() {
  const { facts: f } = useAnswer();
  const L = CHECK_LABELS[f.lang];
  const checks = f.checks.map((c) => ({ ok: c.ok, label: c.key === "inForce" && f.stale ? L.stale : L[c.key] }));
  const where = f.section ? (f.country === "fr" ? `Article ${f.section.num} du ${f.section.code}` : `${f.section.code} § ${f.section.num}`) : "";
  const span = f.version ? `${f.version.label} · ${fmtDate(f.version.from, f.lang)} – ${fmtDate(f.version.to, f.lang)}` : "";
  return (
    <Proof
      lang={f.lang}
      checks={checks}
      quote={f.quote}
      caption={[where, span, f.version?.editions && (f.lang === "fr" ? `éditions ${f.version.editions}` : `${f.version.editions} editions`)].filter(Boolean).join(" · ")}
      url={f.version?.url}
      linkText={f.country === "fr" ? "Légifrance" : "GovInfo"}
    />
  );
}

/** Savant's own text: paragraphs, "- " bullets and **bold**, nothing else interpreted. */
function Prose({ text }: { text: string }) {
  const inline = (t: string) => t.split(/(\*\*[^*]+\*\*)/g).map((x, i) => (x.startsWith("**") ? <strong key={i}>{x.slice(2, -2)}</strong> : x));
  const blocks = text.trim().split(/\n\s*\n/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split("\n").filter(Boolean);
        return lines.every((l) => /^\s*[-*•]\s+/.test(l)) ? (
          <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*•]\s+/, ""))}</li>)}</ul>
        ) : (
          <p key={i}>{inline(b)}</p>
        );
      })}
    </>
  );
}

function AnswerTextView() {
  const { facts: f } = useAnswer();
  if (!f.multi) return null;
  return (
    <section className="answerText reveal">
      <p className="answerTextNote">
        {f.lang === "fr"
          ? "Cette réponse cite plusieurs montants : les vérifications portent sur la version citée, pas sur chaque montant. Vérifiez-les dans le texte ci-dessous."
          : "This answer states several amounts: the checks cover the cited version, not each amount. Check them against the text below."}
      </p>
      <Prose text={f.multi.text} />
    </section>
  );
}

const library = createLibrary({
  root: "Answer",
  components: [
    defineComponent({
      name: "Answer",
      description: SPECS.Answer.description,
      props: SPECS.Answer.props,
      component: ({ props, renderNode }) => <div className="genAnswer">{renderNode(props.blocks)}</div>,
    }),
    defineComponent({
      name: "Lead",
      description: SPECS.Lead.description,
      props: SPECS.Lead.props,
      component: ({ props }) => (
        <Guarded id={`lead:${props.text}`} text={props.text} kind="statement">
          <Lead text={props.text} />
        </Guarded>
      ),
    }),
    defineComponent({ name: "Figure", description: SPECS.Figure.description, props: SPECS.Figure.props, component: ({ props }) => <FigureView label={props.label} /> }),
    defineComponent({ name: "AnswerText", description: SPECS.AnswerText.description, props: SPECS.AnswerText.props, component: () => <AnswerTextView /> }),
    defineComponent({ name: "Proof", description: SPECS.Proof.description, props: SPECS.Proof.props, component: () => <ProofView /> }),
    defineComponent({
      name: "Timeline",
      description: SPECS.Timeline.description,
      props: SPECS.Timeline.props,
      component: function TimelineView({ props }) {
        const { facts: f, onDate } = useAnswer();
        if (f.timeline.length < 2) return null;
        return (
          <Guarded id={`tl:${props.caption}`} text={props.caption} kind="statement">
            <Timeline lang={f.lang} caption={props.caption} versions={f.timeline} onPick={onDate} />
          </Guarded>
        );
      },
    }),
    defineComponent({
      name: "Caution",
      description: SPECS.Caution.description,
      props: SPECS.Caution.props,
      component: ({ props }) => (
        <Guarded id={`caution:${props.text}`} text={props.text} kind="statement">
          <Caution text={props.text} />
        </Guarded>
      ),
    }),
    defineComponent({
      name: "Readings",
      description: SPECS.Readings.description,
      props: SPECS.Readings.props,
      component: function ReadingsView() {
        const { facts: f } = useAnswer();
        return f.readings ? <Readings lang={f.lang} read={f.readings.read} locate={f.readings.locate} /> : null;
      },
    }),
    defineComponent({
      name: "FollowUps",
      description: SPECS.FollowUps.description,
      props: SPECS.FollowUps.props,
      component: function FollowUpsView({ props }) {
        const { facts: f, onAsk } = useAnswer();
        const qs = (props.questions ?? []).filter((q) => numbersOk(q, f, "followup")).slice(0, 3);
        if (!qs.length) return null;
        return <FollowUps title={f.lang === "fr" ? "Continuer" : "Keep going"} questions={qs} onPick={onAsk} />;
      },
    }),
  ],
});

const _names: ComponentName[] = Object.keys(library.components) as ComponentName[]; // every spec has a renderer
void _names;

/** The fixed layout used when the generated one fails: same components, same facts. */
export function fallbackLayout(f: Facts): string {
  const q = (s: string) => JSON.stringify(s);
  if (f.multi) return ["root = Answer([text, proof])", "text = AnswerText()", "proof = Proof()"].join("\n");
  // A bracketed answer gets the same figure panel; FigureView marks the date as not confirmed on it.
  if (f.status === "verified" || f.bracket)
    return [
      "root = Answer([fig, proof])",
      `fig = Figure(${q(f.lang === "fr" ? "Montant" : "Amount")})`,
      "proof = Proof()",
    ].join("\n");
  return [
    "root = Answer([warn, both, proof])",
    `warn = Caution(${q(f.lang === "fr" ? "Réponse non confirmée : vérifiez la source officielle." : "Not confirmed: check the official source.")})`,
    "both = Readings()",
    "proof = Proof()",
  ].join("\n");
}

const parser = createParser(library.toJSONSchema());

const hasProof = (n: unknown): boolean =>
  Array.isArray(n) ? n.some(hasProof)
    : !!n && typeof n === "object" &&
      ((n as { type?: string; typeName?: string }).type === "element" && (n as { typeName?: string }).typeName === "Proof" ||
        Object.values(n as object).some(hasProof));

/**
 * Savant's finished layout, or null to keep the fixed one. It must parse completely (no truncation, no reference
 * left undefined), and the Proof must be reachable from root: if Savant left it out or orphaned it, it is added.
 */
export function acceptLayout(code: string): string | null {
  const ok = (c: string) => {
    const r = parser.parse(c);
    return r.root && !r.meta.incomplete && !r.meta.unresolved.length && !r.meta.errors.length ? r : null;
  };
  const r = ok(code);
  if (!r) return null;
  if (hasProof(r.root)) return code;
  // Proof goes last in root's list: "root = Answer([a, b])" -> "root = Answer([a, b, __proof])".
  const withProof = code.replace(/^(\s*root\s*=\s*Answer\(\s*\[.*?)\s*\]\s*\)\s*$/m, (_, head: string) =>
    `${head}${/\[\s*$/.test(head) ? "" : ", "}__proof])`) + "\n__proof = Proof()";
  const r2 = ok(withProof);
  return r2 && hasProof(r2.root) ? withProof : null;
}

export function GeneratedAnswer({ facts, onAsk, onDate }: { facts: Facts; onAsk: (q: string) => void; onDate: (d: string) => void }) {
  const [code, setCode] = useState("");
  const [streaming, setStreaming] = useState(true);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  // One stream per facts object. A stream that was aborted (new facts, unmount, or React's development replay
  // of effects) must not touch state: its late "done" would mark the next stream finished while it still runs.
  // (A new answer remounts this component, see Presentation in response.tsx, so state starts fresh.)
  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      let acc = "";
      try {
        const res = await fetch("/api/present", { method: "POST", body: JSON.stringify({ facts }), signal: ctl.signal });
        if (!res.ok || !res.body) throw new Error(String(res.status));
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (ctl.signal.aborted) return;
          if (done) break;
          acc += value;
        }
        const layout = acceptLayout(acc.replace(/^```\w*\n?|```$/gm, ""));
        if (layout) setCode(layout);
        else setFailed(true);
      } catch {
        if (ctl.signal.aborted) return;
        setFailed(true);
      }
      setStreaming(false);
    })();
    return () => ctl.abort();
  }, [facts]);

  const ctx = useMemo<Ctx>(
    () => ({ facts, onAsk, onDate, hide: (k) => setHidden((h) => (h.has(k) ? h : new Set(h).add(k))) }),
    [facts, onAsk, onDate],
  );
  // The fixed layout shows at once (a recorded answer is instant); Savant's layout replaces it when complete.
  const generated = !streaming && !failed;
  const response = generated ? code : fallbackLayout(facts);

  return (
    <AnswerCtx.Provider value={ctx}>
      {streaming && <p className="composing" role="status">{facts.lang === "fr" ? "Savant compose la présentation…" : "Savant is laying out the answer…"}</p>}
      <div className="layout" key={generated ? "generated" : "fixed"} data-generated={generated}>
        <Renderer response={response} library={library} isStreaming={false} />
      </div>
      {hidden.size > 0 && <GuardNote lang={facts.lang} hidden={hidden.size} />}
    </AnswerCtx.Provider>
  );
}
