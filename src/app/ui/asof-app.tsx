"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { CatalogArticle } from "@/lib/present/facts";
import { COUNTRIES, langOf } from "@/lib/countries";
import type { Country } from "./answer-parts.types";
import { Logo, Sky, Skyline, THEMES, type Tab } from "./cities";
import { Stage, type Fill } from "./stage";
import { Globe, type Finding } from "./globe";
import { CreditTimeline } from "./credit";
import { LiveAsk, LivePage } from "./live";
import { Proof } from "./proof";
import { AuditSection } from "./audit";

export type Catalog = {
  country: Country;
  name: string;
  law: string;
  source: { publisher: string; url: string; licence: string };
  articles: CatalogArticle[];
  versions: number;
  /** US: the annual editions held (no 2004) */
  editions?: number[];
  /** Netherlands, Switzerland, Australia: the first day held, and the day from which nothing is claimed. */
  from?: string;
  until?: string;
};

const TABS: Tab[] = [...COUNTRIES, "in"];

function IndiaReview() {
  return (
    <section className="review arrive" aria-label="Corpus in review">
      <div>
        <h2>Not ready to answer yet</h2>
        <p>To check an answer for a past date, we need the law’s text as it stood that day.
          India Code publishes the current text only, so there is nothing yet to check a past date against.
          Today’s text you can ask about now, just below.</p>
        <ul>
          <li><b>✓</b><span><strong>Official source found.</strong> India Code publishes the Income-tax Act.</span></li>
          <li><b>✗</b><span><strong>Past versions with dates.</strong> The changes in each year’s Finance Act need to be traced section by section.</span></li>
          <li><b>?</b><span><strong>Licence to redistribute.</strong> Still to confirm.</span></li>
          <li><b>○</b><span><strong>Reviewers.</strong> We need readers to check the text against the source.</span></li>
        </ul>
      </div>
      <aside>
        <h3>How a country goes live</h3>
        <ol>
          <li>The agent collects versions from the official source.</li>
          <li>Checks look for gaps, overlapping dates and licence restrictions.</li>
          <li>Readers compare figures with the official text and report errors.</li>
          <li>Each answer shows the evidence behind its checks.</li>
        </ol>
      </aside>
    </section>
  );
}

