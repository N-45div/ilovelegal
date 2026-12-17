import type { Country } from "./answer-parts.types";

export type Tab = Country | "in";
const IVORY = '#F7F1E3';
const rp = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const S = (d: string, f: string, s?: string, w?: number) => ({ d, f, s: s || 'none', w: w || 0 });

export const THEMES = {
  fr: {
    city: 'Paris', countryName: 'France', badge: 'Official source', badgeBg: '#E4F0E8', badgeFg: '#176344',
    sky: ['#B9D9F6', '#E3EFFB', '#FBF1EC'], accent: '#2B4C9B', bands: ['#2B4C9B', '#FFFFFF', '#E1474A'], foot: '#22386F',
    back: '#CCDDF0', blds: ['#3D5A8C', '#4A6AA0', '#2F4A78', '#5876AA'], roof: '#2F4A78', win: '#FFE08A', ground: '#9BCB86', lm: 'eiffel'
  },
  us: {
    city: 'Washington, D.C.', countryName: 'United States', badge: 'Agent-built', badgeBg: '#FFF1CC', badgeFg: '#7A4A00',
    sky: ['#A6D2F6', '#D9EDFC', '#F5FAFE'], accent: '#1D3A6B', bands: ['#1D3A6B', '#FFFFFF', '#C8102E'], foot: '#1D3A6B',
    back: '#C4DAEE', blds: ['#2A4A7F', '#1D3A6B', '#3B5B91', '#7A8FAF'], roof: '#1D3A6B', win: '#FFE08A', ground: '#8CC47A', lm: 'capitol'
  },
  in: {
    city: 'New Delhi', countryName: 'India', badge: 'In review', badgeBg: '#EDE6FF', badgeFg: '#3B2A7A',
    sky: ['#FFD2A1', '#FFE7CC', '#FFF7EC'], accent: '#C25A00', bands: ['#FF9933', '#FFFFFF', '#138808'], foot: '#7A3A00',
    back: '#F2D3B3', blds: ['#B5653A', '#C98B5B', '#9C5530', '#D29A66'], roof: '#8A4A28', win: '#FFF1B8', ground: '#8CC47A', lm: 'gate'
  },
} as const;

type Landmark = [[number, number], ReturnType<typeof S>[]];
const LANDMARKS = {
  eiffel: (): Landmark => [[660, 780], [
    S('M676 250Q700 205 708 160L713 95L718 40L720 14L722 40L727 95L732 160Q740 205 764 250L744 250Q732 220 720 220Q708 220 696 250Z', '#1F2F55'),
    S(rp(700, 158, 40, 6), '#1F2F55'), S(rp(709, 93, 22, 5), '#1F2F55'), S(rp(719, 4, 2, 12), '#FFB020')]],
  capitol: (t: { accent: string }): Landmark => {
    const out = [S(rp(600, 200, 240, 50), IVORY, t.accent, 2), S(rp(684, 158, 72, 42), IVORY, t.accent, 2),
    S('M680 160A40 40 0 0 1 760 160Z', IVORY, t.accent, 2), S(rp(714, 106, 12, 16), IVORY, t.accent, 2), S('M714 106L720 94L726 106Z', t.accent)];
    let w = ''; for (const x0 of [610, 770]) for (let y = 210; y < 244; y += 14) for (let x = x0; x < x0 + 60; x += 12) w += rp(x, y, 5, 8);
    out.push(S(w, t.accent), S('M878 250L882 74L888 62L894 74L898 250Z', IVORY, t.accent, 2));
    return [[590, 910], out];
  },
  gate: (): Landmark => [[660, 780], [
    S('M682 250L682 124L758 124L758 250L738 250L738 180A18 18 0 0 0 702 180L702 250Z', '#D29A66', '#7A3A00', 2),
    S(rp(676, 110, 88, 14), '#D29A66', '#7A3A00', 2), S(rp(698, 96, 44, 14), '#D29A66', '#7A3A00', 2), S('M704 96A16 10 0 0 1 736 96Z', '#D29A66', '#7A3A00', 2)]],
};

