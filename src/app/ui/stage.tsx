import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ABOUT, langOf, placeOf } from "@/lib/countries";
import type { Country } from "./answer-parts.types";
import type { Catalog } from "./asof-app";
import { CityTour } from "./cities";
import { Mascot, Pen, QuestionIcon, Send, type Expression, type Gaze, type Topic } from "./illustrations";
import { confirmed, post, ResponseCard, type Answer, type Comparison } from "./response";
import { fmtDate } from "./generated-answer";
import { undated } from "@/lib/asof/undated";
import { LiveAsk } from "./live";

type State = { phase: "idle" } | { phase: "reading"; ask?: { question: string; date: string } } | Answer | Comparison | { phase: "error"; message: string };
type Dated = { question: string; date: string };
type Compared = { question: string; from: string; to: string; num: string };
type Request = Dated | Compared;

const positions = { value: "left", trend: "top", diff: "right" } as const;
const topics: Topic[] = ["value", "trend", "diff"];
const usDate = "2025-01-01";

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Each country's welcome line and three ready questions (recorded, so they open at once). No date on the second: today's. */
const STARTERS: Record<Country, { welcome: string; value: Dated; trend: { question: string; date?: string }; diff: Compared }> = {
  fr: {
    welcome: "Que voulez-vous savoir sur la taxe sur les pylônes ?",
    value: { question: "Quelle était la taxe par pylône de plus de 350 kV le 12 juin 2021 ?", date: "2021-06-12" },
    trend: { question: "Quel est aujourd'hui le montant de la taxe par pylône de plus de 350 kV, et depuis quand ?" },
    diff: { question: "Qu'est-ce qui a changé entre la version du 25 juillet 2020 et celle du 12 juin 2021 ?", num: "1519 A", from: "2020-07-25", to: "2021-06-12" },
  },
  us: {
    welcome: "What would you like to know about the child tax credit?",
    value: { question: "How much was the child tax credit per child on 1 January 2019?", date: "2019-01-01" },
    trend: { question: "How much was the child tax credit per child on 1 January 2025, and which provision of the law sets that amount?", date: usDate },
    diff: { question: "What changed in the child tax credit between 1 January 2003 and 1 January 2004?", num: "24", from: "2003-01-01", to: "2004-01-01" },
  },
  nl: {
    welcome: "What would you like to know about Dutch income tax, corporate tax or VAT?",
    value: { question: "How much was the self-employed deduction (zelfstandigenaftrek) on 1 February 2024?", date: "2024-02-01" },
    trend: { question: "What is the reduced VAT rate today, and since when?" },
    diff: { question: "What changed in the corporate tax rates between 1 June 2022 and 1 June 2023?", num: "22", from: "2022-06-01", to: "2023-06-01" },
  },
  ch: {
    welcome: "Que voulez-vous savoir sur l’impôt fédéral direct ou la TVA ?",
    value: { question: "Quel était le taux normal de la TVA le 31 décembre 2023 ?", date: "2023-12-31" },
    trend: { question: "Quel est aujourd'hui le montant de la déduction pour enfant, et depuis quand ?" },
    diff: { question: "Qu'est-ce qui a changé dans les taux de TVA entre le 1er juin 2023 et le 1er juin 2024 ?", num: "25", from: "2023-06-01", to: "2024-06-01" },
  },
  au: {
    welcome: "What would you like to know about Australian income tax rates or super?",
    value: { question: "What was the tax rate for a company that is a base rate entity on 1 August 2020?", date: "2020-08-01" },
    trend: { question: "What is the superannuation guarantee charge percentage today, and which section sets it?" },
    diff: { question: "What changed in the company tax rates between 1 June 2020 and 1 August 2021?", num: "23", from: "2020-06-01", to: "2021-08-01" },
  },
};

const lastDayOf = (until: string) => new Date(Date.parse(until) - 86400000).toISOString().slice(0, 10);
/** Today, or the last day the country's collection covers. */
const lastDay = (country: Country, until?: string) => {
  if (country === "us") return usDate;
  const end = until ? lastDayOf(until) : "9999";
  return today() > end ? end : today();
};