function CountryPage({ tab, rest, select }: { tab: Tab; rest: string; select: (tab: Tab) => void }) {
  const theme = THEMES[tab];
  const fill = useRef<Fill | null>(null);
  const [catalog, setCatalog] = useState<Catalog>();
  const pending = useRef<Promise<Catalog> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const india = tab === "in";
  const french = tab !== "in" && langOf(tab) === "fr";

  useEffect(() => {
    if (tab === "in") return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const response = await fetch(`/api/catalog?country=${tab}`, { signal });
      if (!response.ok) throw new Error("Unable to load the catalog.");
      const data: Omit<Catalog, "versions"> = await response.json();
      const versions = data.articles.reduce((total, article) => total + article.versions.length, 0);
      return { ...data, versions };
    }
    pending.current = load();
    pending.current.then(
      data => { if (!signal.aborted) setCatalog(data); },
      () => { if (!signal.aborted) setFailed(true); },
    );
    return () => controller.abort();
  }, [tab, attempt]);

  return (
    <div style={{ "--sky": theme.sky[1], "--accent": theme.accent, "--deep": theme.foot } as CSSProperties}>
      <div className="hero" style={{
        background: `linear-gradient(180deg, ${theme.sky[0]}, ${theme.sky[1]} 55%, ${theme.sky[2]})`,
      }}>
        <Sky india={india} />
        <div className="heroInner">
          <header>
            <a className="brand" href="#" aria-label="ilovelegal home: the globe">
              <Logo /><span>ilovelegal<span>.dev</span></span>
            </a>
            <nav id="countries" aria-label="Countries">
              {TABS.map(key => (
                <button key={key} type="button" aria-pressed={tab === key}
                  onClick={() => select(key)}>
                  {THEMES[key].countryName}
                </button>
              ))}
              <Proof />
            </nav>
          </header>
          <div className="heroText">
            <div>
              <div className="country">
                {catalog?.name ?? theme.countryName}
                <span className="flag">{theme.bands.map(color => <span key={color} style={{ background: color }} />)}</span>
              </div>
              <h1>{theme.city}</h1>
              <div className="law">
                {india ? "Income-tax Act" : catalog?.law}
                {(india || catalog) && <span style={{ background: theme.badgeBg, color: theme.badgeFg }}>{theme.badge}</span>}
              </div>
            </div>
            <div className="corpus" role="status">
              {india ? "India Code · Dated past versions still to be rebuilt" :
                catalog ? <>
                  <strong>{catalog.articles.length} {tab === "us" ? "sections" : tab === "au" ? "provisions" : "articles"} · {catalog.versions.toLocaleString("en-US")} dated versions{catalog.from && ` since ${catalog.from.slice(0, 4)}`}</strong>
                  <br /><a href={catalog.source.url} target="_blank" rel="noopener noreferrer">{catalog.source.publisher} ↗</a>
                  <details><summary>Licence</summary>{catalog.source.licence}</details>
                </> : failed ? "The catalog could not be loaded." : "Loading the catalog…"}
            </div>
          </div>
        </div>
        <Skyline tab={tab} />
      </div>
      <main>
        {india ? <>
          <IndiaReview />
          <section className="indiaLive" aria-label="Ask India's law live">
            <h2>Meanwhile, ask live</h2>
            <LiveAsk country="India" intro="An agent fetches today's official text (India Code and other government sources) through Monid, and Savant reads all of it. Today's text only, not a dated history."
              questions={["What is the standard rate of GST?", "What is the income-tax rate for a domestic company?", "What is the basic exemption limit under the new tax regime?"]} />
          </section>
        </> : !failed ?
          <>
            <Stage country={tab} catalog={catalog} getCatalog={() => pending.current!}
              link={rest.startsWith("?") ? rest : undefined} fillRef={fill} />
            {tab === "us" && <>
              <CreditTimeline catalog={catalog} onAsk={(question, date) => fill.current?.(question, date)} />
              <AuditSection open={rest === "/audit"} />
            </>}
          </> :
          <section className="flow loading">
            <h2>We couldn’t load the law for {theme.countryName}.</h2>
            <button className="back" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try again</button>
          </section>}
        <footer>
          <span>{india ? "India · In review" : catalog?.law}</span>
          <span className="aiFoot" lang={french ? "fr" : "en"}>{french
            ? "Réponses générées par IA (SubQ Savant), contrôlées sur le texte source. Pas un conseil juridique ou fiscal."
            : "AI-generated answers (SubQ Savant), checked against the source text. Not legal or tax advice."}</span>
          <a href="#">All countries ↑</a>
        </footer>
      </main>
    </div>
  );
}

// The page follows the URL hash: none is the globe, #fr, #us, #nl… a country (links can point straight at one),
// #us/audit the US page at its audit, #us?q=…&d=… (or #fr?…) a question link.
const HASH = /^#(fr|us|nl|ch|au|in)(\/audit|\?.*)?$/;
const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};
const tabOfHash = (): Tab | null => (window.location.hash.match(HASH)?.[1] as Tab | undefined) ?? null;
const restOfHash = (): string => window.location.hash.match(HASH)?.[2] ?? "";
/** #live/<Country>: a live agent answer for a country without a dated corpus. */
const liveOfHash = (): string | null => {
  const m = window.location.hash.match(/^#live\/(.+)$/);
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
};

export default function AsOfApp({ finding }: { finding?: Finding }) {
  const tab = useSyncExternalStore(subscribe, tabOfHash, () => null);
  const rest = useSyncExternalStore(subscribe, restOfHash, () => "");
  const live = useSyncExternalStore(subscribe, liveOfHash, () => null);
  const restoreFocus = useRef(false);
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (tab || live) last.current = tab ?? live ?? undefined;
    if (restoreFocus.current) {
      document.querySelector<HTMLButtonElement>('#countries [aria-pressed="true"]')?.focus({ preventScroll: true });
      restoreFocus.current = false;
    } else window.scrollTo(0, 0);
  }, [tab, live]);
  if (live) return <LivePage key={live} country={live} />;
  // eslint-disable-next-line react-hooks/refs -- read once, for where the globe starts
  if (!tab) return <Globe from={last.current} finding={finding} onEnter={(next) => { window.location.hash = next; }} />;
  return <CountryPage key={tab} tab={tab} rest={rest} select={next => {
    restoreFocus.current = next !== tab;
    window.location.hash = next;
  }} />;
}
