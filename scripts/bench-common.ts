// Shared by scripts/compare-live.ts and scripts/bench-haystack.ts: the reference rates, Savant's price, the fixed
// country order, where fetched pages are kept, and the code that finds a rate in a text or an answer.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Both routes (OpenRouter, Vercel AI Gateway) list Savant 1.4 and 1.5 at $0.05 per million input tokens,
// $0.005 cached, $0.25 output (December 2026).
export const PRICE = { input: 0.05e-6, cached: 0.005e-6, output: 0.25e-6 };
export const usdOf = (prompt: number, cached: number, out: number) => (prompt - cached) * PRICE.input + cached * PRICE.cached + out * PRICE.output;
/** The most one live read can cost: 2.5M characters (about 700k tokens) in, 16k out. */
export const MAX_READ_USD = 700_000 * PRICE.input + 16_000 * PRICE.output;

export type Ref = { accept?: number[] | null; none?: boolean; pwc: string; reviewed: string };
export const REF = JSON.parse(readFileSync("data/release/vat-reference.json", "utf8")) as { source: string; url: string; retrieved: string; countries: Record<string, Ref> };

/** A fixed shuffle (hash of the name): any prefix of this order is a fair sample, not the A-to-M countries. */
export const shuffle = (n: string) => createHash("sha256").update(`ilovelegal-release:${n}`).digest("hex");
/** Each fetched page, kept locally (eval/runs is not committed: the texts are the governments', not ours to publish). */
export const pageFile = (country: string) => `eval/runs/pages/${country.replace(/[^\p{L}\p{N}]+/gu, "_")}.txt`;

/** The rate an answer gives, in percent: its first "x %", "x per cent" or "x percent". */
export const rateOf = (s: string) => {
  const m = s.replace(/(\d),(\d)/g, "$1.$2").match(/(\d+(?:\.\d+)?)\s*(?:%|per\s?cent|percent)/i);
  return m ? Number(m[1]) : null;
};

const DIGIT_ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040, 0x17e0, 0x1810, 0xff10];
/** Digits of any script as ASCII, one character for one, so positions do not move. */
const asciiDigits = (s: string) => s.replace(/\p{Nd}/gu, (ch) => {
  const c = ch.codePointAt(0)!;
  const z = DIGIT_ZEROS.find((x) => c >= x && c <= x + 9);
  return z === undefined || ch.length > 1 ? ch : String(c - z);
});
const PCT = String.raw`(?:%|٪|％|per\s?cent(?:um)?|percent|pour\s?cent|por\s?cien(?:to)?|por\s?cento|prozent|procent[oa]?|prosent(?:ti)?|percento|persen|peratus|pct)`;
/** Every place the text gives one of the rates as a percentage: "19 %", "19,0%", "19 per cent", "%19" (Turkish). */
export function refSpots(text: string, rates: number[]): number[] {
  const t = asciiDigits(text);
  const at: number[] = [];
  for (const rate of rates) {
    const [i, d] = String(rate).split(".");
    const n = d ? `${i}[.,٫]${d}0*` : `${i}(?:[.,]0+)?`;
    const re = new RegExp(String.raw`(?<![\d.,])${n}(?!\d)\s?${PCT}|(?<=^|[\s(“"'«])[%٪]\s?${n}(?![\d.,]*\d)`, "giu");
    for (const m of t.matchAll(re)) at.push(m.index!);
  }
  return at.sort((a, b) => a - b);
}