function hash(s: string) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: number) { let a = seed; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function skyline(key: Tab) {
  const t = THEMES[key], r = rng(hash(t.city));
  const [[s0, s1], lm] = LANDMARKS[t.lm](t);
  const out = [];
  for (let x = -20; x < 1460;) { const w = 40 + (r() * 60 | 0), h = 90 + (r() * 100 | 0); out.push(S(rp(x, 250 - h, w, h), t.back)); x += w + 2; }
  out.push(...lm);
  let win = '';
  for (let x = -20; x < 1460;) {
    const w = 36 + (r() * 48 | 0), h = 50 + (r() * 110 | 0);
    if (x + w > s0 - 14 && x < s1 + 14) { x = s1 + 14; continue; }
    const top = 250 - h, v = r();
    out.push(S(rp(x, top, w, h), t.blds[r() * 4 | 0]));
    if (v < 0.2) out.push(S(`M${x} ${top}L${x + w / 2} ${top - 16}L${x + w} ${top}Z`, t.roof));
    else if (v < 0.35) out.push(S(`M${x + 6} ${top}A${w / 2 - 6} ${(w / 2 - 6) * 0.7} 0 0 1 ${x + w - 6} ${top}Z`, t.roof));
    for (let wy = top + 10; wy < 238; wy += 14) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (r() < 0.4) win += rp(wx, wy, 6, 8);
    x += w + (r() * 6 | 0);
  }
  out.push(S(win, t.win), S('M0 250L0 240Q360 230 720 238Q1080 246 1440 234L1440 250Z', t.ground));
  return out;
}

export function Skyline({ tab }: { tab: Tab }) {
  return (
    <svg className="skyline" viewBox="0 0 1440 250" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {skyline(tab).map((s, i) => <path key={i} d={s.d} fill={s.f} stroke={s.s} strokeWidth={s.w} strokeLinejoin="round" />)}
    </svg>
  );
}

export function Sky({ india }: { india: boolean }) {
  return <>
    <svg className="drift" aria-hidden="true" viewBox="0 0 200 100" style={{ position: 'absolute', left: '6%', top: '120px', width: '260px', opacity: '0.9', animation: 'drift 36s ease-in-out infinite alternate' }}>
      <path d="M30 90C5 90 5 55 32 55C32 25 75 18 88 42C100 20 145 22 148 52C175 50 185 90 160 90Z" fill="#FFFFFF" />
    </svg>
    <svg className="drift" aria-hidden="true" viewBox="0 0 200 100" style={{ position: 'absolute', right: '8%', top: '70px', width: '200px', opacity: '0.8', animation: 'drift 44s ease-in-out infinite alternate-reverse' }}>
      <path d="M30 90C5 90 5 55 32 55C32 25 75 18 88 42C100 20 145 22 148 52C175 50 185 90 160 90Z" fill="#FFFFFF" />
    </svg>
    {india && <>
      <svg className="bob" aria-hidden="true" viewBox="0 0 60 90" style={{ position: 'absolute', right: '22%', top: '150px', width: '46px', animation: 'bob 5s ease-in-out infinite' }}>
        <path d="M30 2L56 30L30 58L4 30Z" fill="#FF9933" stroke="#7A3A00" strokeWidth="2" />
        <path d="M30 2V58M4 30H56" stroke="#7A3A00" strokeWidth="1.5" />
        <path d="M30 58C26 70 36 76 30 88" fill="none" stroke="#7A3A00" strokeWidth="1.5" />
      </svg>
      <svg className="bob" aria-hidden="true" viewBox="0 0 60 90" style={{ position: 'absolute', right: '31%', top: '96px', width: '34px', animation: 'bob 6.5s ease-in-out infinite' }}>
        <path d="M30 2L56 30L30 58L4 30Z" fill="#138808" stroke="#0B4A05" strokeWidth="2" />
        <path d="M30 2V58M4 30H56" stroke="#0B4A05" strokeWidth="1.5" />
        <path d="M30 58C26 70 36 76 30 88" fill="none" stroke="#0B4A05" strokeWidth="1.5" />
      </svg>
    </>}
  </>;
}

export function Logo() {
  return (
    <svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">
      <path d="M14 50C4 50 3 36 14 34C13 21 29 16 35 26C40 15 57 18 56 32C64 33 63 50 52 50Z" fill="#FFFFFF" stroke="#12304A" strokeWidth="3" strokeLinejoin="round" />
      <g transform="rotate(-38 33 34)"><rect x="22" y="25" width="22" height="10" rx="3" fill="#FFB020" stroke="#12304A" strokeWidth="2.5" />
        <rect x="31" y="34" width="4" height="16" rx="2" fill="#12304A" /></g>
      <rect x="17" y="53" width="22" height="5" rx="2.5" fill="#12304A" />
    </svg>
  );
}

const tours = {
  fr: [
    ['Paris', 'M36 66Q54 42 56 6H60Q62 42 80 66H68Q58 45 48 66ZM47 42H69V46H47ZM51 24H65V27H51Z'],
    ['Marseille', 'M12 66Q38 48 56 48V25L63 13L70 25V39H85L96 50V66ZM61 16V5H65V16Z'],
    ['Lyon', 'M23 66V29L28 17L33 29V34H45V21L50 8L55 21V31H68V21L73 8L78 21V34H88V29L93 17L98 29V66Z'],
    ['Toulouse', 'M25 66V47H42V39H45V30H48V21H51L58 4L65 21H68V30H71V39H74V47H91V66Z'],
    ['Nice', 'M12 66V42H23V32Q36 12 49 32V42H60V34H92V42H101V66ZM34 24V13H38V24Z'],
    ['Nantes', 'M10 66V33L21 18L32 33V44H48V28L58 8L68 28V44H82V33L93 18L104 33V66Z'],
    ['Strasbourg', 'M25 66V31H33L40 3L47 31H71L76 23L81 31H91V66ZM50 26L58 16L66 26Z'],
    ['Montpellier', 'M20 66V29H28V38H44V29H72V38H88V29H96V66H75V43H41V66ZM39 28L58 13L77 28Z'],
    ['Bordeaux', 'M8 66V49L27 37L40 44V30H49Q58 11 67 30H76V44L89 37L108 49V66ZM56 24V9H60V24Z'],
    ['Lille', 'M14 66V46H42V27L49 21V16L58 3L67 16V21L74 27V46H102V66Z']
  ],
  us: [
    ['Washington', 'M8 66L11 16L15 9L19 16L22 66ZM32 66V45H48V37H45Q45 21 61 18V11H68V18Q84 21 84 37H81V45H99V66Z'],
    ['New York', 'M17 66V24H28V66ZM35 66V35H40V23H45V14H49V3H52V14H56V23H61V35H66V66ZM72 66V31L80 14L88 31V66Z'],
    ['Los Angeles', 'M13 66V27H28V66ZM36 66V20H40V13H57V20H61V66ZM68 66V35L83 23V66ZM89 66V37H102V66Z'],
    ['Chicago', 'M16 66V32H35V15H38V5H40V15H52V5H54V15H57V24H66V66ZM75 66L78 20H81V8H83V20H91V8H93V20H96L99 66Z'],
    ['Houston', 'M16 66V32H35V66ZM40 66V12H56L64 22V66ZM70 66V30L84 18L96 30V66Z'],
    ['Phoenix', 'M11 66V42H27V66ZM38 66V50Q24 50 29 28H34V43H38V13H45V33H51V20H57Q60 41 45 41V66ZM65 66V23H84V66ZM90 66V38H104V66Z'],
    ['Philadelphia', 'M12 66V34L26 18V66ZM34 66V38L49 11V5H52V11L64 38V66ZM70 66V39L85 15V9H88V15L99 39V66Z'],
    ['San Antonio', 'M16 66V43H31Q32 31 48 31Q64 31 65 43H75V66ZM86 66V27L76 24V15H87V4H91V15H102V24L92 27V66Z'],
    ['San Diego', 'M8 66V55H19V39H25V53H46V12H49V53H82L94 43L104 45L89 66ZM41 46H19L41 18ZM54 44V13L78 44Z'],
    ['Dallas', 'M15 66V38H38V66ZM44 66V13H61V66ZM82 66V36A13 13 0 1 1 88 36V66Z']
  ]
};
function stopAt(tab: Country, i: number) {
  const [name, d] = tours[tab][i];
  const random = rng(hash(name));
  let roofs = '', lights = '';
  for (let x = 0; x < 116; x += 12) {
    const top = Math.floor(38 + random() * 18);
    roofs += rp(x, top, 10, 66 - top);
    if (x < 24 || x > 86) lights += rp(x + 3, top + 4, 4, 4);
  }
  return { name, d, roofs, lights, progress: 100 * (i + 1) / tours[tab].length };
}

export function CityTour({ country, index }: { country: Country; index: number }) {
  const stop = stopAt(country, index % tours[country].length);
  return (
    <div aria-hidden="true" className="city">
      <div className="flight" aria-hidden="true">
        <svg key={stop.name} className="arrive" viewBox="0 0 350 158">
          <path d="M0 140Q50 6 175 6Q300 6 350 140Z" fill="var(--sky)" />
          <circle cx="198" cy="87" r="42" fill="#FFD36D" />
          <path d="M36 80Q27 68 48 68Q54 45 70 62Q90 59 88 80ZM240 106Q226 95 248 92Q255 76 270 90Q293 94 283 106Z" fill="white" />
          <g transform="translate(117 82)">
            <path d={stop.roofs} fill="var(--accent)" opacity=".52" />
            <path d={stop.d} fill="var(--deep)" />
            <path d={stop.lights} fill="#FFE08A" /></g>
          <path d="M0 148H350" stroke="var(--accent)" strokeLinecap="round" strokeWidth="3" />
          <path d="M30 114Q164 -53 320 101" fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="4 7" />
        </svg>
        <svg viewBox="0 0 66 50" className="plane" key={stop.name + "-plane"}>
          <path d="M3 13L14 13L24 21L45 18Q59 17 62 24Q63 31 50 32H18L3 16Z" fill="white" stroke="#12304A" strokeWidth="2.5" />
          <path d="M28 21L16 4H24L44 19ZM30 29L17 46H26L46 29" fill="#FFB020" stroke="#12304A" strokeLinejoin="round" strokeWidth="2.5" />
          <path d="M48 24H54" stroke="#12304A" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
      <h2 className="stopName">{stop.name}</h2>
      <div className="route"><div style={{ width: stop.progress + "%" }} /></div>
    </div>
  );
}
