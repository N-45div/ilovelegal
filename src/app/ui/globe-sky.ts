// Capitals and their skylines for the globe home page: where the plane lands, and the city that rises.
// Drawn in a 1440 × 250 box; every city gets a seeded skyline, some a landmark in the middle.

export type Shape = { d: string; f: string; s: string; w: number };

const NAVY = "#12304A", GOLD = "#FFB020", IVORY = "#F7F1E3", WIN = "#FFD66B";
const rp = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const circ = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const S = (d: string, f: string, s?: string, w?: number): Shape => ({ d, f, s: s || "none", w: w || 0 });

type LandmarkKey = keyof typeof LANDMARKS;

/** Country name (as in the outline data) → [capital, longitude, latitude, landmark]. */
export const CAPITALS: Record<string, [string, number, number, LandmarkKey?]> = {
  France: ["Paris", 2.35, 48.86, "eiffel"], "United Kingdom": ["London", -0.13, 51.51, "bigben"],
  Egypt: ["Cairo", 31.24, 30.04, "pyramids"], Japan: ["Tokyo", 139.69, 35.69, "fuji"],
  "United States of America": ["Washington, D.C.", -77.04, 38.91, "capitol"], India: ["New Delhi", 77.21, 28.61, "gate"],
  Italy: ["Rome", 12.5, 41.9, "colosseum"], China: ["Beijing", 116.4, 39.9, "temple"],
  Russia: ["Moscow", 37.62, 55.76, "onion"], Germany: ["Berlin", 13.4, 52.52, "brandenburg"],
  Greece: ["Athens", 23.73, 37.98, "parthenon"], Netherlands: ["Amsterdam", 4.9, 52.37, "canal"],
  Spain: ["Madrid", -3.7, 40.42], Canada: ["Ottawa", -75.7, 45.42], Brazil: ["Brasília", -47.88, -15.79],
  Australia: ["Canberra", 149.13, -35.28], Mexico: ["Mexico City", -99.13, 19.43], Argentina: ["Buenos Aires", -58.38, -34.6],
  "South Africa": ["Pretoria", 28.19, -25.75], Nigeria: ["Abuja", 7.49, 9.06], Kenya: ["Nairobi", 36.82, -1.29],
  Indonesia: ["Jakarta", 106.85, -6.21], Turkey: ["Ankara", 32.85, 39.93], "Saudi Arabia": ["Riyadh", 46.68, 24.71],
  "South Korea": ["Seoul", 126.98, 37.57], Belgium: ["Brussels", 4.35, 50.85], Switzerland: ["Bern", 7.45, 46.95],
  Portugal: ["Lisbon", -9.14, 38.72], Poland: ["Warsaw", 21.01, 52.23], Sweden: ["Stockholm", 18.07, 59.33],
  Norway: ["Oslo", 10.75, 59.91], Ireland: ["Dublin", -6.26, 53.35], Austria: ["Vienna", 16.37, 48.21],
  Morocco: ["Rabat", -6.84, 34.02], Thailand: ["Bangkok", 100.5, 13.76], Vietnam: ["Hanoi", 105.85, 21.03],
  Pakistan: ["Islamabad", 73.05, 33.68], Bangladesh: ["Dhaka", 90.41, 23.81], Philippines: ["Manila", 120.98, 14.6],
  Colombia: ["Bogotá", -74.07, 4.71], Peru: ["Lima", -77.04, -12.05], Chile: ["Santiago", -70.67, -33.45],
  Iran: ["Tehran", 51.39, 35.69], Ukraine: ["Kyiv", 30.52, 50.45], "New Zealand": ["Wellington", 174.78, -41.29],
  Denmark: ["Copenhagen", 12.57, 55.68], Finland: ["Helsinki", 24.94, 60.17], Czechia: ["Prague", 14.42, 50.08],
  Hungary: ["Budapest", 19.04, 47.5], Romania: ["Bucharest", 26.1, 44.43],
};

