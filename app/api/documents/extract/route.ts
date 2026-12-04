import { documentErrorResponse, readDocumentUpload } from "../../../../lib/document-upload";
import { extractSections, type ExtractedDocument } from "../../../../lib/extract-document";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const { file, extension } = await readDocumentUpload(request);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sections = await extractSections(bytes, extension);
    const preview: ExtractedDocument = { fileName: file.name, sections };
    return Response.json(preview);
  } catch (error) {
    return documentErrorResponse(error) ?? Response.json(
      { error: "The server could not extract the text. Try again or check the server setup." },
      { status: 500 },
    );
  }
}
