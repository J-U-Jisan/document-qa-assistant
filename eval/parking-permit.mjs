import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { scoreCase } from "./score.mjs";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const project = fileURLToPath(new URL("../", import.meta.url));
const fileName = "fictional-parking-permits.txt";
const question = "How much extra time do I get if I extend a parking permit?";
const originalPermit = "The original parking permit lasts 30 days. The parking office opens at 9 a.m.";
const renewal = "Permit holders can renew a parking permit once for a further 7 days.";
const officeDetails = "The parking office issues replacement cards on weekdays.";

// Treat these as fixed retrieval results so wording changes cannot change the search.
const retrievedExcerpts = [originalPermit, renewal, officeDetails];

const regression = {
  id: "parking-permit-paraphrase",
  question,
  expectedStatus: "answered",
  evidence: { fileName, pageNumber: null, inChunk: renewal, inQuote: "7 days" },
};

const separateProcedures = {
  id: "extension-duration-unknown",
  question,
  expectedStatus: "insufficient_evidence",
};

const separateProcedureExcerpts = [
  "Extensions and renewals are separate procedures. Applicants must apply for a permit extension before the permit expires.",
  "Renewing an expired parking permit grants 7 new days.",
  "The parking office can process extension requests on weekdays.",
];

const extensionRule = "A permit extension adds 3 days to an active parking permit.";
const extensionAfterRenewalExcerpts = [...separateProcedureExcerpts.slice(0, 2), extensionRule];

const extensionAfterRenewal = {
  id: "extension-after-renewal",
  question,
  expectedStatus: "answered",
  evidence: { fileName, pageNumber: null, inChunk: extensionRule, inQuote: "3 days" },
  onlySourceId: "S3",
};

const comparisons = [
  { id: "renew-wording", question: question.replace("extend", "renew"), excerpts: retrievedExcerpts },
  { id: "additional-days-wording", question: "How many additional days do I get if I extend a parking permit?", excerpts: retrievedExcerpts },
  { id: "renewal-passage-first", question, excerpts: [renewal, originalPermit, officeDetails] },
  {
    id: "initial-duration-removed",
    question,
    excerpts: [originalPermit.replace("lasts 30 days", "requires a signed form"), renewal, officeDetails],
  },
  { id: "renewal-passage-only", question, excerpts: [renewal] },
];

function printCompletion(label, completion) {
  if (!completion) {
    console.log(`  ${label} skipped`);
    return;
  }
  const { text, finishReason, promptTokens, outputTokens } = completion;
  console.log(`  ${label} raw reply ${text}`);
  console.log(`  Finish ${finishReason ?? "unknown"} · ${promptTokens ?? "?"} input tokens · ${outputTokens ?? "?"} reply tokens`);
}

async function check(test, excerpts, answerFromChunks, provider) {
  const matches = excerpts.map((text, index) => {
    const firstWord = index * 20 + 1;
    return { text, fileName, pageNumber: null, firstWord, lastWord: firstWord + text.split(/\s+/u).length - 1 };
  });
  const calls = [];
  const reply = await answerFromChunks(test.question, matches, {
    ...provider,
    async generate(messages, options) {
      const completion = await provider.generate(messages, options);
      calls.push(completion);
      return completion;
    },
  });
  const { evidenceInPrompt, firstRelevantRank, answer } = scoreCase(test, matches, reply);
  const [selection, review, scope] = calls;
  const included = reply.budget.includedExcerpts;
  const reviewedAll = review !== undefined && scope !== undefined &&
    reply.evidenceReview?.budget.includedExcerpts === excerpts.length &&
    reply.scopeReview?.budget.includedExcerpts === excerpts.length;
  const expectedEvidenceIncluded = !test.evidence || evidenceInPrompt;
  const citedExpectedSource = !test.onlySourceId ||
    (reply.citations.length === 1 && reply.citations[0].sourceId === test.onlySourceId);
  const pass = expectedEvidenceIncluded && citedExpectedSource && answer.pass && included === excerpts.length && reviewedAll;
  const source = evidenceInPrompt ? `expected passage included as S${firstRelevantRank}` : "expected passage absent from prompt";
  const evidenceDetail = test.evidence ? source : "expected no citation for an extension duration";
  console.log(`${pass ? "PASS" : "FAIL"} ${test.id} · ${answer.status} · ${evidenceDetail} · ${included}/${excerpts.length} excerpts in prompt`);
  console.log(`  ${test.question}`);
  if (answer.reason) console.log(`  ${answer.reason}`);
  if (answer.pass && !citedExpectedSource) console.log(`  Expected a single citation to ${test.onlySourceId}.`);
  if (answer.pass && !reviewedAll) console.log("  Expected both reviews to receive every supplied excerpt.");
  printCompletion("Answer selection", selection);
  printCompletion("Evidence review", review);
  printCompletion("Scope review", scope);
  return pass;
}

let compiled;
try {
  // Compile the app's TypeScript in isolation using the compiler already installed for Next.js.
  compiled = await mkdtemp(join(tmpdir(), "document-qa-parking-"));
  await run(process.execPath, [
    require.resolve("typescript/bin/tsc"),
    "--outDir", compiled, "--rootDir", "lib", "--module", "Node16", "--target", "ES2022",
    "--strict", "--skipLibCheck", "--noEmitOnError",
    "lib/grounded-answer.ts", "lib/model-provider.ts",
  ], { cwd: project });
  const { answerFromChunks } = require(join(compiled, "grounded-answer.js"));
  const { getModelProvider } = require(join(compiled, "model-provider.js"));
  process.env.MODEL_PROVIDER = "ollama";
  const provider = getModelProvider();

  const paraphrasePass = await check(regression, retrievedExcerpts, answerFromChunks, provider);
  const separateProceduresPass = await check(separateProcedures, separateProcedureExcerpts, answerFromChunks, provider);
  const extensionPass = await check(extensionAfterRenewal, extensionAfterRenewalExcerpts, answerFromChunks, provider);
  console.log("\nDiagnostic comparisons");
  for (const { id, question, excerpts } of comparisons) {
    await check({ ...regression, id, question }, excerpts, answerFromChunks, provider);
  }
  process.exitCode = paraphrasePass && separateProceduresPass && extensionPass ? 0 : 1;
} catch (error) {
  console.error(`Parking permit test could not finish. ${error.stderr?.trim() || error.stdout?.trim() || error.message}`);
  process.exitCode = 2;
} finally {
  if (compiled) await rm(compiled, { recursive: true, force: true });
}