async function run(catalog: Catalog, request: Request, signal: AbortSignal): Promise<Answer | Comparison> {
  const { country } = catalog;
  const { question } = request;
  if ("from" in request) {
    const { num, from, to } = request;
    const article = catalog.articles.find(article => article.num === num);
    if (!article) throw new Error("This section is unavailable in the catalog.");
    const { result, source } = await post<Comparison>("/api/changes", { country, cid: article.cid, from, to }, signal);
    const versionFrom = article.versions.find(v => v.label === result.end?.label)?.from;
    return { phase: "changes", question, result, source, versionFrom };
  }
  const { date } = request;
  const { facts, source, recordedFor } = await post<Answer>("/api/ask",
    { country, date, question }, signal);
  return { phase: "answer", facts, source, recordedFor };
}

type SourceText = {
  section: string; code: string; heading: string | null; how: "named" | "heading"; label: string;
  from: string; to: string; editions?: string; url?: string; text: string; cut: boolean; length: number;
};

/**
 * The law's text while Savant reads (GET /api/text, no model). Asked after a short delay, so a recorded answer
 * (back within the flight) never flashes it; unmounting (answer, cancel) aborts it. Failures show nothing.
 */
function SourceWhileReading({ country, question, date }: { country: Country; question: string; date: string }) {
  const fr = langOf(country) === "fr";
  const [t, setT] = useState<SourceText | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/text?${new URLSearchParams({ country, date, q: question })}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { match?: SourceText | null } | null) => { if (!ctl.signal.aborted && d?.match?.text) setT(d.match); })
        .catch(() => {});
    }, 1600);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [country, question, date]);
  if (!t) return null;
  const where = country === "us" ? `§ ${t.section}` : placeOf(country, t.section, t.code).replace(/^Article/, "article");
  const end = /^\d{4}-/.test(t.to) ? fmtDate(t.to, fr ? "fr" : "en") : t.to; // "à ce jour" / "today"
  const printed = fr ? `version en vigueur du ${fmtDate(t.from, "fr")} au ${end}`
    : t.editions ? `as printed in the ${t.editions} edition${t.editions.includes("–") ? "s" : ""}` : `as it stood on ${fmtDate(t.from, "en")}`;
  return (
    <section className="whileReading arrive" aria-label={fr ? "Texte de la loi" : "The law's text"}>
      <h3>{fr ? `Pendant que Savant lit : ${where}, ${printed}`
        : t.how === "named" ? `While Savant reads: ${where} ${printed}`
        : `While Savant reads: this looks like ${where}${t.heading ? ` (${t.heading})` : ""}, ${printed}`}</h3>
      <p className="whileNote">{fr
        ? "C’est le texte source, pas la réponse : la réponse contrôlée de Savant suit."
        : "This is the source text, not the answer: Savant's checked answer follows."}</p>
      <div className="whileText" tabIndex={0} aria-label={`${where} [${t.label}]`}>{t.text}</div>
      <p className="whileNote">
        {t.cut && (fr ? `Début du texte (${t.text.length.toLocaleString("fr-FR")} caractères sur ${t.length.toLocaleString("fr-FR")}). `
          : `The first ${t.text.length.toLocaleString("en-US")} of ${t.length.toLocaleString("en-US")} characters. `)}
        {t.url && <a href={t.url} target="_blank" rel="noopener noreferrer">{fr ? ABOUT[country].source : `Official text on ${ABOUT[country].source}`} ↗</a>}
      </p>
    </section>
  );
}

function Reading({ country, catalog, cancel, ask }: { country: Country; catalog?: Catalog; cancel: () => void; ask?: { question: string; date: string } }) {
  const fr = langOf(country) === "fr";
  const [elapsed, setElapsed] = useState(0);
  const [city, setCity] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - start) / 1000);
      setElapsed(seconds);
      setCity(motion.matches ? 0 : Math.floor(seconds / 3));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="tour arrive">
      <CityTour country={country} index={city} />
      <div role="status">{!catalog ? (fr ? "Ouverture du corpus…" : "Opening the corpus…") : fr
        ? `Savant lit ${catalog.versions.toLocaleString("fr-FR")} versions de ${catalog.articles.length} articles…`
        : `Savant reads ${catalog.versions.toLocaleString("en-US")} versions of ${catalog.articles.length} ${country === "us" ? "sections" : "provisions"}…`}</div>
      <div className="elapsed">
        <span role="timer" className="num">{pad(Math.floor(elapsed / 60))}:{pad(elapsed % 60)}</span>
        {ABOUT[country].local ? (fr ? "Une lecture en direct prend généralement moins d'une minute." : "Live readings usually take under a minute.")
          : fr ? "Une lecture en direct prend généralement 1 à 3 minutes." : "Live readings usually take 3 to 6 minutes."}
      </div>
      <button className="cancel" onClick={cancel}>{fr ? "Annuler" : "Cancel"}</button>
      {ask && <SourceWhileReading country={country} question={ask.question} date={ask.date} />}
    </div>
  );
}

