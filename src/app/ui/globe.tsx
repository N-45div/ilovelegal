"use client";

// Home page: a full-page globe. Drag to spin it, click a country to fly there along the great circle; on
// landing, its capital's skyline rises with a way into that country's law.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { CAPITALS, citySkyline, type Shape } from "./globe-sky";
import { Logo, type Tab } from "./cities";
import { Proof } from "./proof";

type Geometry = { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] };
type Outline = { id: string; name: string; g: Geometry };
type Vec = [number, number, number];
type Flight = { a: Vec; b: Vec; name: string; dur: number };

const NAVY = "#12304A", GOLD = "#FFB020";

/** Countries with a corpus: where landing leads, and what the landing card says. */
const COUNTRIES: Record<string, { tab: Tab; status: "live" | "review"; short: string; corpus: string }> = {
  France: { tab: "fr", status: "live", short: "French", corpus: "Tax code (CGI) · 33 articles, 1,051 dated versions since 1950" },
  "United States of America": { tab: "us", status: "live", short: "US", corpus: "Internal Revenue Code · 29 sections, annual editions 1994–2024" },
  Netherlands: { tab: "nl", status: "live", short: "Dutch", corpus: "Income, corporate and VAT law · 15 articles, 273 dated versions since 2002" },
  Switzerland: { tab: "ch", status: "live", short: "Swiss", corpus: "Federal income tax and VAT acts (in French) · 14 articles, dated versions since 2021" },
  Australia: { tab: "au", status: "live", short: "Australian", corpus: "Income tax rates, Medicare levy rate and super · dated versions since July 2018" },
  India: { tab: "in", status: "review", short: "Indian", corpus: "Income-tax Act · contributed corpus in review" },
};
const QUICK: [string, string][] = [["France", "France"], ["United States of America", "United States"], ["Netherlands", "Netherlands"], ["Switzerland", "Switzerland"], ["Australia", "Australia"], ["India", "India"]];

