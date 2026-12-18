// When the user moves an answer to another date, the question is asked again for that date. A question that names
// its own date ("on 1 January 2019", "aujourd'hui") would then carry two dates: drop it, the pipeline adds the new one.
const EN_MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
const FR_MONTH = "(?:janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)";

// Not after an event verb ("a child born on 1 January 2019"): there the date is part of the question.
const EVENT = "(?<!\\b(?:born|filed|paid|signed|placed|died|married|adopted|received|made|sold|bought|enacted|né|née|nés|payé|payée|signé|signée|reçu|reçue|vendu|vendue|acheté|achetée)\\s+)";

const PATTERNS = [
  new RegExp(`\\s*,?\\s*${EVENT}\\b(?:on|as of|at|in)\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+${EN_MONTH}\\s+\\d{4}`, "gi"),
  new RegExp(`\\s*,?\\s*${EVENT}\\b(?:on|as of|at|in)\\s+${EN_MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}`, "gi"),
  new RegExp(`\\s*,?\\s*${EVENT}\\b(?:le|au|du)\\s+(?:1er|\\d{1,2})\\s+${FR_MONTH}\\s+\\d{4}`, "gi"),
  new RegExp(`\\s*,?\\s*${EVENT}\\b(?:on|as of|at|au|le)\\s+\\d{4}-\\d{2}-\\d{2}`, "gi"),
  /\s*\b(?:today|currently|right now)\b/gi,
  /\s*\b(?:aujourd['’]hui|actuellement)\b/gi,
];

export function undated(question: string): string {
  let q = question;
  for (const p of PATTERNS) q = q.replace(p, "");
  q = q.replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
  // Too little left to be a question (the API wants 8 characters or more): keep the original.
  return q.replace(/[\s?.!]+$/, "").length >= 8 ? q : question;
}
