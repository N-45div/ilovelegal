// The generative-UI vocabulary for an answer: which components Savant may place, with what props.
// Shared by the server (to write Savant's OpenUI Lang system prompt) and the client (to render it).
// Data components take no figures as props: they read the checked facts, so a layout can never misstate them.
import { z } from "zod/v4";

export const SPECS = {
  Answer: {
    description: "Root. The answer page, top to bottom. Always the root statement.",
    props: z.object({ blocks: z.array(z.any()).describe("Components in reading order") }),
  },
  Lead: {
    description:
      "One plain-language sentence answering the question, in the question's language. May repeat the checked figure; any other number is removed.",
    props: z.object({ text: z.string() }),
  },
  Figure: {
    description:
      "The checked amount, big, on the illustrated panel, with the date picker and version arrows. Shows when the answer is verified, or when FACTS.bracket is set: then the panel itself marks the date as not confirmed.",
    props: z.object({ label: z.string().describe("What the amount is, e.g. 'Annual tax per pylon over 350 kV'. No numbers.") }),
  },
  Proof: {
    description: "The three checks and the sentence of the law in force on that date, with the figure highlighted, and a link to the official source. Always include it.",
    props: z.object({}),
  },
  Timeline: {
    description: "Every version of this section over time, marking which versions state the same amount. Good for 'since when' or 'has it changed' questions.",
    props: z.object({ caption: z.string().describe("Short caption, no numbers") }),
  },
  AnswerText: {
    description:
      "Savant's whole verified answer as written. Use it when FACTS.multi is set (an answer with several amounts, such as how something changed): it shows the text with a note that only one amount was checked.",
    props: z.object({}),
  },
  Caution: {
    description: "A plain warning when the answer is not verified: say what could not be confirmed and suggest checking the official source. No numbers.",
    props: z.object({ text: z.string() }),
  },
  Readings: {
    description: "Savant's two raw readings side by side, for a human to check. Use only when the answer is not verified.",
    props: z.object({}),
  },
  FollowUps: {
    description: "Up to 3 short follow-up questions the reader might ask next about the same section, in the question's language. Clicking one asks it.",
    props: z.object({ questions: z.array(z.string()).max(3) }),
  },
} as const;

export type ComponentName = keyof typeof SPECS;

export const RULES = [
  "Write one statement per line; the first line is root = Answer([...]).",
  "Verified answer: Lead, then Figure, then Proof, then optionally Timeline, then FollowUps.",
  "FACTS.multi set (several amounts): Lead (no figures), AnswerText, Proof, Timeline, FollowUps. Never Figure.",
  "FACTS.bracket set (status flagged: the editions of FACTS.bracket.before and FACTS.bracket.after state the same amounts, but no edition confirms the date itself): Lead (the amount is the same in both editions; the exact date is not confirmed), Figure, Caution (check the official source), Proof, FollowUps. Never call it verified or confirmed.",
  "Answer not verified (no FACTS.bracket): Lead (saying it could not be confirmed, no figure), Caution, Readings, Proof, FollowUps.",
  "Write Lead, Caution and FollowUps in the language of the question (French for France, English for the US).",
  "Never write a figure, date or section number that is not in the FACTS; the screen fills in checked figures itself.",
  "Output only OpenUI Lang. No prose, no code fences.",
];

export const EXAMPLES = [
  `root = Answer([lead, fig, proof, more])
lead = Lead("Le 12 juin 2021, la taxe annuelle sur les pylônes de plus de 350 kV était de 5 196 € par pylône.")
fig = Figure("Taxe annuelle par pylône de plus de 350 kV")
proof = Proof()
more = FollowUps(["Comment ce montant a-t-il évolué depuis 2002 ?", "Quel était le montant pour les pylônes de 200 à 350 kV ?"])`,
  `root = Answer([lead, warn, both, proof, more])
lead = Lead("We could not confirm the credit for this date.")
warn = Caution("The yearly editions do not confirm the text on this date, so the law may have changed. Check the official source.")
both = Readings()
proof = Proof()
more = FollowUps(["What was the credit on 1 January of that year?"])`,
  `root = Answer([lead, fig, warn, proof, more])
lead = Lead("The 2010 and 2011 editions both state a credit of $1,000 per child; the exact date is not confirmed.")
fig = Figure("Child tax credit per child")
warn = Caution("The text changed during this year, so check the official source for this exact date.")
proof = Proof()
more = FollowUps(["What was the credit on 1 January 2011?"])`,
];
