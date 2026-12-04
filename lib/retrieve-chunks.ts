import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as sqliteVec from "sqlite-vec";
import { databasePath, vectorBlob } from "./document-index";
import { embeddingProvider } from "./embedding-provider";

export type RetrievedChunk = {
  chunkId: number;
  fileName: string;
  pageNumber: number | null;
  firstWord: number;
  lastWord: number;
  text: string;
  distance: number;
};

export type RetrievalResult = {
  question: string;
  matches: RetrievedChunk[];
};

type ScoredRow = Omit<RetrievedChunk, "distance"> & { distance: number | null };

const compatibleChunks = `
  FROM chunks AS c
  JOIN documents AS d ON d.id = c.document_id
  WHERE d.embedding_model = ?
    AND d.embedding_dimensions = ?
    AND length(c.embedding) = ?
`;

export async function retrieveChunks(question: string, topK: number): Promise<RetrievedChunk[]> {
  if (!existsSync(databasePath)) return [];

  const db = new DatabaseSync(databasePath, { readOnly: true, allowExtension: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const { model, dimensions } = embeddingProvider;
    const vectorBytes = dimensions * Float32Array.BYTES_PER_ELEMENT;
    const compatible = [model, dimensions, vectorBytes];
    if (!db.prepare(`SELECT 1 ${compatibleChunks} LIMIT 1`).get(...compatible)) return [];

    const questionVector = await embeddingProvider.embedQuery(question);
    sqliteVec.load(db);
    db.enableLoadExtension(false);

    // Score every compatible vector. The smallest distances are the nearest.
    const rows = db.prepare(`
      SELECT c.id AS chunkId, d.file_name AS fileName, c.page_number AS pageNumber,
             c.first_word AS firstWord, c.last_word AS lastWord, c.text,
             vec_distance_cosine(c.embedding, ?) AS distance
      ${compatibleChunks}
      ORDER BY distance ASC NULLS LAST, c.id ASC
      LIMIT ?
    `).all(vectorBlob(questionVector), ...compatible, topK) as ScoredRow[];

    return rows.filter((row): row is RetrievedChunk => row.distance !== null);
  } finally {
    db.close();
  }
}