/** A question link's "?q=…&d=…" part, checked like the API checks it; null if invalid. */
export function parseLink(query: string): { question: string; date: string } | null {
  const p = new URLSearchParams(query.replace(/^\?/, ""));
  const question = (p.get("q") ?? "").trim();
  const date = p.get("d") ?? "";
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "1950-01-01" && date <= "2030-12-31" && !isNaN(Date.parse(date));
  return question.length >= 8 && question.length <= 1000 && okDate ? { question, date } : null;
}

export type Fill = (question: string, date: string) => void;

export function Stage({ country, catalog, getCatalog, link, fillRef }: {
  country: Country;
  catalog?: Catalog;
  getCatalog: () => Promise<Catalog>;
  /** The hash's "?q=…&d=…" part: a recorded answer opens at once, any other question only fills the form. */
  link?: string;
  /** Set to a function that fills the form (and scrolls to it) without asking. */
  fillRef?: RefObject<Fill | null>;
}) {
  const fr = langOf(country) === "fr";
  const [state, setState] = useState<State>({ phase: "idle" });
  const [text, setText] = useState("");
  const [date, setDate] = useState(country === "us" ? usDate : "");
  const initDate = useCallback((input: HTMLInputElement | null) => {
    if (input && country !== "us" && !input.value) setDate(lastDay(country, catalog?.until));
  }, [country, catalog?.until]);
  const [hover, setHover] = useState<Gaze>();
  const [focus, setFocus] = useState<Gaze>();
  const [flight, setFlight] = useState("");
  const [excited, setExcited] = useState(false);
  const guide = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const active = useRef<AbortController | null>(null);
  const idle = state.phase === "idle";
  const reading = state.phase === "reading";

  useEffect(() => () => active.current?.abort(), []);
  useLayoutEffect(() => {
    if (!flight || !panel.current) return;
    const el = panel.current;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [flight, reading]);

  function back() {
    active.current?.abort();
    setState({ phase: "idle" });
    setFlight("returning");
    setExcited(false);
  }

  // Fill the form, never send it: back to the form if an answer is showing, then focus the question field.
  const field = useRef<HTMLInputElement>(null);
  const toField = useRef(false);
  function fill(question: string, d: string) {
    if (state.phase !== "idle") back();
    setText(question);
    setDate(d);
    toField.current = true;
  }
  useEffect(() => {
    if (!toField.current || !idle || !field.current) return;
    toField.current = false;
    const el = field.current;
    el.focus({ preventScroll: true });
    el.closest("form")?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  });

  // The page fills the form through this (the credit timeline's "Ask Savant about this year").
  useEffect(() => {
    if (fillRef) fillRef.current = fill;
  });

  // A question link: ask the API whether it is recorded (peek: no live read, no Savant call). A recorded answer
  // opens at once; any other question (or a failed peek) only fills the form, for the visitor to send.
  useEffect(() => {
    const l = link ? parseLink(link) : null;
    if (!l) return;
    const ctl = new AbortController();
    post<Partial<Answer> & { recorded?: false }>("/api/ask", { country, ...l, peek: true }, ctl.signal)
      .catch(() => null)
      .then((data) => {
        if (ctl.signal.aborted) return;
        if (data?.facts && data.source === "recorded")
          ask(l, { phase: "answer", facts: data.facts, source: "recorded", recordedFor: data.recordedFor });
        else fill(l.question, l.date);
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, [link]);

  async function ask(request: Request, preloaded?: Answer) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    if (idle && guide.current) {
      const el = guide.current;
      panel.current?.style.setProperty("--travel", `${el.offsetTop + el.offsetHeight / 2}px`);
    }
    setHover(undefined);
    setFocus(undefined);
    setFlight(idle ? "outbound" : "again");
    setState({ phase: "reading", ask: "date" in request && !preloaded ? { question: request.question, date: request.date } : undefined });
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setExcited(!reduced);
    const glasses = setTimeout(() => { if (!signal.aborted) setExcited(false); }, 500);
    // Let the flight finish even if a recorded response arrives immediately.
    const flightDone = new Promise(resolve => setTimeout(resolve, reduced ? 0 : 1100));
    let next: State;
    try {
      const ready = catalog ?? await getCatalog();
      signal.throwIfAborted();
      next = preloaded ?? await run(ready, request, signal);
    } catch (error) {
      next = { phase: "error", message: error instanceof Error ? error.message : "Unable to read the law." };
    }
    await flightDone;
    clearTimeout(glasses);
    if (!signal.aborted) setState(next);
  }

  const gaze = hover ?? focus ?? "front";
  const face: Expression = idle
    ? gaze === "front" ? "idle" : gaze === "field" ? "attentive" : "curious"
    : reading ? excited ? "excited" : "thinking"
      : state.phase !== "error" && confirmed(state) ? "happy"
        : state.phase === "answer" && state.facts.bracket ? "idle" : "concerned";
  const placeholder = fr ? "…ou posez votre question" : "…or ask your own";

  return (
    <section ref={panel} className={`flow ${idle ? "center" : "perched"} ${flight}`}
      lang={fr ? "fr" : "en"} aria-label="Savant" tabIndex={-1}>
      <Mascot ref={guide} expression={face} gaze={face === "thinking" ? "reading" : gaze} asking={idle} />
      {idle ? (
        <>
          <div className="welcome">
            <h2>{fr ? "Bonjour, je suis Savant !" : "Hi, I’m Savant!"}</h2>
            <div>{STARTERS[country].welcome}</div>
          </div>
          {topics.map(topic => {
            const direction = positions[topic];
            return (
              <button type="button" className={`suggest ${topic} ${direction}`} key={topic}
                onMouseEnter={() => setHover(direction)} onMouseLeave={() => setHover(undefined)}
                onFocus={() => { setFocus(direction); setHover(undefined); }} onBlur={() => setFocus(undefined)}
                onClick={() => {
                  const s = STARTERS[country][topic];
                  ask("from" in s ? s : { question: s.question, date: s.date ?? lastDay(country, catalog?.until) });
                }}>
                <QuestionIcon topic={topic} />
                <span>{STARTERS[country][topic].question}</span>
              </button>
            );
          })}
          <form className="askline" onSubmit={event => {
            event.preventDefault();
            if (text.trim() && date) ask({ question: text.trim(), date });
          }} onFocus={() => { setFocus("field"); setHover(undefined); }} onBlur={() => setFocus(undefined)}>
            <Pen />
            <input type="text" ref={field} aria-label={placeholder} placeholder={placeholder} required
              value={text} onChange={e => setText(e.target.value)} />
            <input type="date" required ref={initDate} aria-label={fr ? "Date de la question" : "As of"}
              min={catalog?.from} max={catalog?.until && lastDayOf(catalog.until)}
              value={date} onChange={e => setDate(e.target.value)} />
            <button className="submit" type="submit">{fr ? "Demander" : "Ask"} <Send /></button>
          </form>
        </>
      ) : reading ? <Reading country={country} catalog={catalog} cancel={back} ask={state.ask} /> : null}
      <div className="result" aria-live="polite">
        {!idle && !reading && <ResponseCard state={state} country={country} back={back}
          onAsk={question => {
            if (state.phase === "answer") ask({ question, date: state.facts.date });
          }}
          onDate={d => {
            if (state.phase === "answer") ask({ question: undated(state.facts.question), date: d });
          }} />}
        {state.phase === "answer" && country === "us" && state.facts.date >= "2025-01-01" && (
          <section className="sinceThen" aria-label="Since then">
            <h3>Since then</h3>
            <LiveAsk key={state.facts.date} country="United States of America" asOf={state.facts.date}
              intro="The last annual U.S. Code edition is 2024. An agent can fetch the official text as of this date through Monid and Savant reads it."
              questions={[undated(state.facts.question)]} />
          </section>
        )}
      </div>
    </section>
  );
}
