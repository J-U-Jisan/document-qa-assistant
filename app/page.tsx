"use client";

import { useState } from "react";
import AnswerPanel from "./answer-panel";
import DocumentPreview from "./document-preview";
import RetrievalPanel from "./retrieval-panel";

type ModelCheckResult = {
  provider: string;
  prompt: string;
  answer: string;
};

export default function Home() {
  const [result, setResult] = useState<ModelCheckResult | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function runModelCheck() {
    setPending(true);
    setResult(null);
    setError("");

    try {
      const response = await fetch("/api/model-check", { method: "POST" });
      const payload: ModelCheckResult | { error: string } = await response.json();

      if ("error" in payload) {
        setError(payload.error);
      } else {
        setResult(payload);
      }
    } catch {
      setError("Could not complete the model check. Confirm the app is running and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main>
      <h1>Document Q&amp;A Assistant</h1>
      <DocumentPreview />
      <AnswerPanel />
      <RetrievalPanel />
      <section aria-labelledby="model-check">
        <h2 id="model-check">Model check</h2>
        <p>Send a sample question and see which provider answers.</p>
        <button type="button" onClick={runModelCheck} disabled={pending}>
          {pending ? "Waiting for response…" : "Run model check"}
        </button>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div aria-live="polite">
          {result && (
            <dl>
              <div>
                <dt>Provider</dt>
                <dd>{result.provider}</dd>
              </div>
              <div>
                <dt>Prompt</dt>
                <dd>{result.prompt}</dd>
              </div>
              <div>
                <dt>Answer</dt>
                <dd>{result.answer}</dd>
              </div>
            </dl>
          )}
        </div>
      </section>
    </main>
  );
}
