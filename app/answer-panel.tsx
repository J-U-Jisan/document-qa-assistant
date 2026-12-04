"use client";

import { useState, type FormEvent } from "react";
import type { AnswerResult } from "../lib/grounded-answer";
import { maxQuestionLength } from "../lib/question";

const outcomeTitles: Record<AnswerResult["status"], string> = {
  answered: "Answer",
  needs_clarification: "Clarification needed",
  insufficient_evidence: "Insufficient evidence",
  no_sources: "No indexed excerpts",
  unverified: "Unverified reply",
  context_limit: "Prompt limit",
  output_limit: "Reply limit",
};

export default function AnswerPanel() {
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setResult(null);
    setError("");
    setPending(true);

    try {
      const response = await fetch("/api/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: form.get("question") }),
      });
      const payload: AnswerResult | { error: string } = await response.json();
      if ("error" in payload) {
        setError(payload.error);
      } else {
        setResult(payload);
      }
    } catch {
      setError("Could not ask Ollama through the app. Confirm Next.js is running and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="answer-heading">
      <h2 id="answer-heading">Ask your documents</h2>
      <p>Ollama finds supporting quotes and reviews them against the retrieved excerpts.</p>
      <form className="question-form" onSubmit={ask}>
        <label htmlFor="answer-question">Question</label>
        <textarea
          id="answer-question"
          name="question"
          rows={3}
          maxLength={maxQuestionLength}
          required
          disabled={pending}
        />
        <button type="submit" disabled={pending}>{pending ? "Asking Ollama…" : "Ask Ollama"}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <div aria-live="polite" className="answer-result">
        {result && (
          <>
            <h3>{outcomeTitles[result.status]}</h3>
            {result.status === "answered"
              ? result.citations.map(({ sourceId, quote }) => (
                <p key={sourceId}>
                  {quote}{" "}<a href={`#answer-source-${sourceId}`}>[{sourceId}]</a>
                </p>
              ))
              : <p>{result.answer}</p>}
            {result.budget.omittedExcerpts > 0 && (
              <p className="budget-note">The prompt budget left out {result.budget.omittedExcerpts} retrieved
                {result.budget.omittedExcerpts === 1 ? " excerpt." : " excerpts."}</p>
            )}
          </>
        )}
      </div>
      {result && result.citations.length > 0 && (
        <div className="answer-sources">
          <h3>Sources</h3>
          <ul>
            {result.citations.map(({ sourceId, fileName, pageNumber, firstWord, lastWord }) => (
              <li id={`answer-source-${sourceId}`} key={sourceId} tabIndex={-1}>
                <strong>[{sourceId}] {fileName}</strong>
                <div>{pageNumber !== null && `Page ${pageNumber} · `}Words {firstWord}–{lastWord}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result && <PromptDetails title="Inspect prompt and budget" report={result} />}
      {result?.evidenceReview && (
        <PromptDetails title="Inspect evidence review and budget" report={result.evidenceReview} />
      )}
      {result?.scopeReview && (
        <PromptDetails title="Inspect scope review and budget" report={result.scopeReview} />
      )}
    </section>
  );
}

function PromptDetails({ title, report }: {
  title: string;
  report: Pick<AnswerResult, "prompt" | "budget">;
}) {
  const { prompt, budget } = report;
  if (prompt.length === 0 && budget.omittedExcerpts === 0) return null;

  return (
    <details className="answer-prompt">
      <summary>{title}</summary>
      <h4>Token budget</h4>
      <dl className="answer-budget">
        <div>
          <dt>Context window</dt>
          <dd>{budget.contextTokens.toLocaleString()} tokens</dd>
        </div>
        <div>
          <dt>Reserved for reply</dt>
          <dd>{budget.reservedOutputTokens} tokens</dd>
        </div>
        {budget.estimatedInputTokens !== null && (
          <div>
            <dt>Estimated prompt</dt>
            <dd>{budget.estimatedInputTokens.toLocaleString()} / {budget.inputTokenBudget.toLocaleString()} tokens</dd>
          </div>
        )}
        <div>
          <dt>Retrieved excerpts</dt>
          <dd>{budget.includedExcerpts} included · {budget.omittedExcerpts} omitted</dd>
        </div>
        {budget.reportedInputTokens !== undefined && (
          <div>
            <dt>Ollama prompt count</dt>
            <dd>{budget.reportedInputTokens.toLocaleString()} tokens</dd>
          </div>
        )}
        {budget.reportedOutputTokens !== undefined && (
          <div>
            <dt>Ollama reply count</dt>
            <dd>{budget.reportedOutputTokens.toLocaleString()} tokens</dd>
          </div>
        )}
      </dl>
      {prompt.map(({ role, content }) => (
        <div key={role}>
          <h4>{role === "system" ? "System instructions" : "Input data (user message)"}</h4>
          <pre tabIndex={0}>{content}</pre>
        </div>
      ))}
    </details>
  );
}
