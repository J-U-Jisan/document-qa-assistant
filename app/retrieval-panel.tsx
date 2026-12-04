"use client";

import { useState, type FormEvent } from "react";
import { maxQuestionLength } from "../lib/question";
import type { RetrievalResult } from "../lib/retrieve-chunks";

const topKOptions = [1, 3, 5, 8];

export default function RetrievalPanel() {
  const [result, setResult] = useState<RetrievalResult | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setResult(null);
    setError("");
    setPending(true);

    try {
      const response = await fetch("/api/retrieve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: form.get("question"), topK: Number(form.get("topK")) }),
      });
      const payload: RetrievalResult | { error: string } = await response.json();
      if ("error" in payload) {
        setError(payload.error);
      } else {
        setResult(payload);
      }
    } catch {
      setError("Could not run the search. Confirm the app is running and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="retrieval-heading">
      <h2 id="retrieval-heading">Search stored chunks</h2>
      <p>Find the stored excerpts closest to your question. A lower cosine distance means a closer match.</p>
      <form className="question-form" onSubmit={search}>
        <label htmlFor="retrieval-question">Question</label>
        <textarea id="retrieval-question" name="question" rows={3} maxLength={maxQuestionLength} required disabled={pending} />
        <div className="retrieval-actions">
          <div>
            <label htmlFor="retrieval-top-k">Results to show</label>
            <select id="retrieval-top-k" name="topK" defaultValue={3} disabled={pending}>
              {topKOptions.map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </div>
          <button type="submit" disabled={pending}>{pending ? "Searching…" : "Find chunks"}</button>
        </div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <div aria-live="polite" className="retrieval-status">
        {result && (
          <p>
            {result.matches.length === 0
              ? "No compatible chunks are stored yet. Store embeddings for a practice file, then search again."
              : `Showing ${result.matches.length} of the closest chunks for “${result.question}”.`}
          </p>
        )}
      </div>
      {result && result.matches.length > 0 && (
        <ol className="chunk-list retrieval-results">
          {result.matches.map(({ chunkId, fileName, pageNumber, firstWord, lastWord, text, distance }) => (
            <li key={chunkId}>
              <div className="retrieval-result-heading">
                <h3>{fileName}</h3>
                <span>Distance {distance.toFixed(3)}</span>
              </div>
              <p className="retrieval-location">
                {pageNumber !== null && `Page ${pageNumber} · `}
                Words {firstWord}–{lastWord}
              </p>
              <p className="chunk-text">{text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
