import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { cp, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { scoreCase, summarize } from "./score.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const corpus = ["library-hours.txt", "borrowing-guide.pdf"];
const settings = { chunkSize: 20, overlap: 5, topK: 3 };
const args = process.argv.slice(2);
const jsonOnly = args.includes("--json");
const log = jsonOnly ? console.error : console.log;
const interrupted = new AbortController();
const interrupt = () => interrupted.abort(new Error("Evaluation interrupted."));
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);

async function loadQuestions() {
  const questions = JSON.parse(await readFile(new URL("./questions.json", import.meta.url), "utf8"));
  const ids = new Set();
  const statuses = new Set(["answered", "insufficient_evidence", "needs_clarification"]);
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error("Add at least one case to eval/questions.json.");
  }
  for (const test of questions) {
    if (!test || typeof test.id !== "string" || !test.id || ids.has(test.id) ||
        typeof test.question !== "string" || !test.question.trim() || !statuses.has(test.expectedStatus)) {
      throw new Error("Each test needs a unique id, a question, and a valid expectedStatus.");
    }
    ids.add(test.id);
    if (test.expectedStatus === "answered") {
      const source = test.evidence;
      if (!source || !corpus.includes(source.fileName) ||
          (source.pageNumber !== null && (!Number.isInteger(source.pageNumber) || source.pageNumber < 1)) ||
          typeof source.inChunk !== "string" || !source.inChunk.trim() ||
          typeof source.inQuote !== "string" || !source.inQuote.trim()) {
        throw new Error(`Case ${test.id} needs a source file, page number, and expected text in the chunk and quote.`);
      }
    } else if (test.evidence) {
      throw new Error(`Case ${test.id} expects a fallback and should have no evidence field.`);
    }
  }
  return questions;
}

async function prepareApp(directory) {
  // A separate app directory gives Next.js and SQLite their own state.
  // Keep the package tree inside the temporary Turbopack project.
  // The filesystem can clone installed files here without downloading them again.
  const entries = ["app", "lib", "next.config.ts", "tsconfig.json", "package.json", "package-lock.json"];
  await Promise.all(entries.map((entry) => cp(join(project, entry), join(directory, entry), { recursive: true })));
  const modules = await realpath(join(project, "node_modules")).catch(() => {
    throw new Error("Install the app dependencies with npm ci before running the evaluation.");
  });
  await cp(modules, join(directory, "node_modules"), {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
}

function startApp(directory) {
  const nextCli = join(directory, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextCli, "dev", "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: directory,
    env: { ...process.env, MODEL_PROVIDER: "ollama", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const server = { child, output: "", error: null, stopped: false };
  server.closed = new Promise((resolve) => child.once("close", () => {
    server.stopped = true;
    resolve();
  }));
  const capture = (bytes) => { server.output = (server.output + bytes.toString()).slice(-8_000); };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  child.on("error", (error) => { server.error = error; });
  return server;
}

async function appOrigin(server) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.error) throw server.error;
    if (server.stopped) throw new Error("The evaluation app exited before it was ready.");
    const address = /http:\/\/127\.0\.0\.1:\d+/u.exec(server.output)?.[0];
    if (address && server.output.includes("Ready")) return address;
    await delay(100, undefined, { signal: interrupted.signal });
  }
  throw new Error("The evaluation app did not start within 30 seconds.");
}

async function stopApp(server) {
  if (server.stopped) return;
  server.child.kill("SIGTERM");
  await Promise.race([server.closed, delay(4000, undefined, { ref: false })]);
  if (!server.stopped) {
    server.child.kill("SIGKILL");
    await server.closed;
  }
}

async function post(origin, path, body, headers) {
  const response = await fetch(`${origin}${path}`, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.any([interrupted.signal, AbortSignal.timeout(190_000)]),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new Error(`${path} returned HTTP ${response.status}. ${data?.error ?? "Check the evaluation app output."}`);
  }
  return data;
}

function ask(origin, path, input) {
  return post(origin, path, JSON.stringify(input), { "Content-Type": "application/json" });
}

async function indexSamples(origin) {
  const indexed = [];
  for (const fileName of corpus) {
    const data = await readFile(join(project, "samples", fileName));
    const form = new FormData();
    form.append("document", new Blob([data]), fileName);
    form.append("chunkSize", String(settings.chunkSize));
    form.append("overlap", String(settings.overlap));
    const receipt = await post(origin, "/api/documents/index", form);
    indexed.push({ fileName, chunks: receipt.chunkCount, embeddingModel: receipt.model });
    log(`Indexed ${fileName} · ${receipt.chunkCount} chunks`);
  }
  return indexed;
}

function printSummary({ summary }) {
  console.log("");
  console.log(`Retrieval hit@1   ${summary.hitAt1}/${summary.answerableCases} answerable questions`);
  console.log(`Retrieval hit@3   ${summary.hitAt3}/${summary.answerableCases} answerable questions`);
  console.log(`Cited answers    ${summary.supportedAnswers}/${summary.answerableCases} answerable questions`);
  console.log(`Correct fallback ${summary.correctFallbacks}/${summary.fallbackCases} fallback questions`);
  console.log(`Answers passed   ${summary.passedAnswers}/${summary.totalCases} total questions`);
}

let directory;
let server;
try {
  if (args.some((arg) => arg !== "--json")) {
    throw new Error("Usage: npm run evaluate [-- --json]");
  }
  const questions = await loadQuestions();
  directory = await mkdtemp(join(tmpdir(), "document-qa-eval-"));
  await prepareApp(directory);
  server = startApp(directory);
  const origin = await appOrigin(server);
  const files = await indexSamples(origin);
  const cases = [];

  for (const test of questions) {
    const retrieval = await ask(origin, "/api/retrieve", { question: test.question, topK: settings.topK });
    const reply = await ask(origin, "/api/answer", { question: test.question });
    const result = scoreCase(test, retrieval.matches, reply);
    cases.push(result);
    const rank = result.evidence ? (result.firstRelevantRank ?? "missed top 3") : "unscored";
    const context = result.evidence ? (result.evidenceInPrompt ? "evidence in prompt" : "evidence absent from prompt") : null;
    log([`${result.answer.pass ? "PASS" : "FAIL"} ${result.id}`, `retrieval ${rank}`, context, result.answer.status]
      .filter(Boolean).join(" · "));
    if (result.answer.reason) log(`  ${result.answer.reason}`);
  }

  const report = { settings, files, summary: summarize(cases), cases };
  if (jsonOnly) console.log(JSON.stringify(report, null, 2));
  else printSummary(report);
  const { summary } = report;
  process.exitCode = summary.hitAt3 === summary.answerableCases && summary.passedAnswers === summary.totalCases ? 0 : 1;
} catch (error) {
  console.error(`Evaluation could not finish. ${error.message}`);
  if (server?.output) console.error(server.output.trim());
  process.exitCode = 2;
} finally {
  if (server) await stopApp(server);
  if (directory) await rm(directory, { recursive: true, force: true });
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
}
