"use client";

import { useState } from "react";
import type { ChunkSettings } from "../lib/chunk-text";
import type { IndexReceipt } from "../lib/document-index";

export default function EmbeddingPanel({ file, size, overlap }: ChunkSettings & { file: File }) {
  const [receipt, setReceipt] = useState<IndexReceipt | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function storeEmbeddings() {
    const form = new FormData();
    form.append("document", file);
    form.append("chunkSize", String(size));
    form.append("overlap", String(overlap));
    setPending(true);
    setReceipt(null);
    setError("");

    try {
      const response = await fetch("/api/documents/index", { method: "POST", body: form });
      const result: IndexReceipt | { error: string } = await response.json();
      if ("error" in result) {
        setError(result.error);
      } else {
        setReceipt(result);
      }
    } catch {
      setError("Could not reach the app. Confirm the dev server is running and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="embedding-panel" role="region" aria-labelledby="embedding-heading">
      <h4 id="embedding-heading">Embedding storage</h4>
      <p>Ollama turns each chunk into a vector. SQLite saves the vector alongside its source text.</p>
      <button type="button" onClick={storeEmbeddings} disabled={pending}>
        {pending ? "Creating embeddings…" : "Store embeddings"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      <div aria-live="polite">
        {receipt && (
          <dl>
            <div>
              <dt>Saved file</dt>
              <dd>{receipt.fileName}</dd>
            </div>
            <div>
              <dt>Chunks stored</dt>
              <dd>{receipt.chunkCount} at size {receipt.settings.size} and overlap {receipt.settings.overlap}</dd>
            </div>
            <div>
              <dt>Embedding model</dt>
              <dd>{receipt.model} · {receipt.dimensions} values per vector</dd>
            </div>
            <div>
              <dt>First six values from the first vector</dt>
              <dd><code>[{receipt.sampleValues.map((value) => value.toFixed(5)).join(", ")}, …]</code></dd>
            </div>
          </dl>
        )}
      </div>
    </div>
  );
}
