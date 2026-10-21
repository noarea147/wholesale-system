import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** The text of a PDF, one line per text run, read with pdf.js. Enough to assert what a document says. */
export async function pdfText(pdf: Buffer): Promise<string> {
  const document = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, isEvalSupported: false }).promise;
  const parts: string[] = [];
  for (let n = 1; n <= document.numPages; n++) {
    const content = await (await document.getPage(n)).getTextContent();
    for (const item of content.items) if ("str" in item && item.str) parts.push(item.str);
  }
  await document.destroy();
  return parts.join("\n");
}
