// Files of a question paper or answer key, as they were sent: photos, a PDF, or a Word file. The website shows
// photos in its page viewer, opens PDFs in the browser and offers Word files to download.

export type FileKind = "image" | "pdf" | "word";

/** How a stored file of a paper is shown, from its path (".../q1.jpg", ".../k2.pdf", ".../x.docx"). */
export function fileKind(path: string): FileKind {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return ext === "pdf" ? "pdf" : ext === "docx" ? "word" : "image";
}

/** The files with their signed links (an empty link when the file is no longer kept). */
export function filesWithLinks(paths: string[], urls: string[]): { url: string; kind: FileKind }[] {
  return paths.map((p, i) => ({ url: urls[i] || "", kind: fileKind(p) }));
}
