// Savant's system prompt for writing an answer's layout in OpenUI Lang, generated from the shared component specs.
import { createLibrary, defineComponent } from "@openuidev/lang-core";
import { SPECS, RULES, EXAMPLES } from "./spec";
import type { Facts } from "./facts";

const library = createLibrary({
  components: Object.entries(SPECS).map(([name, s]) => defineComponent({ name, description: s.description, props: s.props, component: null })),
  root: "Answer",
});

export const PRESENT_SYSTEM = library.prompt({
  preamble:
    "You lay out the answer to a question about tax law on a date. The answer has already been checked against the " +
    "text in force on that date; you only choose and order components and write short plain-language lines. " +
    "The FACTS are the only source of truth.",
  additionalRules: RULES,
  examples: EXAMPLES,
});

/** What Savant sees: the question and the checked facts (long texts trimmed). */
export function presentUser(f: Facts): string {
  const slim = {
    state: f.status === "verified" ? "verified"
      : f.bracket ? `not verified: same figures in the ${f.bracket.before} and ${f.bracket.after} editions, date not confirmed`
      : "not verified",
    ...f,
    timeline: `${f.timeline.length} versions; ${f.timeline.filter((t) => t.states).length} state the same amount`,
    readings: f.readings && { read: f.readings.read.slice(0, 1500), locate: f.readings.locate.slice(0, 1500) },
    answer: f.answer.slice(0, 1500),
    multi: f.multi && { text: f.multi.text.slice(0, 2500) },
  };
  return `FACTS:\n${JSON.stringify(slim, null, 1)}\n\nWrite the OpenUI Lang for this answer.`;
}
