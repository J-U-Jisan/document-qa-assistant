import { getModelProvider, ModelProviderError } from "../../../lib/model-provider";

const prompt = "What does a library catalog help you find? Answer in one short sentence.";

export async function POST() {
  const provider = getModelProvider();

  if (!provider) {
    return Response.json(
      { error: "Set MODEL_PROVIDER to mock or ollama, then restart Next.js." },
      { status: 500 },
    );
  }

  try {
    const { text: answer } = await provider.generate([{ role: "user", content: prompt }]);
    return Response.json({ provider: provider.label, prompt, answer });
  } catch (error) {
    const message =
      error instanceof ModelProviderError ? error.message : "Could not complete the model check.";

    return Response.json({ error: message }, { status: 502 });
  }
}
