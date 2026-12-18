import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Country } from "./answer-parts.types";
import type { Catalog } from "./asof-app";
import { CityTour } from "./cities";
import { Mascot, Pen, QuestionIcon, Send, type Expression, type Gaze, type Topic } from "./illustrations";
import { confirmed, post, ResponseCard, type Answer, type Comparison } from "./response";
import { undated } from "@/lib/asof/undated";
import { LiveAsk } from "./live";

type State = { phase: "idle" } | { phase: "reading" } | Answer | Comparison | { phase: "error"; message: string };
type Request = { question: string; date: string } |
{ question: string; from: string; to: string; num: string };

const positions = { value: "left", trend: "top", diff: "right" } as const;
const topics: Topic[] = ["value", "trend", "diff"];
const usDate = "2025-01-01";

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const questions = {
  fr: {
    value: "Quelle était la taxe par pylône de plus de 350 kV le 12 juin 2021 ?",
    trend: "Quel est aujourd'hui le montant de la taxe par pylône de plus de 350 kV, et depuis quand ?",
    diff: "Qu'est-ce qui a changé entre la version du 25 juillet 2020 et celle du 12 juin 2021 ?",
  },
  us: {
    value: "How much was the child tax credit per child on 1 January 2019?",
    trend: "How much was the child tax credit per child on 1 January 2025, and which provision of the law sets that amount?",
    diff: "What changed in the child tax credit between 1 January 2003 and 1 January 2004?",
  },
};

function suggestion(country: Country, topic: Topic): Request {
  const fr = country === "fr";
  const question = questions[country][topic];
  switch (topic) {
    case "value":
      return fr
        ? { question, date: "2021-06-12" }
        : { question, date: "2019-01-01" };
    case "trend":
      return { question, date: fr ? today() : usDate };
    case "diff":
      return fr
        ? { question, num: "1519 A", from: "2020-07-25", to: "2021-06-12" }
        : { question, num: "24", from: "2003-01-01", to: "2004-01-01" };
  }
}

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

function Reading({ country, catalog, cancel }: { country: Country; catalog?: Catalog; cancel: () => void }) {
  const fr = country === "fr";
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
        : `Savant reads ${catalog.versions.toLocaleString("en-US")} versions of ${catalog.articles.length} sections…`}</div>
      <div className="elapsed">
        <span role="timer" className="num">{pad(Math.floor(elapsed / 60))}:{pad(elapsed % 60)}</span>
        {fr ? "Une lecture en direct prend généralement 1 à 3 minutes." : "Live readings usually take 3 to 6 minutes."}
      </div>
      <button className="cancel" onClick={cancel}>{fr ? "Annuler" : "Cancel"}</button>
    </div>
  );
}

export function Stage({ country, catalog, getCatalog }: {
  country: Country;
  catalog?: Catalog;
  getCatalog: () => Promise<Catalog>;
}) {
  const fr = country === "fr";
  const [state, setState] = useState<State>({ phase: "idle" });
  const [text, setText] = useState("");
  const [date, setDate] = useState(fr ? "" : usDate);
  const initDate = useCallback((input: HTMLInputElement | null) => {
    if (input && fr && !input.value) setDate(today());
  }, [fr]);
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

  async function ask(request: Request) {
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
    setState({ phase: "reading" });
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setExcited(!reduced);
    const glasses = setTimeout(() => { if (!signal.aborted) setExcited(false); }, 500);
    // Let the flight finish even if a recorded response arrives immediately.
    const flightDone = new Promise(resolve => setTimeout(resolve, reduced ? 0 : 1100));
    let next: State;
    try {
      const ready = catalog ?? await getCatalog();
      signal.throwIfAborted();
      next = await run(ready, request, signal);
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
      : state.phase !== "error" && confirmed(state) ? "happy" : "concerned";
  const placeholder = fr ? "…ou posez votre question" : "…or ask your own";

  return (
    <section ref={panel} className={`flow ${idle ? "center" : "perched"} ${flight}`}
      lang={fr ? "fr" : "en"} aria-label="Savant" tabIndex={-1}>
      <Mascot ref={guide} expression={face} gaze={face === "thinking" ? "reading" : gaze} asking={idle} />
      {idle ? (
        <>
          <div className="welcome">
            <h2>{fr ? "Bonjour, je suis Savant !" : "Hi, I’m Savant!"}</h2>
            <div>{fr ? "Que voulez-vous savoir sur la taxe sur les pylônes ?" :
              "What would you like to know about the child tax credit?"}</div>
          </div>
          {topics.map(topic => {
            const direction = positions[topic];
            return (
              <button type="button" className={`suggest ${topic} ${direction}`} key={topic}
                onMouseEnter={() => setHover(direction)} onMouseLeave={() => setHover(undefined)}
                onFocus={() => { setFocus(direction); setHover(undefined); }} onBlur={() => setFocus(undefined)}
                onClick={() => ask(suggestion(country, topic))}>
                <QuestionIcon topic={topic} />
                <span>{questions[country][topic]}</span>
              </button>
            );
          })}
          <form className="askline" onSubmit={event => {
            event.preventDefault();
            if (text.trim() && date) ask({ question: text.trim(), date });
          }} onFocus={() => { setFocus("field"); setHover(undefined); }} onBlur={() => setFocus(undefined)}>
            <Pen />
            <input type="text" aria-label={placeholder} placeholder={placeholder} required
              value={text} onChange={e => setText(e.target.value)} />
            <input type="date" required ref={initDate} aria-label={fr ? "Date de la question" : "As of"}
              value={date} onChange={e => setDate(e.target.value)} />
            <button className="submit" type="submit">{fr ? "Demander" : "Ask"} <Send /></button>
          </form>
        </>
      ) : reading ? <Reading country={country} catalog={catalog} cancel={back} /> : null}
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
