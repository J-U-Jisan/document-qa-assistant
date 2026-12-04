# Document Q&A Assistant

A local retrieval-augmented generation (RAG) web app for a small collection of TXT files and text-based PDFs. Add a document, ask a question, and get a quoted answer with the source filename, word range, and PDF page number when available. The interface lets you inspect each step, from extracted text and chunks to search results and model prompts.

The app runs locally with Next.js, TypeScript, SQLite, and Ollama. It uses locally installed models and requires no API key or paid service. [Ollama local API](https://docs.ollama.com/api/authentication)

## Quick start

### Prerequisites

- **Node.js 24** and npm. This is the version used to test the project on Apple Silicon macOS. [Node.js downloads](https://nodejs.org/en/download)
- **Ollama** running on the same machine. The app connects to its default address, `127.0.0.1:11434`. [Ollama downloads](https://ollama.com/download)
- **Internet access for setup** to install dependencies and download the models. Allow about 3 GB for the two model downloads, plus space for dependencies and the local index. [Qwen3 model](https://ollama.com/library/qwen3:4b-instruct-2507-q4_K_M) · [Nomic Embed Text model](https://ollama.com/library/nomic-embed-text:v1.5)

### Run locally

Keep the Ollama desktop app open, or start Ollama in a separate terminal with cloud features disabled. [Ollama local setup](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

```sh
OLLAMA_NO_CLOUD=1 ollama serve
```

From the directory containing `package.json`, run the following commands.

```sh
npm ci
ollama pull nomic-embed-text:v1.5
ollama pull qwen3:4b-instruct-2507-q4_K_M
MODEL_PROVIDER=ollama npm run dev
```

Open the local address printed by Next.js, usually [http://127.0.0.1:3000](http://127.0.0.1:3000).

### Try it with a sample

1. Choose the bundled fictional TXT file and click **Extract text**. [juniper-print-studio.txt](samples/juniper-print-studio.txt)
2. Keep the default chunk size of **20 words** and overlap of **5 words**. Click **Store embeddings** and wait for **Saved file** and **Chunks stored**.
3. Under **Ask your documents**, enter the question below and click **Ask Ollama**.
4. Look for **45 minutes**, then open the citation to verify the supporting passage and file.

> How long does the safety orientation at Juniper Print Studio last?

To try PDF citations, index the bundled borrowing guide and ask **How many days after checkout are books due?** The expected answer is **21 days**, cited from page 1. [borrowing-guide.pdf](samples/borrowing-guide.pdf)

The **Model check** panel is also available with a fixed reply. Run `npm run dev` after installing dependencies to try it in mock mode. Embeddings and search require a running Ollama instance, and document answers require `MODEL_PROVIDER=ollama`.

## How it works

```text
Indexing
TXT or PDF → extract text → split into word chunks with overlap
           → Nomic embeddings → save vectors, text, and source positions in SQLite

Answering
Question → Nomic query embedding → cosine search → up to three excerpts
         → Qwen3 selects verbatim quotes → server verifies quotes
         → evidence review → scope review → cited answer or fallback
```

- **Extraction and chunking** are application code. PDF.js extracts text by page, and the app splits that text into overlapping chunks. Overlap repeats words from the end of one chunk at the start of the next.
- **Embeddings** are vectors produced by `nomic-embed-text:v1.5`. The app stores 768 values per chunk and uses `sqlite-vec` to rank chunks by cosine distance from the question vector.
- **Answer selection and review** use `qwen3:4b-instruct-2507-q4_K_M`. After the server verifies each proposed quote against its source, a separate model call checks support and conflicts. A final scope check compares the action and conditions in the question with the quoted rule. The question and excerpts are treated as untrusted input.
- **Inspection** exposes the ranked chunks in **Search stored chunks**. Expand **Inspect prompt and budget** or either review panel to see the messages and token counts for each call.

## Supported files and limits

| Setting | Limit |
| --- | --- |
| File types | UTF-8 TXT and PDF with selectable text |
| Upload size | 5 MiB per file |
| PDF length | 30 pages |
| Chunk size | 1 to 80 words, with up to 128 chunks per document |
| Answer context | Up to 3 excerpts within a 4,096-token context window, with 384 tokens reserved for the reply |

Questions search across all indexed files. For a scanned PDF, run OCR first and upload a version with selectable text. Use the chunk preview to check that a fact and its heading or surrounding context stay together. Storing embeddings again for identical file contents replaces the earlier chunks using the current settings.

The index persists at `data/documents.sqlite`. It contains extracted passages, vectors, filenames, and source positions, so treat it like the documents it contains. Git ignores `data/`, `.env*`, build output, and dependencies. Use the bundled fictional files for shareable examples. [Sample files](samples/)

## Evaluation

With Ollama running and both models installed, run the practice suites from the project root.

```sh
npm run evaluate
npm run evaluate:parking
```

- **Library evaluation** builds a temporary index from the bundled library TXT and PDF. It reports how often the expected passage ranks first or appears in the top three, and checks cited answers and fallbacks for missing or ambiguous questions. [Test questions](eval/questions.json)
- **Parking evaluation** feeds fixed excerpts to the answer pipeline and prints the selection and review results. It checks whether the app can match a paraphrase, cite a later extension rule, and abstain when the applicable duration is missing. [Parking test](eval/parking-permit.mjs)

Both commands exit with code `0` when the required checks pass, `1` for a quality miss, or `2` for a setup or runtime error. The parking suite also prints diagnostic comparisons. For a structured report of the library results, run the command below.

```sh
npm run --silent evaluate -- --json
```

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Ollama is unavailable or a model is missing | Check that Ollama is running on port 11434 and use `ollama list` to verify both model tags. |
| The model check says **Mock** | Restart Next.js with `MODEL_PROVIDER=ollama npm run dev`. |
| A PDF preview has no selectable text | Export a text-based PDF or apply OCR before uploading. |
| A supported fact returns **Insufficient evidence** | Find the passage in **Search stored chunks**. Check whether the relevant fact and its context fit together in the retrieved excerpts. If needed, adjust chunk settings, store embeddings again, and ask about one specific fact. |
| The app runs out of context | Try a shorter question or smaller chunks, then check how many excerpts reached the prompt. |

## Project structure

| Path | Contents |
| --- | --- |
| [app/](app/) | Next.js pages, browser panels, and API routes |
| [lib/](lib/) | Document extraction, chunking, embeddings, SQLite search, prompts, and quote verification |
| [eval/](eval/) | Practice questions, evaluation runners, and scoring |
| [samples/](samples/) | Fictional TXT and PDF files for testing |