// Each landmark: the x range it occupies (front buildings keep clear of it) and its shapes.
const LANDMARKS = {
  eiffel: (): [[number, number], Shape[]] => [[660, 780], [
    S("M676 250Q700 205 708 160L713 95L718 40L720 14L722 40L727 95L732 160Q740 205 764 250L744 250Q732 220 720 220Q708 220 696 250Z", NAVY),
    S(rp(700, 158, 40, 6), NAVY), S(rp(709, 93, 22, 5), NAVY), S(rp(719, 4, 2, 12), GOLD)]],
  bigben: (): [[number, number], Shape[]] => {
    const out = [S(rp(736, 196, 170, 54), NAVY)];
    for (let x = 742; x < 900; x += 16) out.push(S(`M${x} 196l4 -12l4 12Z`, NAVY));
    let w = ""; for (let y = 206; y < 244; y += 14) for (let x = 744; x < 898; x += 12) w += rp(x, y, 5, 8);
    out.push(S(w, WIN), S(rp(704, 84, 32, 166), NAVY), S("M702 84L738 84L731 62L720 22L709 62Z", NAVY),
      S(circ(720, 104, 11), IVORY, NAVY, 2), S(rp(719, 96, 2, 9), NAVY));
    return [[690, 910], out];
  },
  pyramids: (): [[number, number], Shape[]] => [[560, 930], [
    S("M560 250L670 130L780 250Z", "#E8B85A"), S("M670 130L780 250L700 250Z", "#C9963C"),
    S("M690 250L780 160L870 250Z", "#EDC36B"), S("M780 160L870 250L800 250Z", "#CC9A42"),
    S("M840 250L885 205L930 250Z", "#E8B85A"), S("M885 205L930 250L898 250Z", "#C9963C")]],
  capitol: (): [[number, number], Shape[]] => {
    const out = [S(rp(600, 200, 240, 50), IVORY, NAVY, 2), S(rp(684, 158, 72, 42), IVORY, NAVY, 2),
      S("M680 160A40 40 0 0 1 760 160Z", IVORY, NAVY, 2), S(rp(714, 106, 12, 16), IVORY, NAVY, 2), S("M714 106L720 94L726 106Z", NAVY)];
    let w = ""; for (const x0 of [610, 770]) for (let y = 210; y < 244; y += 14) for (let x = x0; x < x0 + 60; x += 12) w += rp(x, y, 5, 8);
    out.push(S(w, NAVY), S("M878 250L882 74L888 62L894 74L898 250Z", IVORY, NAVY, 2));
    return [[590, 910], out];
  },
  gate: (): [[number, number], Shape[]] => [[660, 780], [
    S("M682 250L682 124L758 124L758 250L738 250L738 180A18 18 0 0 0 702 180L702 250Z", "#D29A66", NAVY, 2),
    S(rp(676, 110, 88, 14), "#D29A66", NAVY, 2), S(rp(698, 96, 44, 14), "#D29A66", NAVY, 2), S("M704 96A16 10 0 0 1 736 96Z", "#D29A66", NAVY, 2)]],
  colosseum: (): [[number, number], Shape[]] => {
    const out = [S("M600 250L600 146Q720 124 840 146L840 250Z", "#E2B98A", NAVY, 2)];
    let a = ""; for (const y of [158, 190, 222]) for (let x = 610; x < 830; x += 24) a += `M${x} ${y + 22}v-14a6 6 0 0 1 12 0v14Z`;
    out.push(S(a, "#8A5A36"));
    return [[590, 850], out];
  },
  temple: (): [[number, number], Shape[]] => [[650, 790], [
    S(rp(670, 236, 100, 14), IVORY, NAVY, 2), S(rp(680, 224, 80, 12), IVORY, NAVY, 2), S(rp(694, 196, 52, 28), "#C0392B"),
    S("M662 200L720 176L778 200Z", "#1F4E8C"), S(rp(700, 160, 40, 20), "#C0392B"), S("M674 164L720 140L766 164Z", "#1F4E8C"),
    S(rp(708, 126, 24, 18), "#C0392B"), S("M686 130L720 104L754 130Z", "#1F4E8C"), S("M717 104L720 84L723 104Z", GOLD)]],
  onion: (): [[number, number], Shape[]] => {
    const out = [S(rp(610, 214, 230, 36), "#C0392B", NAVY, 2)];
    for (const [cx, top, c] of [[650, 150, "#D64545"], [700, 108, "#2E8B57"], [748, 132, "#2F6FB0"], [794, 160, GOLD]] as const) {
      out.push(S(rp(cx - 13, top, 26, 250 - top), "#EADBC2", NAVY, 2),
        S(`M${cx - 17} ${top}Q${cx - 22} ${top - 22} ${cx} ${top - 40}Q${cx + 22} ${top - 22} ${cx + 17} ${top}Z`, c, NAVY, 2),
        S(rp(cx - 1.5, top - 52, 3, 12), GOLD));
    }
    return [[606, 840], out];
  },
  brandenburg: (): [[number, number], Shape[]] => {
    const out: Shape[] = [];
    for (let i = 0; i < 6; i++) out.push(S(rp(628 + i * 36, 162, 12, 88), IVORY, NAVY, 2));
    out.push(S(rp(616, 144, 208, 18), IVORY, NAVY, 2), S(rp(672, 120, 96, 24), IVORY, NAVY, 2),
      S("M700 120L708 104L716 112L724 98L732 112L740 104L748 120Z", NAVY));
    return [[610, 830], out];
  },
  parthenon: (): [[number, number], Shape[]] => {
    const out = [S(rp(592, 236, 256, 14), IVORY, NAVY, 2)];
    for (let i = 0; i < 8; i++) out.push(S(rp(606 + i * 31, 168, 14, 68), IVORY, NAVY, 2));
    out.push(S(rp(598, 152, 244, 16), IVORY, NAVY, 2), S("M596 152L720 116L844 152Z", IVORY, NAVY, 2));
    return [[590, 850], out];
  },
  canal: (): [[number, number], Shape[]] => {
    const out: Shape[] = [];
    const hs = [150, 172, 140, 182, 160, 150], cs = ["#B5523B", "#2F6FB0", "#3E7D4F", "#7A4A8C", "#C98B2B", "#B5523B"];
    let w = "";
    hs.forEach((h, i) => {
      const x = 600 + i * 40, t = 250 - h;
      out.push(S(rp(x, t, 40, h), cs[i], NAVY, 2),
        S(`M${x} ${t}L${x} ${t - 10}L${x + 8} ${t - 10}L${x + 8} ${t - 20}L${x + 14} ${t - 20}L${x + 14} ${t - 30}L${x + 26} ${t - 30}L${x + 26} ${t - 20}L${x + 32} ${t - 20}L${x + 32} ${t - 10}L${x + 40} ${t - 10}L${x + 40} ${t}Z`, cs[i], NAVY, 2));
      for (let y = t + 12; y < 236; y += 22) w += rp(x + 8, y, 9, 13) + rp(x + 23, y, 9, 13);
    });
    out.push(S(w, IVORY));
    return [[600, 840], out];
  },
  fuji: (): [[number, number], Shape[]] => {
    const out = [S("M440 250L670 116Q720 102 770 116L1000 250Z", "#86ACCD"),
      S("M670 116L690 136L704 124L720 140L736 124L750 136L770 116Q720 102 670 116Z", "#FFFFFF"),
      S(rp(708, 110, 24, 140), "#EADBC2", NAVY, 2)];
    for (const [y, w] of [[236, 92], [206, 80], [176, 68], [146, 56], [116, 44]])
      out.push(S(`M${720 - w / 2 - 10} ${y}Q${720 - w / 2} ${y - 4} ${720 - w / 2 + 4} ${y - 12}L${720 + w / 2 - 4} ${y - 12}Q${720 + w / 2} ${y - 4} ${720 + w / 2 + 10} ${y}Z`, "#C0392B", NAVY, 2));
    out.push(S("M718 104L720 70L722 104Z", GOLD));
    return [[660, 780], out];
  },
  court: (): [[number, number], Shape[]] => {
    const out = [S(rp(606, 238, 228, 12), IVORY, NAVY, 2)];
    for (let i = 0; i < 6; i++) out.push(S(rp(624 + i * 36, 160, 14, 78), IVORY, NAVY, 2));
    out.push(S(rp(612, 148, 216, 12), IVORY, NAVY, 2), S("M604 148L720 104L836 148Z", IVORY, NAVY, 2), S(circ(720, 132, 7), GOLD, NAVY, 2));
    return [[600, 840], out];
  },
};

