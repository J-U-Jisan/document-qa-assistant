const model = "nomic-embed-text:v1.5";
const dimensions = 768;
const embedUrl = "http://127.0.0.1:11434/api/embed";
const batchSize = 16;

interface EmbeddingProvider {
  model: string;
  dimensions: number;
  embedDocuments(texts: readonly string[]): Promise<number[][]>;
  embedQuery(question: string): Promise<number[]>;
}

export class EmbeddingError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

async function requestEmbeddings(input: string[]): Promise<number[][]> {
  const signal = AbortSignal.timeout(90_000);
  try {
    const response = await fetch(embedUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // A shorter input would produce a vector for only part of the text.
      body: JSON.stringify({ model, input, truncate: false }),
      redirect: "error",
      signal,
    });

    if (response.status === 404) {
      throw new EmbeddingError(`Embedding model missing. Run ollama pull ${model}.`, 503);
    }
    if (response.status === 400) {
      const body: { error?: unknown } | null = await response.json().catch(() => null);
      if (typeof body?.error === "string" && /context (length|window)|too many tokens/i.test(body.error)) {
        throw new EmbeddingError("The input exceeds the embedding model's token limit. Shorten the question or use a smaller chunk size.", 422);
      }
    }
    if (!response.ok) {
      throw new EmbeddingError(`Ollama returned HTTP ${response.status} while embedding. Check its terminal output.`);
    }

    const body: { embeddings?: unknown } | null = await response.json();
    const vectors = body?.embeddings;
    if (
      !Array.isArray(vectors) ||
      vectors.length !== input.length ||
      !vectors.every((vector) =>
        Array.isArray(vector) &&
        vector.length === dimensions &&
        vector.every((value) => typeof value === "number" && Number.isFinite(Math.fround(value))),
      )
    ) {
      throw new EmbeddingError("Ollama returned an unexpected number or shape of vectors.");
    }

    return vectors;
  } catch (error) {
    if (error instanceof EmbeddingError) throw error;
    if (signal.aborted) {
      throw new EmbeddingError("Ollama took too long to embed the text. Try again once the model is loaded.", 504);
    }
    if (error instanceof SyntaxError) {
      throw new EmbeddingError("Ollama returned invalid JSON.");
    }
    throw new EmbeddingError("Could not reach Ollama on port 11434. Start Ollama and try again.", 503);
  }
}

export const embeddingProvider: EmbeddingProvider = {
  model,
  dimensions,
  async embedDocuments(texts) {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += batchSize) {
      // Nomic uses a task prefix to prepare this text for document retrieval.
      const input = texts.slice(start, start + batchSize).map((text) => `search_document: ${text}`);
      vectors.push(...await requestEmbeddings(input));
    }
    return vectors;
  },
  async embedQuery(question) {
    // Nomic encodes questions with a different prefix in the same vector space.
    const [vector] = await requestEmbeddings([`search_query: ${question}`]);
    return vector;
  },
};
