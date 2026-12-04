"use client";

import { useState } from "react";
import { chunkSections, maxChunkWords, type TextChunk } from "../lib/chunk-text";
import type { ExtractedDocument } from "../lib/extract-document";
import EmbeddingPanel from "./embedding-panel";

const maxPreviewChunks = 24;

function wordsLabel(count: number) {
  return `${count} ${count === 1 ? "word" : "words"}`;
}

export default function ChunkPreview({ sections, file }: { sections: ExtractedDocument["sections"]; file: File }) {
  const [size, setSize] = useState(20);
  const [overlap, setOverlap] = useState(5);

  const chunks: TextChunk[] = [];
  let hasMore = false;
  for (const chunk of chunkSections(sections, { size, overlap })) {
    if (chunks.length === maxPreviewChunks) {
      hasMore = true;
      break;
    }
    chunks.push(chunk);
  }

  return (
    <div className="chunk-preview" role="region" aria-labelledby="chunk-preview-heading">
      <h3 id="chunk-preview-heading">Chunk preview</h3>
      <p>Chunk size is the maximum number of words in a chunk. Overlap repeats the last words in the next chunk.</p>

      <div className="chunk-controls">
        <div className="chunk-setting">
          <label htmlFor="chunk-size">Chunk size</label>
          <span aria-hidden="true">{wordsLabel(size)}</span>
          <input
            id="chunk-size"
            type="range"
            min={1}
            max={maxChunkWords}
            value={size}
            aria-valuetext={wordsLabel(size)}
            onChange={(event) => {
              const nextSize = event.currentTarget.valueAsNumber;
              setSize(nextSize);
              setOverlap((previous) => Math.min(previous, nextSize - 1));
            }}
          />
        </div>
        <div className="chunk-setting">
          <label htmlFor="chunk-overlap">Overlap</label>
          <span aria-hidden="true">{wordsLabel(overlap)}</span>
          <input
            id="chunk-overlap"
            type="range"
            min={0}
            max={size - 1}
            value={overlap}
            disabled={size === 1}
            aria-valuetext={wordsLabel(overlap)}
            onChange={(event) => setOverlap(event.currentTarget.valueAsNumber)}
          />
        </div>
      </div>

      <p className="chunk-summary" role="status">
        {hasMore
          ? `Showing the first ${maxPreviewChunks} chunks.`
          : `${chunks.length} ${chunks.length === 1 ? "chunk" : "chunks"}.`}
        {" "}Each new chunk starts {wordsLabel(size - overlap)} later.
      </p>
      <EmbeddingPanel file={file} size={size} overlap={overlap} />
      <p className="chunk-legend"><mark>Highlighted words</mark> repeat from the previous chunk.</p>
      <ol className="chunk-list">
        {chunks.map(({ pageNumber, firstWord, lastWord, text, overlapLength }) => (
          <li key={`${pageNumber ?? "txt"}-${firstWord}`}>
            <h4>
              {pageNumber !== null && `Page ${pageNumber} · `}
              Words {firstWord}–{lastWord}
            </h4>
            <p className="chunk-text">
              {overlapLength > 0 && <mark>{text.slice(0, overlapLength)}</mark>}
              {text.slice(overlapLength)}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}
