import { useState } from "react";
import type { Facts } from "@/lib/present/facts";
import type { ChangesResult } from "@/lib/asof/changes";
import { langOf, placeOf } from "@/lib/countries";
import type { Country } from "./answer-parts.types";
import { GeneratedAnswer, bracketSentence, bracketVerdict, fmtDate } from "./generated-answer";
import { Caution } from "./answer-parts";
import { Changes } from "./changes";

type Source = "recorded" | "live";
export type Answer = {
  phase: "answer";
  facts: Facts;
  source: Source;
  recordedFor?: string;
};
export type Comparison = {
  phase: "changes";
  question: string;
  result: ChangesResult;
  source: Source;
  versionFrom?: string;
};

export function confirmed(state: Answer | Comparison) {
  if (state.phase === "answer") return state.facts.status === "verified";
  const r = state.result;
  return !!r.start && !!r.end && !r.error && !r.uncovered.length && r.changes.every(c => c.confirmed);
}

export async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error || data.ok === false) {
    throw new Error(data?.error || "The request failed. Please try again.");
  }
  return data;
}

function Feedback({ country, article, version }: { country: Country; article?: string; version?: string }) {
  const [status, setStatus] = useState<"sending" | "wrong" | "confirmed" | "failed">();
  const disabled = !!status && status !== "failed";
  async function send(kind: "wrong" | "confirmed") {
    setStatus("sending");
    try {
      await post("/api/feedback", { country, kind, article, version });
      setStatus(kind);
    } catch {
      setStatus("failed");
    }
  }
  return (
    <div>
      <div className="feedback">
        <button className="report" disabled={disabled} onClick={() => send("wrong")}>Wrong? Report it</button>
        <button className="confirm" disabled={disabled} onClick={() => send("confirmed")}>I checked it against the official source</button>
      </div>
      <div role="status">
        {status === "failed" ? <Caution text="Feedback could not be sent. Please try again." /> :
          status && <span className="thanks">{status === "sending" ? "Sending…" :
            status === "wrong" ? "Thanks for reporting this." : "Thanks for checking the source."}</span>}
      </div>
    </div>
  );
}

/** A link that opens this question again: straight to the answer if it is recorded, else to a filled form. */
function CopyLink({ country, question, date }: { country: Country; question: string; date: string }) {
  const fr = langOf(country) === "fr";
  const [copied, setCopied] = useState<"yes" | "no">();
  const url = `${location.origin}${location.pathname}#${country}?${new URLSearchParams({ q: question, d: date })}`;
  return (
    <span className="copyLink" lang={fr ? "fr" : "en"}>
      <button type="button" onClick={() => Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(() => setCopied("yes"), () => setCopied("no"))}>
        {fr ? "Copier le lien" : "Copy link"}
      </button>
      <span role="status">{copied === "yes" ? (fr ? "Lien copié" : "Link copied")
        : copied === "no" && <input readOnly value={url} aria-label={fr ? "Lien de la question" : "Link to this question"} onFocus={(e) => e.currentTarget.select()} />}</span>
    </span>
  );
}

// Each new facts object gets a fresh GeneratedAnswer (its own stream and state).
const factIds = new WeakMap<object, number>();
let nextFactId = 0;
const idOf = (f: object) => factIds.get(f) ?? (factIds.set(f, ++nextFactId), nextFactId);

function Presentation({ facts, onAsk, onDate }: React.ComponentProps<typeof GeneratedAnswer>) {
  return <GeneratedAnswer key={idOf(facts)} facts={facts} onAsk={onAsk} onDate={onDate} />;
}

export function ResponseCard({ state, country, onAsk, onDate, back }: {
  state: Answer | Comparison | { phase: "error"; message: string };
  country: Country;
  onAsk: (question: string) => void;
  onDate: (date: string) => void;
  back: () => void;
}) {
  const fr = langOf(country) === "fr";
  const button = <button className="back" lang="en" onClick={back}>← Ask another question</button>;
  if (state.phase === "error") {
    return <div className="answer arrive"><Caution text={state.message} />{button}</div>;
  }
  const section = state.phase === "answer" ? state.facts.section : state.result.article;
  const ok = confirmed(state);
  // Flagged only for its date, with the same figures in the editions around it: a middle verdict, never "✓".
  const bracket = !ok && state.phase === "answer" ? state.facts.bracket : null;
  const lang = fr ? "fr" : "en";
  const recordedFor = state.phase === "answer" && state.recordedFor;
  return (
    <div className="answer arrive">
      <div className="headrow">
        <span className="topic">
          {section && placeOf(country, section.num, section.code)}
        </span>
        {state.source === "recorded" && <span className="recorded">
          {fr ? "Lecture enregistrée" : "Recorded reading"}
          {recordedFor && ` · ${fmtDate(recordedFor, fr ? "fr" : "en")}`}
        </span>}
        <span className="verdict" data-ok={bracket ? undefined : ok} data-bracket={bracket ? true : undefined}>
          {ok ? (fr ? "✓ Sources vérifiées" : "✓ Source checks passed")
            : bracket ? `≈ ${bracketVerdict(bracket, lang)}` : (fr ? "! À vérifier" : "! Needs review")}
        </span>
      </div>
      {bracket && <p className="bracketNote" role="note">{bracketSentence(lang)}</p>}
      <p className="aiNotice" role="note">
        {fr
          ? "Réponse générée par une IA (SubQ Savant) à partir du texte officiel, puis contrôlée par programme. Information seulement : ce n’est pas un conseil juridique ou fiscal. Vérifiez la source officielle."
          : "AI-generated by SubQ Savant from the official text, then checked by code. For information only: not legal or tax advice. Check the official source."}
      </p>
      <h2>{state.phase === "answer" ? state.facts.question : state.question}</h2>
      {state.phase === "answer" ?
        <Presentation facts={state.facts} onAsk={onAsk} onDate={onDate} /> :
        <Changes result={state.result} fr={fr} />}
      <div className="actions" lang="en">
        <Feedback country={country} article={section?.num}
          version={state.phase === "answer" ? state.facts.version?.from : state.versionFrom} />
        {state.phase === "answer" && <CopyLink country={country} question={state.facts.question} date={state.facts.date} />}
        {button}
      </div>
    </div>
  );
}
