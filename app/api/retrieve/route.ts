import { EmbeddingError } from "../../../lib/embedding-provider";
import { parseQuestion, questionError } from "../../../lib/question";
import { retrieveChunks, type RetrievalResult } from "../../../lib/retrieve-chunks";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let input: { question?: unknown; topK?: unknown } | null;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Send the question as JSON." }, { status: 400 });
  }

  const question = parseQuestion(input?.question);
  if (!question) {
    return Response.json({ error: questionError }, { status: 400 });
  }

  const topK = input?.topK ?? 3;
  if (typeof topK !== "number" || !Number.isInteger(topK) || topK < 1 || topK > 8) {
    return Response.json({ error: "Choose a result count from 1 to 8." }, { status: 400 });
  }

  try {
    const matches = await retrieveChunks(question, topK);
    const result: RetrievalResult = { question, matches };
    return Response.json(result);
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("SQLite retrieval failed", error);
    return Response.json({ error: "Could not search the local SQLite index. Check the dev server output." }, { status: 500 });
  }
}