function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The skyline of a country's capital (a courthouse when it has no landmark), the same every time. */
export function citySkyline(country: string): Shape[] {
  const r = rng(hash(country));
  const [[s0, s1], landmark] = LANDMARKS[CAPITALS[country]?.[3] ?? "court"]();
  const out: Shape[] = [];
  for (let x = -20; x < 1460;) {
    const w = 40 + (r() * 60 | 0), h = 90 + (r() * 100 | 0);
    out.push(S(rp(x, 250 - h, w, h), "#B9D7EE"));
    if (r() < 0.2) out.push(S(rp(x + w / 2 - 1, 250 - h - 20, 2, 20), "#B9D7EE"));
    x += w + 2;
  }
  out.push(...landmark);
  const cols = ["#24506F", "#2E5F84", "#1C4462", "#35688F"];
  let win = "";
  for (let x = -20; x < 1460;) {
    const w = 36 + (r() * 48 | 0), h = 50 + (r() * 110 | 0);
    if (x + w > s0 - 14 && x < s1 + 14) { x = s1 + 14; continue; }
    const t = 250 - h, v = r();
    out.push(S(rp(x, t, w, h), cols[r() * 4 | 0]));
    if (v < 0.2) out.push(S(`M${x} ${t}L${x + w / 2} ${t - 16}L${x + w} ${t}Z`, "#1C4462"));
    else if (v < 0.35) out.push(S(`M${x + 6} ${t}A${w / 2 - 6} ${(w / 2 - 6) * 0.7} 0 0 1 ${x + w - 6} ${t}Z`, "#2E5F84"));
    else if (v < 0.5) out.push(S(rp(x + w / 2 - 1, t - 22, 2, 22), "#1C4462"));
    for (let wy = t + 10; wy < 238; wy += 14) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (r() < 0.4) win += rp(wx, wy, 6, 8);
    x += w + (r() * 6 | 0);
  }
  out.push(S(win, WIN), S("M0 250L0 240Q360 230 720 238Q1080 246 1440 234L1440 250Z", "#7CC46B"));
  return out;
}
