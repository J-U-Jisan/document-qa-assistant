import type { ExtractedDocument } from "./extract-document";

type TextSection = ExtractedDocument["sections"][number];

export const maxChunkWords = 80;

export type ChunkSettings = {
  size: number;
  overlap: number;
};

export type TextChunk = {
  pageNumber: number | null;
  firstWord: number;
  lastWord: number;
  text: string;
  // The character count of the repeated text at the start of this chunk.
  overlapLength: number;
};

const endOfWord = (word: RegExpExecArray) => word.index + word[0].length;

export function* chunkSections(
  sections: readonly TextSection[],
  { size, overlap }: ChunkSettings,
): Generator<TextChunk> {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError("Chunk size must be a positive whole number.");
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new RangeError("Overlap must be a whole number from 0 to size minus 1.");
  }

  const step = size - overlap;
  for (const { pageNumber, text } of sections) {
    const words = text.matchAll(/\S+/g);
    let nextWord = words.next();
    let chunkWords: RegExpExecArray[] = [];
    let firstWord = 1;

    // Start a chunk only if it can include at least one new word.
    while (!nextWord.done) {
      while (chunkWords.length < size && !nextWord.done) {
        chunkWords.push(nextWord.value);
        nextWord = words.next();
      }

      const start = chunkWords[0].index;
      const end = endOfWord(chunkWords[chunkWords.length - 1]);
      const overlapEnd = firstWord > 1 && overlap > 0 ? endOfWord(chunkWords[overlap - 1]) : start;

      yield {
        pageNumber,
        firstWord,
        lastWord: firstWord + chunkWords.length - 1,
        text: text.slice(start, end),
        overlapLength: overlapEnd - start,
      };

      // Keep the trailing overlap and advance the start by the remaining words.
      chunkWords = chunkWords.slice(step);
      firstWord += step;
    }
  }
}
