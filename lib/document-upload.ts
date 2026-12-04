import { extname } from "node:path";
import { DocumentTextError } from "./extract-document";

const maxFileBytes = 5 * 1024 * 1024;
// Leave room for the filename and other multipart form metadata.
const maxBodyBytes = maxFileBytes + 64 * 1024;
const sizeError = "Choose a file no larger than 5 MiB.";

type DocumentUpload = {
  form: FormData;
  file: File;
  extension: ".txt" | ".pdf";
};

export class DocumentRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function readDocumentUpload(request: Request): Promise<DocumentUpload> {
  if (Number(request.headers.get("content-length")) > maxBodyBytes) {
    throw new DocumentRequestError(sizeError, 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new DocumentRequestError("Send the document as a file upload.", 400);
  }

  const documents = form.getAll("document");
  const file = documents[0];
  if (documents.length !== 1 || !(file instanceof File)) {
    throw new DocumentRequestError("Choose one document to extract.", 400);
  }
  if (file.size > maxFileBytes) {
    throw new DocumentRequestError(sizeError, 413);
  }
  if (file.size === 0) {
    throw new DocumentRequestError("The selected file is empty.", 422);
  }

  const extension = extname(file.name).toLowerCase();
  if (extension !== ".txt" && extension !== ".pdf") {
    throw new DocumentRequestError("Choose a TXT or PDF file.", 415);
  }

  return { form, file, extension };
}

export function documentErrorResponse(error: unknown) {
  if (error instanceof DocumentRequestError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof DocumentTextError) {
    return Response.json({ error: error.message }, { status: 422 });
  }
  return null;
}
