import type { ModelMessage } from "./model-provider";

export const contextTokens = 4096;
export const reservedOutputTokens = 384;
export const inputTokenBudget = contextTokens - reservedOutputTokens;

const chatTemplateReserve = 256;
const encoder = new TextEncoder();

export function estimatePromptTokens(messages: readonly ModelMessage[]) {
  // Count UTF-8 bytes as a conservative estimate for the local byte-level tokenizer.
  // Roles and the chat template get their own allowance.
  return messages.reduce((total, { content }) => {
    const rawBytes = encoder.encode(content).length;
    const normalizedBytes = encoder.encode(content.normalize("NFC")).length;
    return total + Math.max(rawBytes, normalizedBytes);
  }, chatTemplateReserve);
}
