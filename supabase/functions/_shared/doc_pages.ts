// Question papers and answer keys can come as Word files. The checker reads photos, PDFs and plain text, so a .docx
// is opened here: its text (paragraphs, table cells, line breaks) as one text part, and the pictures inside it
// (diagrams, maps) as images. Old .doc files can't be opened; people are asked for a PDF or photos instead.

import { unzipSync } from "npm:fflate@0.8.2";
import type { ImagePart } from "./ai.ts";

export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const OLD_DOC = "application/msword";

export function isDocx(mime: string | undefined): boolean {
  return Boolean(mime && (mime === DOCX || mime.includes("wordprocessingml")));
}

/** What we can read from WhatsApp: photos, PDFs and .docx (not old .doc, spreadsheets or slides). */
export function readableUpload(mime: string | undefined): boolean {
  if (!mime) return true; // photos
  return mime.startsWith("image/") || mime.includes("pdf") || isDocx(mime);
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(
    /&#(\d+);/g,
    (_, n) => String.fromCodePoint(Number(n)),
  ).replace(/&amp;/g, "&");

/** The text of a .docx: one line per paragraph, cells split by " | ". Exported for tests. */
export function docxText(documentXml: string): string {
  const body = documentXml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>\s*<\/w:tc>/g, " | ")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decode(body).split("\n").map((l) => l.replace(/\s+\|\s*$/, "").trimEnd()).join("\n").replace(
    /\n{3,}/g,
    "\n\n",
  ).trim();
}

/** A .docx as parts the checker reads: its text, then its pictures. */
export function docxParts(bytes: Uint8Array): ImagePart[] {
  const files = unzipSync(bytes);
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("not a Word file");
  const parts: ImagePart[] = [{
    bytes: new TextEncoder().encode(docxText(new TextDecoder().decode(xml))),
    mime: "text/plain",
  }];
  const pics = Object.keys(files).filter((k) => /^word\/media\/.+\.(png|jpe?g)$/i.test(k)).sort();
  for (const k of pics.slice(0, 20)) {
    parts.push({ bytes: files[k], mime: /\.png$/i.test(k) ? "image/png" : "image/jpeg" });
  }
  return parts;
}

/** Pages as the checker reads them: Word files opened into text and pictures, everything else as it is. */
export function expandDocs(pages: ImagePart[]): ImagePart[] {
  return pages.flatMap((p) => {
    if (!isDocx(p.mime)) return [p];
    try {
      return docxParts(p.bytes);
    } catch (e) {
      console.error("Word file not read", e);
      return [];
    }
  });
}
