import { useEffect, useRef } from "react";
import type {
  AmountPanelProps, CautionProps, FollowUpsProps, GuardNoteProps, LeadProps,
  ProofProps, ReadingsProps, TimelineProps,
} from "./answer-parts.types";
import { Scene } from "./illustrations";

export function Lead({ text }: LeadProps) {
  return <p className="lead reveal">{text}</p>;
}

export function AmountPanel({
  country, lang, label, figure, date, versionLabel, minDate, maxDate, onDate, onPrev, onNext, caveat,
}: AmountPanelProps) {
  const fr = lang === "fr";
  return (
    <div className="ticket reveal" data-bracket={!!caveat}>
      <div className="amount">
        <div className="amountText">
          <div className="eyebrow">{label}</div>
          <strong className="num">{figure}</strong>
          {caveat && <div className="caveat">≈ {caveat}</div>}
        </div>
        <Scene country={country} />
      </div>
      <div className="dateTools">
        <label>
          {fr ? "Date de la question" : "As of"}
          <input type="date" className="num" min={minDate} max={maxDate} defaultValue={date}
            required onChange={({ currentTarget }) => {
              if (currentTarget.validity.valid && currentTarget.value !== date) onDate(currentTarget.value);
            }}
            onBlur={({ currentTarget }) => {
              if (!currentTarget.validity.valid) currentTarget.value = date;
            }}
          />
        </label>
        <div className="stepper">
          <button type="button" disabled={!onPrev} onClick={onPrev}
            aria-label={fr ? "Version précédente" : "Previous version"}>←</button>
          <span>{versionLabel}</span>
          <button type="button" disabled={!onNext} onClick={onNext}
            aria-label={fr ? "Version suivante" : "Next version"}>→</button>
        </div>
      </div>
    </div>
  );
}

export function Proof({ lang, checks, quote, caption, url, linkText }: ProofProps) {
  return (
    <div className="proof reveal">
      <ul className="checks">
        {checks.map(({ ok, label }) => (
          <li key={label} data-ok={ok}>
            <b aria-label={ok ? (lang === "fr" ? "Confirmé" : "Confirmed") :
              (lang === "fr" ? "Non confirmé" : "Not confirmed")}>{ok ? "✓" : "!"}</b>
            {label}
          </li>
        ))}
      </ul>
      {(caption || url || quote) && (
        <div className="sources">
          <figure>
            <figcaption>
              <span>{caption}</span>
              {url && <a href={url} target="_blank" rel="noopener noreferrer">{linkText} ↗</a>}
            </figcaption>
            {quote && (
              <blockquote>{quote.pre}{quote.hit && <mark>{quote.hit}</mark>}{quote.post}</blockquote>
            )}
          </figure>
        </div>
      )}
    </div>
  );
}

export function Timeline({ lang, caption, versions, onPick }: TimelineProps) {
  const strip = useRef<HTMLDivElement>(null);
  const current = versions.find(v => v.current)?.label;
  useEffect(() => {
    const container = strip.current;
    const selected = container?.querySelector<HTMLElement>('[aria-current="true"]');
    if (selected && container) {
      container.scrollLeft = selected.offsetLeft - (container.clientWidth - selected.offsetWidth) / 2;
    }
  }, [current]);

  return (
    <figure className="timeline reveal">
      <figcaption>{caption}</figcaption>
      <div className="strip" ref={strip}>
        {versions.map(v => (
          <button type="button" key={v.label} aria-current={v.current} data-states={v.states}
            onClick={() => onPick(v.from)}>
            <strong>{v.current && "◆ "}{v.label}</strong>
            <time dateTime={v.from}>{v.from}</time>
            {v.states && <span className="srOnly">{lang === "fr" ? "Montant cité" : "States this amount"}</span>}
          </button>
        ))}
      </div>
      <div className="legend">
        {versions.some(v => v.states) && <span>{lang === "fr" ? "Montant cité" : "States this amount"}</span>}
        {current && <span>◆ {lang === "fr" ? "Version sélectionnée" : "Selected version"}</span>}
      </div>
    </figure>
  );
}

export function Caution({ text }: CautionProps) {
  return <div className="notice reveal" role="note">{text}</div>;
}

export function Readings({ lang, read, locate }: ReadingsProps) {
  const titles = lang === "fr" ? ["Lecture du corpus", "Lecture de la version"] :
    ["Full corpus reading", "Version reading"];
  return (
    <div className="readings reveal">
      {[read, locate].map((text, i) => (
        <section key={titles[i]}>
          <h3>{titles[i]}</h3>
          <p tabIndex={0}>{text}</p>
        </section>
      ))}
    </div>
  );
}

export function FollowUps({ title, questions, onPick }: FollowUpsProps) {
  return (
    <section className="continue reveal">
      <h3>{title}</h3>
      <div className="follow">
        {questions.map((q, i) => (
          <button type="button" key={i} onClick={() => onPick(q)}>{q}<span aria-hidden="true">→</span></button>
        ))}
      </div>
    </section>
  );
}

export function GuardNote({ lang, hidden }: GuardNoteProps) {
  return (
    <p className="guard reveal">
      {lang === "fr"
        ? `Lignes masquées en raison de nombres ou d’affirmations non confirmés (${hidden}).`
        : `Generated lines hidden because they contained unconfirmed numbers or claims (${hidden}).`}
    </p>
  );
}
