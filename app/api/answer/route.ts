import { EmbeddingError } from "../../../lib/embedding-provider";
import { answerFromChunks, clarifyIncompleteQuestion } from "../../../lib/grounded-answer";
import { getModelProvider, ModelProviderError } from "../../../lib/model-provider";
import { parseQuestion, questionError } from "../../../lib/question";
import { retrieveChunks } from "../../../lib/retrieve-chunks";

export const runtime = "nodejs";

const sourceLimit = 3;

function answerError(error: string, code: string, status: number) {
  return Response.json({ error, code }, { status });
}

export async function POST(request: Request) {
  let input: { question?: unknown } | null;
  try {
    input = await request.json();
  } catch {
    return answerError("Send the question as JSON.", "invalid_request", 400);
  }

  const question = parseQuestion(input?.question);
  if (!question) {
    return answerError(questionError, "invalid_question", 400);
  }

  const clarification = clarifyIncompleteQuestion(question);
  if (clarification) return Response.json(clarification);

  const provider = getModelProvider();
  if (!provider?.supportsStructuredOutput) {
    return answerError(
      "Start Next.js with MODEL_PROVIDER=ollama npm run dev to enable document answers.",
      "provider_not_configured",
      503,
    );
  }

  try {
    const matches = await retrieveChunks(question, sourceLimit);
    const result = await answerFromChunks(question, matches, provider);
    return Response.json(result);
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return answerError(error.message, "embedding_error", error.status);
    }
    if (error instanceof ModelProviderError) {
      return answerError(error.message, error.code, error.status);
    }
    console.error("Document answer failed", error);
    return answerError("Could not read the local document index. Check the Next.js terminal, then retry.", "index_error", 500);
  }
}
