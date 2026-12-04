import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ChunkSettings, TextChunk } from "./chunk-text";

export type IndexReceipt = {
  fileName: string;
  model: string;
  dimensions: number;
  chunkCount: number;
  settings: ChunkSettings;
  sampleValues: number[];
};

type DocumentIndex = Pick<IndexReceipt, "fileName" | "model" | "dimensions" | "settings"> & {
  documentId: string;
  chunks: readonly (TextChunk & { embedding: readonly number[] })[];
};

export const databasePath = join(process.cwd(), "data", "documents.sqlite");

const createTables = `
  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    file_name TEXT NOT NULL,
    embedding_model TEXT NOT NULL,
    embedding_dimensions INTEGER NOT NULL CHECK(embedding_dimensions > 0),
    chunk_size INTEGER NOT NULL CHECK(chunk_size > 0),
    chunk_overlap INTEGER NOT NULL CHECK(chunk_overlap >= 0 AND chunk_overlap < chunk_size),
    indexed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) STRICT;

  CREATE TABLE IF NOT EXISTS chunks (
    id INTEGER PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_number INTEGER,
    first_word INTEGER NOT NULL,
    last_word INTEGER NOT NULL,
    text TEXT NOT NULL,
    embedding BLOB NOT NULL CHECK(length(embedding) > 0 AND length(embedding) % 4 = 0)
  ) STRICT;

  CREATE INDEX IF NOT EXISTS chunks_by_document ON chunks(document_id);
`;

export function vectorBlob(vector: readonly number[]) {
  // Float32 uses four bytes per value. Write the byte order explicitly.
  const bytes = Buffer.alloc(vector.length * Float32Array.BYTES_PER_ELEMENT);
  vector.forEach((value, index) => bytes.writeFloatLE(value, index * Float32Array.BYTES_PER_ELEMENT));
  return bytes;
}

export function storeDocumentIndex({ documentId, fileName, model, dimensions, settings, chunks }: DocumentIndex) {
  mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);

  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec(createTables);
    const saveDocument = db.prepare(`
      INSERT INTO documents (id, file_name, embedding_model, embedding_dimensions, chunk_size, chunk_overlap)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        file_name = excluded.file_name,
        embedding_model = excluded.embedding_model,
        embedding_dimensions = excluded.embedding_dimensions,
        chunk_size = excluded.chunk_size,
        chunk_overlap = excluded.chunk_overlap,
        indexed_at = CURRENT_TIMESTAMP
    `);
    const removeOldChunks = db.prepare("DELETE FROM chunks WHERE document_id = ?");
    const saveChunk = db.prepare(`
      INSERT INTO chunks (document_id, page_number, first_word, last_word, text, embedding)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    // Replace the old chunk set only when the entire new set can be saved.
    db.exec("BEGIN IMMEDIATE");
    try {
      saveDocument.run(documentId, fileName, model, dimensions, settings.size, settings.overlap);
      removeOldChunks.run(documentId);
      for (const chunk of chunks) {
        saveChunk.run(
          documentId, chunk.pageNumber, chunk.firstWord, chunk.lastWord, chunk.text, vectorBlob(chunk.embedding),
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
