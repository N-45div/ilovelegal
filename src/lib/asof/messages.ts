// Error messages the API returns, in the country's language.
import type { Lang } from "./numbers";

export const MSG = {
  fr: {
    date: "Choisissez une date entre 1950 et 2030.",
    dates: "Choisissez deux dates dans l'ordre.",
    question: "Posez une question (8 à 1 000 caractères).",
    outOfScope: (n: number) => `Cet article ne fait pas partie des ${n} articles du corpus : nous ne répondons pas sans le texte.`,
    article: "Article inconnu.",
    version: "Version inconnue.",
    noKey: "Savant n'est pas configuré sur ce serveur.",
    busy: "Trop de questions en direct : réessayez dans quelques minutes.",
    down: "Savant n'a pas pu répondre à temps (lecture trop longue ou capacité). Réessayez dans quelques minutes, ou choisissez une question suggérée ; aucune réponse n'est inventée.",
    beyond: (until: string) => `Le corpus couvre jusqu'au ${until} : nous ne répondons pas pour une date plus récente.`,
    before: (from: string) => `Le corpus commence le ${from} : nous ne répondons pas pour une date plus ancienne.`,
  },
  en: {
    date: "Pick a date between 1950 and 2030.",
    dates: "Pick two dates, earliest first.",
    question: "Ask a question (8 to 1,000 characters).",
    outOfScope: (n: number) => `That section is not one of the ${n} sections we hold, so we do not answer it without the text.`,
    article: "Unknown section.",
    version: "Unknown version.",
    noKey: "Savant is not configured on this server.",
    busy: "Too many live questions: try again in a few minutes.",
    down: "Savant could not answer in time (a long read or capacity). Try again in a few minutes, or pick a suggested question; no answer is made up.",
    beyond: (until: string) => `The corpus runs until ${until}, so we do not answer for a later date.`,
    before: (from: string) => `The corpus starts on ${from}, so we do not answer for an earlier date.`,
  },
} satisfies Record<Lang, unknown>;