const rad = Math.PI / 180;
const vec = (lon: number, lat: number): Vec => [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
const lonLat = (v: Vec): [number, number] => [Math.atan2(v[1], v[0]) / rad, Math.asin(v[2] / Math.hypot(...v)) / rad];
function slerp(a: Vec, b: Vec, t: number): Vec {
  const w = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (w < 1e-6) return b;
  const s = Math.sin(w), k0 = Math.sin((1 - t) * w) / s, k1 = Math.sin(t * w) / s;
  return [a[0] * k0 + b[0] * k1, a[1] * k0 + b[1] * k1, a[2] * k0 + b[2] * k1];
}
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function targetOf(name: string, outlines: Outline[] | null): [number, number] | null {
  const cap = CAPITALS[name];
  if (cap) return [cap[1], cap[2]];
  const c = outlines?.find((x) => x.name === name);
  if (!c) return null;
  const polys = c.g.type === "Polygon" ? [c.g.coordinates] : c.g.coordinates;
  const ring = polys.reduce((a, p) => (p[0].length > a.length ? p[0] : a), [] as number[][]);
  const s: Vec = [0, 0, 0];
  for (const p of ring) { const v = vec(p[0], p[1]); s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; }
  return lonLat(s);
}

const CX = 850, CY = 500, RB = 470;
// On a phone the globe is centred; on wider screens it sits right of the headline.
const NARROW = "(max-width: 760px)";
const onResize = (cb: () => void) => { const m = matchMedia(NARROW); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
const pt = (q: [number, number, boolean]) => q[0].toFixed(1) + "," + q[1].toFixed(1);

/** The audit's headline counts, from data/demo/audit-us.json (see page.tsx). */
export type Finding = { rules: number; sections: number; missed: number };

/** `from`: the country page (tab, or a live country's name) the visitor came back from; the globe starts over it. */
export function Globe({ from, finding, onEnter }: { from?: string; finding?: Finding; onEnter: (tab: Tab) => void }) {
  const start = Object.keys(COUNTRIES).find((name) => COUNTRIES[name].tab === from) ?? (from && CAPITALS[from] ? from : "France");
  const narrow = useSyncExternalStore(onResize, () => matchMedia(NARROW).matches, () => false);
  const [outlines, setOutlines] = useState<Outline[] | null>(null);
  const [view, setView] = useState(() => ({ lon: CAPITALS[start][1], lat: Math.max(-70, Math.min(70, CAPITALS[start][2] - 9)) }));
  const [sel, setSel] = useState(start);
  const [city, setCity] = useState(start);
  const [landed, setLanded] = useState(true);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [ft, setFt] = useState(0);
  const drag = useRef<{ x: number; y: number; lon: number; lat: number } | null>(null);
  const moved = useRef(false);
  const raf = useRef(0);

  useEffect(() => {
    const ctl = new AbortController();
    fetch("/world/countries-110m.json", { signal: ctl.signal }).then((r) => r.json()).then(setOutlines, () => {});
    return () => { ctl.abort(); cancelAnimationFrame(raf.current); };
  }, []);

  function fly(name: string) {
    if (flight || (name === sel && landed)) return;
    const to = targetOf(name, outlines);
    if (!to) return;
    const a = vec(view.lon, view.lat), b = vec(to[0], to[1]);
    const w = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const f: Flight = { a, b, name, dur: reduce ? 0 : 1600 + (2000 * w) / Math.PI };
    let t0 = -1; // set by the first animation frame
    setFlight(f); setSel(name); setLanded(false); setFt(0);
    const tick = (now: number) => {
      if (t0 < 0) t0 = now;
      const t = f.dur ? Math.min(1, (now - t0) / f.dur) : 1, e = ease(t);
      if (t < 1) {
        const [lon, lat] = lonLat(slerp(a, b, e));
        setView({ lon, lat }); setFt(e);
        raf.current = requestAnimationFrame(tick);
      } else {
        setView({ lon: to[0], lat: to[1] }); setFt(1); setFlight(null); setCity(name); setLanded(true);
      }
    };
    raf.current = requestAnimationFrame(tick);
  }

  const R = flight ? RB * (1 - 0.24 * Math.sin(Math.PI * ft)) : RB;
  const { lon, lat } = view;
  const proj = useMemo(() => {
    const sp0 = Math.sin(lat * rad), cp0 = Math.cos(lat * rad);
    return (p: number[]): [number, number, boolean] => {
      const l = (p[0] - lon) * rad, f = p[1] * rad, cf = Math.cos(f), sf = Math.sin(f), cl = Math.cos(l);
      let x = cf * Math.sin(l), y = cp0 * sf - sp0 * cf * cl;
      const vis = sp0 * sf + cp0 * cf * cl > 0;
      if (!vis) { const n = Math.hypot(x, y) || 1; x /= n; y /= n; } // clamp hidden points to the rim
      return [CX + R * x, CY - R * y, vis];
    };
  }, [lon, lat, R]);

  const lands = useMemo(() => {
    const ring = (r: number[][]) => { const ps = r.map(proj); return ps.some((p) => p[2]) ? "M" + ps.map(pt).join("L") + "Z" : ""; };
    return (outlines ?? []).filter((c) => c.name !== "Antarctica").map((c) => {
      const polys = c.g.type === "Polygon" ? [c.g.coordinates] : c.g.coordinates;
      return { c, d: polys.map((poly) => poly.map(ring).join("")).join("") };
    }).filter((x) => x.d);
  }, [outlines, proj]);

  const graticule = useMemo(() => {
    const out: string[] = [];
    const line = (pts: number[][]) => {
      let cur: string[] = [];
      const flush = () => { if (cur.length > 1) out.push("M" + cur.join("L")); cur = []; };
      for (const p of pts) { const q = proj(p); if (q[2]) cur.push(pt(q)); else flush(); }
      flush();
    };
    for (let m = -180; m < 180; m += 30) { const s = []; for (let p = -80; p <= 80; p += 5) s.push([m, p]); line(s); }
    for (let p = -60; p <= 60; p += 30) { const s = []; for (let m = -180; m <= 180; m += 5) s.push([m, p]); line(s); }
    return out;
  }, [proj]);

  const arc = (t0: number, t1: number) => {
    if (!flight) return "";
    const out: string[] = [];
    for (let i = 0; i <= 40; i++) { const q = proj(lonLat(slerp(flight.a, flight.b, t0 + ((t1 - t0) * i) / 40))); if (q[2]) out.push(pt(q)); }
    return out.length > 1 ? "M" + out.join("L") : "";
  };
  // The plane sits at the centre (the camera follows it) and points at where it is going next.
  const ahead = flight ? proj(lonLat(slerp(flight.a, flight.b, Math.min(1, ft + 0.02)))) : null;
  const heading = ahead && Math.hypot(ahead[0] - CX, ahead[1] - CY) > 0.5 ? (Math.atan2(ahead[0] - CX, -(ahead[1] - CY)) * 180) / Math.PI : 0;
  const alt = flight ? Math.sin(Math.PI * ft) : 0;
  const pin = proj(targetOf(sel, outlines) ?? [2.35, 48.86]);
  const sky = useMemo<Shape[]>(() => citySkyline(city), [city]);
  const here = COUNTRIES[city];
  const capital = CAPITALS[city]?.[0] ?? city;

  const down = (e: PointerEvent) => { if (!flight) { drag.current = { x: e.clientX, y: e.clientY, ...view }; moved.current = false; } };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) moved.current = true;
    if (moved.current) setView({ lon: d.lon - dx * 0.3, lat: Math.max(-70, Math.min(70, d.lat + dy * 0.3)) });
  };
  const up = () => { drag.current = null; };

  return (
    <div className="globePage">
      <svg className="cloud drift" aria-hidden="true" viewBox="0 0 200 100" style={{ left: -60, top: 150, width: 360 }}><path d={CLOUD} /></svg>
      <svg className="cloud driftBack" aria-hidden="true" viewBox="0 0 200 100" style={{ right: -40, top: 110, width: 300 }}><path d={CLOUD} /></svg>

      <svg className="globe" viewBox={narrow ? "130 0 1440 900" : "0 0 1440 900"} preserveAspectRatio="xMidYMid slice" role="img"
        aria-label="Globe. Drag to spin it; click a country to fly there."
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}>
        <defs>
          <radialGradient id="ocean" cx="36%" cy="30%" r="78%"><stop offset="0%" stopColor="#6EC1FF" /><stop offset="60%" stopColor="#2F86E0" /><stop offset="100%" stopColor="#1D5DAE" /></radialGradient>
          <radialGradient id="shine" cx="32%" cy="24%" r="40%"><stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.5" /><stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" /></radialGradient>
          <radialGradient id="rim" cx="50%" cy="50%" r="50%"><stop offset="85%" stopColor="#0B2E57" stopOpacity="0" /><stop offset="100%" stopColor="#0B2E57" stopOpacity="0.38" /></radialGradient>
        </defs>
        <circle cx={CX} cy={CY} r={R + 18} fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx={CX} cy={CY} r={R} fill="url(#ocean)" />
        {graticule.map((d, i) => <path key={i} d={d} fill="none" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1" />)}
        {lands.map(({ c, d }) => {
          const st = COUNTRIES[c.name]?.status, on = c.name === sel;
          return (
            <path key={c.id + c.name} className="land" d={d} strokeLinejoin="round"
              fill={st === "live" ? GOLD : st === "review" ? "#B8A4F5" : on ? "#C6EDB9" : "#9BD58E"}
              stroke={on ? NAVY : "#5FA35A"} strokeWidth={on ? 2.5 : 0.7}
              onClick={() => { if (!moved.current) fly(c.name); }}>
              <title>{c.name + (st === "live" ? " · dated history" : st === "review" ? " · in review" : " · ask live")}</title>
            </path>
          );
        })}
        <circle cx={CX} cy={CY} r={R} fill="url(#rim)" pointerEvents="none" />
        <circle cx={CX} cy={CY} r={R} fill="url(#shine)" pointerEvents="none" />
        <path d={arc(ft, 1)} fill="none" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" pointerEvents="none" />
        <path d={arc(0, ft)} fill="none" stroke={GOLD} strokeWidth="4" strokeLinecap="round" pointerEvents="none" />
        {!flight && pin[2] && (
          <g pointerEvents="none" transform={`translate(${pin[0].toFixed(1)} ${pin[1].toFixed(1)})`}>
            <path d="M0 0C-5-12-20-17-20-32A20 20 0 0 1 20-32C20-17 5-12 0 0Z" fill={GOLD} stroke={NAVY} strokeWidth="3" />
            <g transform="translate(0 -33) rotate(-38)"><rect x="-9" y="-6" width="18" height="9" rx="2" fill={NAVY} /><rect x="-2" y="2" width="4" height="11" rx="2" fill={NAVY} /></g>
          </g>
        )}
        {flight && (
          <g pointerEvents="none">
            <ellipse cx={CX + 10 + 26 * alt} cy={CY + 26 + 34 * alt} rx="22" ry="9" fill="#0B2E57" fillOpacity="0.22" />
            <g transform={`translate(${CX} ${CY}) rotate(${heading.toFixed(1)}) scale(${(1.5 + 0.7 * alt).toFixed(2)})`}>
              <path d="M0-22C3-22 4-18 4-14L4-4 22 6 22 10 4 5 4 15 10 20 10 23 0 20-10 23-10 20-4 15-4 5-22 10-22 6-4-4-4-14C-4-18-3-22 0-22Z" fill="#FFFFFF" stroke={NAVY} strokeWidth="2" strokeLinejoin="round" />
              <path d="M-2-16h4v4h-4Z" fill="#2F86E0" />
            </g>
          </g>
        )}
        {!outlines && <text x={CX} y={CY} textAnchor="middle" fill="#FFFFFF" fontSize="22">Loading the world…</text>}
      </svg>

      <svg className="cloud driftBack front" aria-hidden="true" viewBox="0 0 200 100" style={{ left: "46%", top: 200, width: 200 }}><path d={CLOUD} /></svg>
      <svg className="cloud drift front" aria-hidden="true" viewBox="0 0 200 100" style={{ right: "9%", top: 380, width: 170 }}><path d={CLOUD} /></svg>

      <div className="landing" aria-live="polite" data-landed={landed}>
        <div className="landCard">
          <div>
            <div className="landTitle">Landed in {capital}{CAPITALS[city] && <span> · {city}</span>}</div>
            <div className="landLine">{here ? here.corpus : "No dated corpus yet · an agent can fetch today's official text"}</div>
          </div>
          {here?.status === "live" && <button type="button" className="landGo" onClick={() => onEnter(here.tab)}>Ask {here.short} law →</button>}
          {here?.status === "review" && <button type="button" className="landReview" onClick={() => onEnter(here.tab)}>See the review →</button>}
          {here?.status !== "live" && <button type="button" className="landGo" onClick={() => { window.location.hash = `live/${encodeURIComponent(city)}`; }}>Ask live →</button>}
        </div>
        <svg viewBox="0 0 1440 250" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          {sky.map((s, i) => <path key={i} d={s.d} fill={s.f} stroke={s.s} strokeWidth={s.w} strokeLinejoin="round" />)}
        </svg>
      </div>

      <header className="globeHead">
        <a className="brand" href="#" aria-label="ilovelegal home"><Logo /><span>ilovelegal<span>.dev</span></span></a>
        <nav aria-label="Countries with a corpus">
          {QUICK.map(([name, label]) => (
            <button key={name} type="button" aria-pressed={sel === name} onClick={() => (landed && sel === name ? onEnter(COUNTRIES[name].tab) : fly(name))}>{label}</button>
          ))}
          <Proof />
        </nav>
      </header>

      <section className="globeIntro">
        <h1>The law as it stood, on any date.</h1>
        <p>Click a country. Fly there. Ask its law about any date.</p>
        {finding && (
          <a className="globeFinding" href="#us/audit">
            {narrow ? <><strong>{finding.rules} expiring US tax rules found.</strong> <b>See them →</b></> : <>
              <strong>We read the 1994–2024 editions of {finding.sections} US tax sections in one go and found {finding.rules} expiring rules.</strong>
              {" "}<span>Text search misses {finding.missed} of the sections. <b>See the audit →</b></span>
            </>}
          </a>
        )}
      </section>

      <div className="globeLegend">
        <span><i style={{ background: GOLD }} />Dated history</span>
        <span><i style={{ background: "#B8A4F5" }} />In review</span>
        <span><i style={{ background: "#9BD58E" }} />Ask live (today&rsquo;s text)</span>
        <span className="hint">· drag to spin, click to fly</span>
      </div>
      {flight && (
        <div className="flying" role="status">Flying to {flight.name === "United States of America" ? "the United States" : flight.name}…
          <span><span style={{ width: `${Math.round(ft * 100)}%` }} /></span>
        </div>
      )}
    </div>
  );
}

const CLOUD = "M30 90C5 90 5 55 32 55C32 25 75 18 88 42C100 20 145 22 148 52C175 50 185 90 160 90Z";
