import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import type { TextContent } from "pdfjs-dist/types/src/display/api";

type TextSection = {
  pageNumber: number | null;
  text: string;
};

export type ExtractedDocument = {
  fileName: string;
  sections: TextSection[];
};

export class DocumentTextError extends Error {}

function decodeText(bytes: Uint8Array) {
  const encodingError = "Save the TXT file as UTF-8 plain text and try again.";
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new DocumentTextError(encodingError);
  }

  if (text.includes("\0")) {
    throw new DocumentTextError(encodingError);
  }
  if (!text.trim()) {
    throw new DocumentTextError("The TXT file contains no text.");
  }

  return text.replace(/\r\n?/g, "\n");
}

function readPageText({ items }: TextContent) {
  // PDF.js returns pieces of text and marks where it detected a line break.
  return items
    .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

async function extractPdf(bytes: Uint8Array): Promise<TextSection[]> {
  const { getDocument, PasswordException } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const requireFromApp = createRequire(join(process.cwd(), "package.json"));
  const pdfJsDir = dirname(requireFromApp.resolve("pdfjs-dist/package.json"));
  const loadingTask = getDocument({
    data: bytes,
    // Read font data from the installed package. The upload is already in memory.
    cMapUrl: join(pdfJsDir, "cmaps") + sep,
    standardFontDataUrl: join(pdfJsDir, "standard_fonts") + sep,
    useWorkerFetch: false,
  });

  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > 30) {
      throw new DocumentTextError("Choose a PDF with 30 pages or fewer.");
    }

    const sections: TextSection[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const text = readPageText(await page.getTextContent());
      // Keep the physical page number so a later answer can cite it.
      sections.push({ pageNumber, text });
      page.cleanup();
    }

    if (sections.every(({ text }) => !text)) {
      throw new DocumentTextError("No selectable text found. Scanned pages need OCR to turn their images into text.");
    }
    return sections;
  } catch (error) {
    if (error instanceof DocumentTextError) throw error;
    if (error instanceof PasswordException) {
      throw new DocumentTextError("This PDF requires a password. Try an unlocked copy.");
    }
    throw new DocumentTextError("Could not read this PDF. Try a valid PDF with selectable text.");
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractSections(bytes: Uint8Array, extension: ".txt" | ".pdf"): Promise<TextSection[]> {
  if (extension === ".txt") {
    return [{ pageNumber: null, text: decodeText(bytes) }];
  }
  return extractPdf(bytes);
}
