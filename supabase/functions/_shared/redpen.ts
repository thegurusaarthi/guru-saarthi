// Red-pen marks on a checked copy: a tick where an answer got full marks, and a circle with the marks and what was
// missing where it lost marks. Positions come from the first reading (families on a plan only). The website draws
// them over the photos; the archived PDF has them drawn in.

import { type PDFFont, type PDFPage, rgb } from "npm:pdf-lib@1.17.1";
import type { MarkingResult, MistakeKind, QuestionReading } from "./types.ts";

export interface Pen {
  page: number; // from 1
  box: [number, number, number, number]; // top, left, bottom, right in 0-1000
  q: string;
  ok: boolean; // full marks
  awarded: number;
  max: number;
  note: string; // what was missing (empty when full marks)
  kind: MistakeKind | null;
}

const norm = (q: string) => q.toLowerCase().replace(/^q\.?\s*/, "").replace(/\s+/g, "");

/** The red-pen marks for a copy, in page order. Empty when the copy has no positions. */
export function pensFor(
  reading: QuestionReading[] | null | undefined,
  result: MarkingResult | null | undefined,
): Pen[] {
  if (!reading?.length || !result) return [];
  const where = new Map(reading.filter((r) => r.where).map((r) => [norm(r.q), r.where!]));
  const out: Pen[] = [];
  for (const m of result.marks) {
    if (m.counted === false) continue;
    const w = where.get(norm(m.q));
    if (!w) continue;
    out.push({
      page: w.page,
      box: w.box,
      q: m.q,
      ok: m.awarded >= m.max,
      awarded: m.awarded,
      max: m.max,
      note: m.awarded >= m.max ? "" : (m.lost || "").slice(0, 140),
      kind: m.kind ?? null,
    });
  }
  return out.sort((a, b) => a.page - b.page || a.box[0] - b.box[0]);
}

const RED = rgb(0.87, 0.23, 0.23);

/** The standard PDF fonts only have Western letters: keep the note readable without them. */
const pdfText = (s: string) =>
  s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/×/g, "x").replace(/[^\x20-\x7E]/g, "");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/** Draws the pens of one photo page onto a PDF page of width w and height h. */
export function drawPens(page: PDFPage, pens: Pen[], w: number, h: number, font: PDFFont, bold: PDFFont) {
  for (const p of pens) {
    const [top, left, bottom, right] = p.box;
    const x0 = (left / 1000) * w, x1 = (right / 1000) * w;
    const y0 = h - (bottom / 1000) * h, y1 = h - (top / 1000) * h; // PDF y runs upwards
    if (p.ok) {
      // A tick at the right of the answer.
      const tx = Math.min(w - 26, x1 + 6), ty = y1 - 14;
      page.drawLine({ start: { x: tx, y: ty }, end: { x: tx + 6, y: ty - 7 }, thickness: 2.4, color: RED });
      page.drawLine({ start: { x: tx + 6, y: ty - 7 }, end: { x: tx + 18, y: ty + 9 }, thickness: 2.4, color: RED });
      continue;
    }
    page.drawEllipse({
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      xScale: Math.max(12, (x1 - x0) / 2 + 6),
      yScale: Math.max(10, (y1 - y0) / 2 + 6),
      borderColor: RED,
      borderWidth: 1.6,
      opacity: 0,
      borderOpacity: 0.9,
    });
    const score = `${p.awarded}/${p.max}`;
    const sx = Math.min(w - bold.widthOfTextAtSize(score, 14) - 4, x1 + 4);
    page.drawText(score, { x: sx, y: y1 - 14, size: 14, font: bold, color: RED });
    const note = pdfText(p.note);
    if (note) {
      const size = 8.5, width = Math.min(220, w - 20);
      const lines = wrap(note, font, size, width);
      let ny = Math.max(12 + lines.length * 10, y0 - 4);
      const nx = Math.max(6, Math.min(x0, w - width - 6));
      for (const l of lines) {
        ny -= 10;
        page.drawText(l, { x: nx, y: ny, size, font, color: RED });
      }
    }
  }
}
