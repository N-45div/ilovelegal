// Props of the presentational answer pieces (implemented in answer-parts.tsx, styled from the design).
// generated-answer.tsx places them where Savant's OpenUI Lang layout says, with props filled from checked facts.
import type { Facts } from "@/lib/present/facts";

export type { Iso as Country } from "@/lib/countries";
import type { Iso as Country } from "@/lib/countries";

export type LeadProps = { text: string };

export type AmountPanelProps = {
  country: Country;
  lang: "fr" | "en";
  label: string; // what the amount is
  figure: string; // "5 196 €", "$2,000"
  date: string; // YYYY-MM-DD
  versionLabel: string; // e.g. "Version V0882 · 12 Jun 2021 → 6 May 2022" (already localized)
  minDate: string;
  maxDate: string;
  onDate: (date: string) => void;
  onPrev?: () => void; // undefined = disabled
  onNext?: () => void;
  /** Set when the date itself is not confirmed (same figures in the editions around it), shown on the figure. */
  caveat?: string;
};

export type ProofProps = {
  lang: "fr" | "en";
  checks: { ok: boolean; label: string }[];
  quote: Facts["quote"];
  caption: string; // "Article 1519 A du CGI · V0882 · 12 juin 2021 – 6 mai 2022"
  url?: string;
  linkText: string; // "Légifrance" | "GovInfo"
};

export type TimelineProps = {
  lang: "fr" | "en";
  caption: string;
  versions: Facts["timeline"];
  onPick: (from: string) => void; // ask again on that version's start date
};

export type CautionProps = { text: string };

export type ReadingsProps = { lang: "fr" | "en"; read: string; locate: string };

export type FollowUpsProps = { title: string; questions: string[]; onPick: (q: string) => void };

/** Shown under the generated layout when the number check hid a generated line. */
export type GuardNoteProps = { lang: "fr" | "en"; hidden: number };
