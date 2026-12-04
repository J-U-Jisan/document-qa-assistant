import { createHash } from "node:crypto";
import { chunkSections, maxChunkWords, type ChunkSettings, type TextChunk } from "../../../../lib/chunk-text";
import { storeDocumentIndex, type IndexReceipt } from "../../../../lib/document-index";
import { documentErrorResponse, DocumentRequestError, readDocumentUpload } from "../../../../lib/document-upload";
import { embeddingProvider, EmbeddingError } from "../../../../lib/embedding-provider";
import { extractSections } from "../../../../lib/extract-document";

export const runtime = "nodejs";

const maxIndexChunks = 128;
const maxChunkCharacters = 12_000;

function readChunkSettings(form: FormData): ChunkSettings {
  const sizeInput = form.get("chunkSize");
  const overlapInput = form.get("overlap");
  const size = typeof sizeInput === "string" && sizeInput.trim() ? Number(sizeInput) : NaN;
  const overlap = typeof overlapInput === "string" && overlapInput.trim() ? Number(overlapInput) : NaN;

  if (!Number.isInteger(size) || size < 1 || size > maxChunkWords) {
    throw new DocumentRequestError(`Set chunk size to a whole number from 1 to ${maxChunkWords}.`, 400);
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new DocumentRequestError("Use a whole number for overlap, from 0 to one less than the chunk size.", 400);
  }
  return { size, overlap };
}

export async function POST(request: Request) {
  try {
    const { form, file, extension } = await readDocumentUpload(request);
    const settings = readChunkSettings(form);
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Hash the file bytes before PDF.js can take ownership of the buffer.
    const documentId = createHash("sha256").update(bytes).digest("hex");
    const sections = await extractSections(bytes, extension);

    const chunks: TextChunk[] = [];
    for (const chunk of chunkSections(sections, settings)) {
      if (chunks.length === maxIndexChunks) {
        throw new DocumentRequestError(
          `This file produces more than ${maxIndexChunks} chunks. Increase the size, reduce overlap, or use a shorter file.`,
          422,
        );
      }
      if (chunk.text.length > maxChunkCharacters) {
        throw new DocumentRequestError("One chunk contains too much text. Try a smaller chunk size or shorter file.", 422);
      }
      chunks.push(chunk);
    }
    if (chunks.length === 0) {
      throw new DocumentRequestError("This file contains no chunks to embed.", 422);
    }

    const { model, dimensions } = embeddingProvider;
    const vectors = await embeddingProvider.embedDocuments(chunks.map((chunk) => chunk.text));
    storeDocumentIndex({
      documentId, fileName: file.name, model, dimensions, settings,
      chunks: chunks.map((chunk, index) => ({ ...chunk, embedding: vectors[index] })),
    });

    const receipt: IndexReceipt = {
      fileName: file.name, model, dimensions, settings, chunkCount: chunks.length,
      sampleValues: vectors[0].slice(0, 6).map(Math.fround),
    };
    return Response.json(receipt);
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return documentErrorResponse(error) ?? Response.json(
      { error: "Could not save the document index. Check that the project data folder is writable and try again." },
      { status: 500 },
    );
  }
}
