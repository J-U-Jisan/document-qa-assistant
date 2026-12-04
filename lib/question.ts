export const maxQuestionLength = 500;
export const questionError = `Enter a question from 1 to ${maxQuestionLength} characters.`;

export function parseQuestion(input: unknown) {
  const question = typeof input === "string" ? input.trim() : "";
  return question.length > 0 && question.length <= maxQuestionLength ? question : null;
}
