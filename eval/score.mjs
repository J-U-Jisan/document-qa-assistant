const normalize = (text) => typeof text === "string" ? text.replace(/\s+/gu, " ").trim() : "";
const lower = (text) => normalize(text).toLowerCase();

function pointsTo(item, evidence) {
  return item.fileName === evidence.fileName && item.pageNumber === evidence.pageNumber;
}

function chunkAtSourceId(sourceId, matches) {
  const rank = /^S([1-9][0-9]*)$/u.exec(sourceId)?.[1];
  return rank ? matches[Number(rank) - 1] : undefined;
}

function quoteIsGrounded(citation, matches, excerpts) {
  if (typeof citation.quote !== "string" || !normalize(citation.quote)) return false;
  const chunk = chunkAtSourceId(citation.sourceId, matches);
  const excerpt = excerpts.find(({ sourceId }) => sourceId === citation.sourceId);

  // Match the source location and the words that actually reached the model.
  return Boolean(chunk && excerpt && pointsTo(citation, chunk) &&
    citation.firstWord === chunk.firstWord && citation.lastWord === chunk.lastWord &&
    normalize(chunk.text).includes(normalize(citation.quote)) &&
    normalize(excerpt.text).includes(normalize(citation.quote)));
}

function promptExcerpts(prompt) {
  if (!Array.isArray(prompt)) return [];
  const userMessage = prompt.find(({ role }) => role === "user");
  if (!userMessage) return [];
  try {
    const excerpts = JSON.parse(userMessage.content)?.excerpts;
    return Array.isArray(excerpts) ? excerpts : [];
  } catch {
    return [];
  }
}

function answerGrade(test, matches, reply, excerpts) {
  if (reply.status !== test.expectedStatus) {
    return { pass: false, reason: `Expected ${test.expectedStatus}, got ${reply.status}.` };
  }
  if (!Array.isArray(reply.citations)) {
    return { pass: false, reason: "Missing citation array in the answer response." };
  }
  if (test.expectedStatus !== "answered") {
    return reply.citations.length === 0 && normalize(reply.answer)
      ? { pass: true }
      : { pass: false, reason: "The fallback should have a message and no citations." };
  }
  if (!lower(reply.answer).includes(lower(test.evidence.inQuote))) {
    return { pass: false, reason: "The answer text did not contain the expected fact." };
  }
  if (!reply.citations.some((cite) =>
    pointsTo(cite, test.evidence) && typeof cite.quote === "string" &&
    lower(cite.quote).includes(lower(test.evidence.inQuote)),
  )) {
    return { pass: false, reason: "The cited quote did not contain the expected fact from the expected file and page." };
  }

  if (!reply.citations.every((cite) => quoteIsGrounded(cite, matches, excerpts))) {
    return { pass: false, reason: "A quote did not match its retrieved chunk and the excerpt sent to Ollama." };
  }
  return { pass: true };
}

export function scoreCase(test, matches, reply) {
  const { evidence } = test;
  const firstRelevant = evidence
    ? matches.findIndex((match) => pointsTo(match, evidence) && lower(match.text).includes(lower(evidence.inChunk)))
    : -1;
  const excerpts = promptExcerpts(reply.prompt);
  const evidenceInPrompt = evidence ? excerpts.some(({ sourceId, text }) => {
    const chunk = chunkAtSourceId(sourceId, matches);
    return chunk && pointsTo(chunk, evidence) && lower(text).includes(lower(evidence.inChunk));
  }) : null;

  return {
    id: test.id,
    question: test.question,
    expectedStatus: test.expectedStatus,
    evidence: evidence ?? null,
    firstRelevantRank: firstRelevant >= 0 ? firstRelevant + 1 : null,
    evidenceInPrompt,
    matches: matches.map(({ fileName, pageNumber, firstWord, lastWord, text, distance }) =>
      ({ fileName, pageNumber, firstWord, lastWord, text, distance })),
    answer: {
      status: reply.status,
      text: reply.answer,
      citations: reply.citations,
      ...answerGrade(test, matches, reply, excerpts),
    },
  };
}

export function summarize(cases) {
  const answerable = cases.filter(({ expectedStatus }) => expectedStatus === "answered");
  const fallback = cases.filter(({ expectedStatus }) => expectedStatus !== "answered");
  return {
    totalCases: cases.length,
    answerableCases: answerable.length,
    hitAt1: answerable.filter(({ firstRelevantRank }) => firstRelevantRank === 1).length,
    hitAt3: answerable.filter(({ firstRelevantRank }) => firstRelevantRank !== null && firstRelevantRank <= 3).length,
    supportedAnswers: answerable.filter(({ answer }) => answer.pass).length,
    fallbackCases: fallback.length,
    correctFallbacks: fallback.filter(({ answer }) => answer.pass).length,
    passedAnswers: cases.filter(({ answer }) => answer.pass).length,
  };
}
