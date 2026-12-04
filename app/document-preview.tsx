"use client";

import { useState, type FormEvent } from "react";
import type { ExtractedDocument } from "../lib/extract-document";
import ChunkPreview from "./chunk-preview";

export default function DocumentPreview() {
  const [preview, setPreview] = useState<{ document: ExtractedDocument; file: File } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  function clearPreview() {
    setPreview(null);
    setError("");
  }

  async function extractText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    clearPreview();
    const file = form.get("document");
    if (!(file instanceof File)) {
      setError("Choose one document to extract.");
      return;
    }
    setPending(true);

    try {
      const response = await fetch("/api/documents/extract", { method: "POST", body: form });
      const result: ExtractedDocument | { error: string } = await response.json();

      if ("error" in result) {
        setError(result.error);
      } else {
        setPreview({ document: result, file });
      }
    } catch {
      setError("Could not get a preview. Confirm the app is running and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="document-preview-heading">
      <h2 id="document-preview-heading">Document preview</h2>
      <p id="document-help">Choose a TXT or a PDF with selectable text. Up to 5 MiB per file and 30 pages per PDF.</p>
      <form className="upload-form" onSubmit={extractText}>
        <label htmlFor="document-file">Document file</label>
        <input
          id="document-file"
          name="document"
          type="file"
          accept=".txt,.pdf"
          aria-describedby="document-help"
          onChange={clearPreview}
          disabled={pending}
          required
        />
        <button disabled={pending}>{pending ? "Extracting…" : "Extract text"}</button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="document-preview">
        <div aria-live="polite">
          {preview && <h3>{preview.document.fileName}</h3>}
        </div>
        {preview?.document.sections.map(({ pageNumber, text }) => (
          <div className="text-section" key={pageNumber ?? "text-file"}>
            {pageNumber !== null && <h4>Page {pageNumber}</h4>}
            {text ? (
              <pre tabIndex={0} aria-label={pageNumber === null ? "Extracted text" : `Text from page ${pageNumber}`}>
                {text}
              </pre>
            ) : (
              <p>No selectable text on this page.</p>
            )}
          </div>
        ))}
      </div>
      {preview && <ChunkPreview sections={preview.document.sections} file={preview.file} />}
    </section>
  );
}
