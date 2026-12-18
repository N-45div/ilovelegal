"use client";
import { useRef } from "react";

const REPO = "https://github.com/N-45div/ilovelegal";

// Every figure here is measured and documented in README.md ("Results") and eval/README.md.
const ROWS: [string, string, boolean?][] = [
  ["Frontier models from memory (paper, 11 models)", "3.0%"],
  ["Retrieval over today's text (paper's static RAG)", "2.7%"],
  ["Proprietary date-aware retriever (paper)", "98.3%"],
  ["Savant reading all 1,051 versions in one prompt", "98.1%"],
  ["ilovelegal: two whole-corpus reads + checks in code", "98.6%", true],
];

/** "Proof" pill: opens the measured results, so a visitor sees them before the repo. */
export function Proof() {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="proofPill" onClick={() => ref.current?.showModal()}>
        Proof · 0 wrong of 403 verified
      </button>
      <dialog ref={ref} className="proofDialog" aria-labelledby="proofTitle" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <div className="proofBody">
          <h2 id="proofTitle">Measured, not claimed</h2>
          <p>FiscalQA Pro&rsquo;s 209 dated questions on the French tax code, scored with the paper&rsquo;s strict check (article cited and exact value):</p>
          <table>
            <tbody>
              {ROWS.map(([what, score, ours]) => (
                <tr key={what} className={ours ? "ours" : undefined}><td>{what}</td><td>{score}</td></tr>
              ))}
            </tbody>
          </table>
          <ul>
            <li><b>409 questions</b> across the paper&rsquo;s set and two of ours: <b>403 verified, none of them wrong</b>; 6 flagged for a human, with both readings shown.</li>
            <li><b>One US question = 5,521,184 prompt tokens</b>, 5,520,896 served from Savant&rsquo;s cache: two reads of every version of 29 sections, 1994&ndash;2024.</li>
            <li><b>One read of all 444 US versions</b> listed the rules written to run out: 28 with their quote checked word for word, in 18 sections, 7 of which a text search for the 2025/2026 dates misses (US page, &ldquo;What was scheduled to run out&rdquo;).</li>
            <li><b>Why read everything when a date filter exists?</b> A filter needs to know the article first; the paper&rsquo;s date-aware retriever gets 98.3% that way. Reading every version lets one prompt pick the article, compare its neighbours that differ by one number, and say what changed between any two dates, while code still checks the dates.</li>
          </ul>
          <p className="proofLinks">
            <a href={`${REPO}#results`} target="_blank" rel="noreferrer">Results in the README</a>
            <a href={`${REPO}/blob/main/eval/README.md`} target="_blank" rel="noreferrer">Per-question scores and the 6 flagged</a>
            <a href="https://github.com/rosecymbler/fiscal-fr-bench" target="_blank" rel="noreferrer">The benchmark</a>
          </p>
          <button type="button" className="proofClose" onClick={() => ref.current?.close()}>Close</button>
        </div>
      </dialog>
    </>
  );
}
