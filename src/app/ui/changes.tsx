import { diffWordsWithSpace } from "diff";
import type { Change, ChangesResult } from "@/lib/asof/changes";
import { Caution } from "./answer-parts";
import { fmtDate } from "./generated-answer";

function Redline({ change, fr }: { change: Change; fr: boolean }) {
  const { from, to, before, after, summary, confirmed, effective } = change;
  // Whitespace is part of each excerpt. Reconstruct both sides without normalising the text.
  const words = diffWordsWithSpace(before, after);
  return (
    <figure className="redline reveal" data-confirmed={confirmed}>
      <figcaption>
        <strong>{from} → {to}</strong>
        {effective && <time dateTime={effective}>
          {fr ? "En vigueur le " : "Effective "}{fmtDate(effective, fr ? "fr" : "en")}
        </time>}
        {!confirmed && <span>{fr ? "Non confirmé" : "Not confirmed"}</span>}
      </figcaption>
      <div className="excerpts">
        <div>
          <b className="old">− {fr ? "Avant" : "Before"}</b>
          <p>{before ? words.map((w, i) => w.added ? null :
            w.removed ? <del key={i} className="del">{w.value}</del> : w.value) : "—"}</p>
        </div>
        <div>
          <b className="new">+ {fr ? "Après" : "After"}</b>
          <p>{after ? words.map((w, i) => w.removed ? null :
            w.added ? <ins key={i} className="ins">{w.value}</ins> : w.value) : "—"}</p>
        </div>
      </div>
      {summary && <div className="summary">{summary}</div>}
    </figure>
  );
}

export function Changes({ result, fr }: { result: ChangesResult; fr: boolean }) {
  const { changes, uncovered, start, end, error } = result;
  return (
    <>
      {error && <Caution text={error} />}
      {changes.map((change, i) => <Redline key={i} change={change} fr={fr} />)}
      {uncovered.map(pair => (
        <Caution key={pair.to} text={`${pair.from} → ${pair.to} · ${fmtDate(pair.effective, fr ? "fr" : "en")} · ${fr ? "modification non résumée" : "changed, not summarised"}`} />
      ))}
      {!changes.length && !uncovered.length && !error && (
        <Caution text={!start || !end
          ? (fr ? "Versions indisponibles pour ces dates." : "Versions unavailable for these dates.")
          : start.label === end.label
            ? (fr ? `La version ${start.label} était en vigueur aux deux dates.` : `Version ${start.label} applied on both dates.`)
            : (fr ? "Aucune modification relevée." : "No changes found.")} />
      )}
    </>
  );
}
