export type ModelMessage = {
  role: "system" | "user";
  content: string;
};

type GenerationOptions = {
  format?: Record<string, unknown>;
  contextTokens?: number;
  maxOutputTokens?: number;
  temperature?: number;
};

export interface ModelProvider {
  label: string;
  supportsStructuredOutput: boolean;
  generate(messages: ModelMessage[], options?: GenerationOptions): Promise<ModelCompletion>;
}

export type ModelCompletion = {
  text: string;
  finishReason?: string;
  promptTokens?: number;
  outputTokens?: number;
};

const errorStatuses = {
  model_missing: 503,
  ollama_unavailable: 503,
  ollama_timeout: 504,
  context_limit: 422,
  ollama_bad_response: 502,
};

export class ModelProviderError extends Error {
  readonly code: keyof typeof errorStatuses;
  readonly status: number;

  constructor(code: keyof typeof errorStatuses, message: string) {
    super(message);
    this.code = code;
    this.status = errorStatuses[code];
  }
}

function readTokenCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

const mock: ModelProvider = {
  label: "Mock (fixed response)",
  supportsStructuredOutput: false,
  // The fixed answer lets you trace the app without loading a model.
  async generate() {
    return { text: "A library catalog helps you find books and other materials." };
  },
};

const ollamaModel = "qwen3:4b-instruct-2507-q4_K_M";
const ollamaUrl = "http://127.0.0.1:11434/api/chat";

const ollama: ModelProvider = {
  label: `Ollama · ${ollamaModel}`,
  supportsStructuredOutput: true,
  async generate(messages, options) {
    const signal = AbortSignal.timeout(90_000);

    try {
      const response = await fetch(ollamaUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ollamaModel,
          messages,
          stream: false,
          format: options?.format,
          // Keep the evidence we selected intact if the request hits a limit.
          truncate: false,
          shift: false,
          options: {
            num_ctx: options?.contextTokens ?? 2048,
            num_predict: options?.maxOutputTokens ?? 96,
            temperature: options?.temperature,
          },
        }),
        redirect: "error",
        signal,
      });

      if (response.status === 404) {
        throw new ModelProviderError("model_missing", `Chat model missing. Run ollama pull ${ollamaModel}, then retry.`);
      }

      if (!response.ok) {
        const body: { error?: unknown } | null = await response.json().catch(() => null);
        const detail = typeof body?.error === "string" ? body.error : "";
        if (response.status === 413 || /context (length|window)|too many tokens|prompt (is )?too long/i.test(detail)) {
          throw new ModelProviderError("context_limit", "The prompt exceeded Ollama's context limit. Shorten the question or index smaller chunks.");
        }
        if (response.status === 503) {
          throw new ModelProviderError("ollama_unavailable", "Ollama is busy or unavailable. Check that it is running, then retry.");
        }
        throw new ModelProviderError("ollama_bad_response", `Ollama returned HTTP ${response.status}. Check its terminal output, then retry.`);
      }

      const body: {
        message?: { content?: unknown };
        done?: unknown;
        done_reason?: unknown;
        prompt_eval_count?: unknown;
        eval_count?: unknown;
      } | null = await response.json();
      const finishReason = typeof body?.done_reason === "string" ? body.done_reason : undefined;
      const text = typeof body?.message?.content === "string" ? body.message.content.trim() : "";

      if (body?.done !== true || (!text && finishReason !== "length")) {
        throw new ModelProviderError("ollama_bad_response", "Ollama did not return a complete reply. Check its terminal output, then retry.");
      }

      return {
        text,
        finishReason,
        promptTokens: readTokenCount(body.prompt_eval_count),
        outputTokens: readTokenCount(body.eval_count),
      };
    } catch (error) {
      if (error instanceof ModelProviderError) throw error;
      if (signal.aborted) {
        throw new ModelProviderError("ollama_timeout", "Ollama timed out. Wait for the model to finish loading, then retry.");
      }
      if (error instanceof SyntaxError) {
        throw new ModelProviderError("ollama_bad_response", "Ollama returned an unreadable reply. Check its terminal output, then retry.");
      }

      throw new ModelProviderError("ollama_unavailable", "Could not reach Ollama on port 11434. Start Ollama and try again.");
    }
  },
};

export function getModelProvider(): ModelProvider | undefined {
  switch (process.env.MODEL_PROVIDER ?? "mock") {
    case "mock":
      return mock;
    case "ollama":
      return ollama;
    default:
      return undefined;
  }
}
