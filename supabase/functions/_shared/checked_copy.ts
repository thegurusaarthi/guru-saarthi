// The pen-checked copy: the student's own pages with a red-pen strip beside them (marks for every answer, a
// numbered note on the line where marks were lost, the total on the first page), then "where marks were lost"
// pages explaining each numbered note, then a summary. Notes are in the language the student wrote in.

import { PDFDocument, type PDFEmbeddedPage, type PDFImage, type PDFPage, rgb } from "npm:pdf-lib@1.17.1";
import { PenWriter, type Rgb } from "./pen_font.ts";
import { type Pen, type PenAt, pensFor } from "./redpen.ts";
import type { MarkingResult, MistakeKind, QuestionReading } from "./types.ts";

const RED: Rgb = [0.83, 0.11, 0.13];
const INK: Rgb = [0.13, 0.16, 0.22];
const GREY: Rgb = [0.42, 0.45, 0.5];
const IMG_W = 440; // the student's page
const STRIP = 155; // the red-pen strip beside it
const PAGE_W = IMG_W + STRIP;
const A4: [number, number] = [595, 842];

type PenLang = "en" | "mr" | "hi";

const WORDS: Record<PenLang, Record<string, string>> = {
  en: {
    total: "Total",
    where: "Where marks were lost",
    wrote: "What was written",
    expected: "What a full-mark answer needs",
    why: "Why marks were lost",
    next: "Next time",
    summary: "Summary",
    question: "Question",
    marks: "Marks",
    full: "Full marks",
    kinds: "Kinds of mistakes",
    tip: "Presentation tip",
    by: "Checked by Flairbary",
    none: "No marks were lost. Well done!",
    concept: "Concept",
    steps: "Steps",
    calculation: "Calculation",
    units: "Units",
    incomplete: "Incomplete",
    language: "Language",
    presentation: "Presentation",
  },
  mr: {
    total: "एकूण",
    where: "गुण कुठे कापले गेले",
    wrote: "काय लिहिले",
    expected: "पूर्ण गुणांसाठी काय हवे",
    why: "गुण का कापले",
    next: "पुढच्या वेळी",
    summary: "सारांश",
    question: "प्रश्न",
    marks: "गुण",
    full: "पूर्ण गुण",
    kinds: "चुकांचे प्रकार",
    tip: "मांडणीसाठी टीप",
    by: "Flairbary ने तपासले",
    none: "एकही गुण कापला नाही. छान!",
    concept: "संकल्पना",
    steps: "पायऱ्या",
    calculation: "आकडेमोड",
    units: "एकके",
    incomplete: "अपूर्ण",
    language: "भाषा",
    presentation: "मांडणी",
  },
  hi: {
    total: "कुल",
    where: "अंक कहाँ कटे",
    wrote: "क्या लिखा",
    expected: "पूरे अंकों के लिए क्या चाहिए",
    why: "अंक क्यों कटे",
    next: "अगली बार",
    summary: "सारांश",
    question: "प्रश्न",
    marks: "अंक",
    full: "पूरे अंक",
    kinds: "गलतियों के प्रकार",
    tip: "प्रस्तुति के लिए सुझाव",
    by: "Flairbary द्वारा जाँचा गया",
    none: "कोई अंक नहीं कटा। बहुत बढ़िया!",
    concept: "अवधारणा",
    steps: "चरण",
    calculation: "गणना",
    units: "इकाई",
    incomplete: "अधूरा",
    language: "भाषा",
    presentation: "प्रस्तुति",
  },
};

/** 2.5 → "2½" */
export function marksText(n: number): string {
  const whole = Math.floor(n);
  return n - whole >= 0.5 ? `${whole || ""}½` : String(whole);
}

export interface CheckedCopyInput {
  pages: { bytes: Uint8Array; mime: string }[];
  result: MarkingResult;
  reading: QuestionReading[] | null;
  child: string; // "Riya Patil, Roll 12"
  subject: string;
  date: string; // "13 Dec 2026"
  brand?: string | null; // school or class
}

interface Source {
  draw(page: PDFPage, x: number, y: number, w: number, h: number): void;
  ratio: number; // height / width
}

async function sources(doc: PDFDocument, pages: CheckedCopyInput["pages"]): Promise<Source[]> {
  const out: Source[] = [];
  for (const p of pages) {
    if (p.mime.includes("pdf")) {
      const src = await PDFDocument.load(p.bytes, { ignoreEncryption: true });
      const embedded: PDFEmbeddedPage[] = await doc.embedPages(src.getPages());
      for (const e of embedded) {
        out.push({
          ratio: e.height / e.width,
          draw: (pg, x, y, w, h) => pg.drawPage(e, { x, y, width: w, height: h }),
        });
      }
      continue;
    }
    const img: PDFImage = p.mime.includes("png") ? await doc.embedPng(p.bytes) : await doc.embedJpg(p.bytes);
    out.push({
      ratio: img.height / img.width,
      draw: (pg, x, y, w, h) => pg.drawImage(img, { x, y, width: w, height: h }),
    });
  }
  return out;
}

function circledNumber(page: PDFPage, pen: PenWriter, n: number, cx: number, cy: number, r = 6.5) {
  page.drawCircle({ x: cx, y: cy, size: r, color: rgb(1, 1, 1), borderColor: rgb(...RED), borderWidth: 1.1 });
  const t = String(n);
  const size = n > 9 ? 7.5 : 9;
  pen.draw(page, t, cx - pen.width(t, size, true) / 2, cy - size * 0.33, size, RED, true);
}

function tick(page: PDFPage, x: number, y: number) {
  const c = rgb(...RED);
  page.drawLine({ start: { x, y }, end: { x: x + 5, y: y - 6 }, thickness: 2.2, color: c, lineCap: 1 });
  page.drawLine({ start: { x: x + 5, y: y - 6 }, end: { x: x + 15, y: y + 9 }, thickness: 2.2, color: c, lineCap: 1 });
}

function wavy(page: PDFPage, x0: number, x1: number, y: number) {
  const len = Math.max(12, x1 - x0);
  let d = "M 0 0";
  for (let x = 0; x + 6 <= len; x += 6) d += " q 1.5 -2.2 3 0 q 1.5 2.2 3 0";
  page.drawSvgPath(d, { x: x0, y, borderColor: rgb(...RED), borderWidth: 1.1 });
}

interface StripItem {
  y: number; // wanted top, from the top of the page
  h: number;
  draw: (page: PDFPage, top: number, pageH: number) => void;
}

/** Places strip items top to bottom without overlaps. Returns the bottom of the last one. */
function place(items: StripItem[], start: number): { tops: number[]; bottom: number } {
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => a.it.y - b.it.y);
  const tops = new Array(items.length).fill(0);
  let cursor = start;
  for (const { it, i } of order) {
    const top = Math.max(it.y, cursor);
    tops[i] = top;
    cursor = top + it.h + 6;
  }
  return { tops, bottom: cursor };
}

export async function checkedCopyPdf(input: CheckedCopyInput): Promise<Uint8Array> {
  const lang: PenLang = input.result.pen_lang ?? "en";
  const W = WORDS[lang];
  const doc = await PDFDocument.create();
  doc.setTitle(`${input.child} – ${input.subject} – ${input.date}`);
  doc.setProducer("Flairbary");
  const pen = new PenWriter(doc);
  const srcs = await sources(doc, input.pages);
  const pens = pensFor(input.reading, input.result);
  const footer = [W.by, input.brand].filter(Boolean).join(" · ");

  srcs.forEach((src, k) => {
    const pageNo = k + 1;
    const imgH = IMG_W * src.ratio;
    const sx = (v: number) => (v / 1000) * IMG_W;
    const sy = (v: number) => (v / 1000) * imgH; // from the top
    const answers = pens.filter((p) => p.page === pageNo);
    const notes: PenAt[] = pens.flatMap((p) => (p.notes ?? []).filter((n) => n.page === pageNo));
    const noteSize = 10.5, lineH = 12.5, textW = STRIP - 34;
    const items: StripItem[] = [];
    // The marks for each answer, level with where it starts.
    for (const a of answers) {
      const label = `${marksText(a.awarded)}/${marksText(a.max)}`;
      items.push({
        y: Math.max(0, sy(a.box[0]) - 4),
        h: 22,
        draw: (page, top, pageH) => {
          const w = pen.width(label, 14, true);
          const cx = IMG_W + 14 + w / 2 + 6, cy = pageH - top - 11;
          page.drawEllipse({
            x: cx,
            y: cy,
            xScale: w / 2 + 9,
            yScale: 10.5,
            borderColor: rgb(...RED),
            borderWidth: 1.3,
          });
          pen.draw(page, label, cx - w / 2, cy - 5, 14, RED, true);
          pen.draw(page, a.q.startsWith("Q") ? a.q : `Q${a.q}`, cx + w / 2 + 14, cy - 4, 10, GREY);
        },
      });
    }
    // A numbered note for each place marks were lost.
    const wrapped = notes.map((n) => pen.wrap(n.text, noteSize, textW));
    notes.forEach((n, i) => {
      items.push({
        y: Math.max(0, sy(n.box[0]) - 2),
        h: Math.max(14, wrapped[i].length * lineH + 2),
        draw: (page, top, pageH) => {
          circledNumber(page, pen, n.n, IMG_W + 16, pageH - top - 7);
          wrapped[i].forEach((l, j) => pen.draw(page, l, IMG_W + 27, pageH - top - 10.5 - j * lineH, noteSize, RED));
          // A thin line from the mark on the page to its note when the note had to move down.
          const spotY = pageH - sy(n.box[2]);
          if (Math.abs(pageH - top - 7 - spotY) > 8) {
            page.drawLine({
              start: { x: Math.min(IMG_W - 4, sx(n.box[3]) + 9), y: spotY + 2 },
              end: { x: IMG_W + 9, y: pageH - top - 7 },
              thickness: 0.5,
              color: rgb(...RED),
              opacity: 0.55,
              dashArray: [2, 2],
            });
          }
        },
      });
    });
    const totalH = pageNo === 1 ? 70 : 0;
    const { tops, bottom } = place(items, totalH + 4);
    const pageH = Math.max(imgH, bottom + 8);
    const page = doc.addPage([PAGE_W, pageH]);
    page.drawRectangle({ x: IMG_W, y: 0, width: STRIP, height: pageH, color: rgb(0.995, 0.98, 0.95) });
    src.draw(page, 0, pageH - imgH, IMG_W, imgH);
    page.drawLine({
      start: { x: IMG_W + 3, y: 0 },
      end: { x: IMG_W + 3, y: pageH },
      thickness: 0.8,
      color: rgb(...RED),
      opacity: 0.5,
    });
    if (pageNo === 1) {
      const t = `${marksText(input.result.total)}/${marksText(input.result.max_total)}`;
      const size = 24, w = pen.width(t, size, true);
      const cx = IMG_W + STRIP / 2 + 2, cy = pageH - 42;
      pen.draw(page, W.total, cx - pen.width(W.total, 11) / 2, pageH - 15, 11, RED);
      page.drawEllipse({ x: cx, y: cy, xScale: w / 2 + 14, yScale: 19, borderColor: rgb(...RED), borderWidth: 1.8 });
      page.drawEllipse({ x: cx, y: cy, xScale: w / 2 + 17, yScale: 22, borderColor: rgb(...RED), borderWidth: 0.7 });
      pen.draw(page, t, cx - w / 2, cy - 8.5, size, RED, true);
    }
    // On the student's page: ticks, and wavy lines with numbers under the lines that lost marks.
    for (const a of answers) {
      if (a.ok) tick(page, Math.min(IMG_W - 22, sx(a.box[3]) + 4), pageH - sy(a.box[0]) - 12);
    }
    for (const n of notes) {
      const x0 = Math.max(2, sx(n.box[1])), x1 = Math.min(IMG_W - 18, sx(n.box[3]));
      const y = pageH - sy(n.box[2]) - 1;
      wavy(page, x0, Math.max(x0 + 12, x1), y);
      circledNumber(page, pen, n.n, Math.min(IMG_W - 9, x1 + 9), y + 2);
    }
    items.forEach((it, i) => it.draw(page, tops[i], pageH));
  });

  explainPages(doc, pen, pens, input, W, footer);
  summaryPage(doc, pen, pens, input, W, footer);
  return await doc.save();
}

/** Writes pages of flowing text; adds A4 pages as needed. */
class Flow {
  page!: PDFPage;
  y = 0;
  readonly left = 44;
  readonly width = A4[0] - 88;
  constructor(private doc: PDFDocument, private pen: PenWriter, private footer: string) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - 52;
    this.pen.draw(this.page, this.footer, this.left, 28, 9, GREY);
  }
  need(h: number) {
    if (this.y - h < 50) this.newPage();
  }
  text(t: string, size: number, color: Rgb, opts: { bold?: boolean; indent?: number; gap?: number } = {}) {
    const ind = opts.indent ?? 0;
    const lh = size * 1.42;
    for (const line of this.pen.wrap(t, size, this.width - ind, opts.bold)) {
      this.need(lh);
      this.pen.draw(this.page, line, this.left + ind, this.y - size, size, color, opts.bold);
      this.y -= lh;
    }
    this.y -= opts.gap ?? 0;
  }
}

function explainPages(
  doc: PDFDocument,
  pen: PenWriter,
  pens: Pen[],
  input: CheckedCopyInput,
  W: Record<string, string>,
  footer: string,
) {
  const lost = input.result.marks.filter((m) => m.counted !== false && m.awarded < m.max);
  if (!lost.length) return;
  const byQ = new Map(pens.map((p) => [p.q, p]));
  const f = new Flow(doc, pen, footer);
  f.text(W.where, 21, RED, { bold: true, gap: 2 });
  f.text(`${input.child} · ${input.subject} · ${input.date}`, 11, GREY, { gap: 14 });
  for (const m of lost) {
    const p = byQ.get(m.q);
    f.need(70);
    const kind = m.kind ? ` · ${W[m.kind as MistakeKind] ?? ""}` : "";
    f.text(`${m.q.startsWith("Q") ? m.q : `Q${m.q}`}   ${marksText(m.awarded)}/${marksText(m.max)}${kind}`, 15, INK, {
      bold: true,
      gap: 3,
    });
    for (const n of p?.notes ?? []) {
      f.need(18);
      circledNumber(f.page, pen, n.n, f.left + 8, f.y - 8);
      f.text(n.text, 12, RED, { indent: 22, gap: 2 });
    }
    const e = m.explain;
    const rows: [string, string][] = e
      ? [[W.wrote, e.wrote], [W.expected, e.expected], [W.why, e.why], [W.next, e.next]]
      : [[W.why, m.lost]];
    for (const [label, value] of rows) {
      if (!value) continue;
      f.need(34);
      f.text(label, 11, RED, { bold: true, indent: 6 });
      f.text(value, 12, INK, { indent: 6, gap: 5 });
    }
    f.y -= 10;
    f.need(4);
    f.page.drawLine({
      start: { x: f.left, y: f.y + 6 },
      end: { x: f.left + f.width, y: f.y + 6 },
      thickness: 0.5,
      color: rgb(0.85, 0.85, 0.85),
    });
    f.y -= 6;
  }
}

function summaryPage(
  doc: PDFDocument,
  pen: PenWriter,
  pens: Pen[],
  input: CheckedCopyInput,
  W: Record<string, string>,
  footer: string,
) {
  void pens;
  const r = input.result;
  const f = new Flow(doc, pen, footer);
  f.text(W.summary, 21, RED, { bold: true, gap: 2 });
  f.text(`${input.child} · ${input.subject} · ${input.date}`, 11, GREY, { gap: 12 });
  f.text(`${W.total}: ${marksText(r.total)}/${marksText(r.max_total)}`, 22, RED, { bold: true, gap: 10 });
  // Marks by question, in two columns when the paper is long.
  const rows = r.marks.filter((m) => m.counted !== false);
  const half = rows.length > 14 ? Math.ceil(rows.length / 2) : rows.length;
  const colW = f.width / 2;
  const top = f.y;
  let lowest = f.y;
  [rows.slice(0, half), rows.slice(half)].forEach((col, c) => {
    let y = top;
    for (const m of col) {
      if (y < 70) break;
      const x = f.left + c * colW;
      const q = m.q.startsWith("Q") ? m.q : `Q${m.q}`;
      const full = m.awarded >= m.max;
      pen.draw(f.page, q, x, y - 12, 12, INK);
      pen.draw(f.page, `${marksText(m.awarded)}/${marksText(m.max)}`, x + 70, y - 12, 12, full ? INK : RED, true);
      const note = full ? W.full : m.kind ? W[m.kind] ?? "" : "";
      if (note) pen.draw(f.page, note, x + 130, y - 12, 11, full ? GREY : RED);
      y -= 18;
    }
    lowest = Math.min(lowest, y);
  });
  f.y = lowest - 10;
  const kinds = new Map<string, number>();
  for (const m of rows) if (m.awarded < m.max && m.kind) kinds.set(m.kind, (kinds.get(m.kind) ?? 0) + 1);
  if (kinds.size) {
    f.text(W.kinds, 13, INK, { bold: true, gap: 2 });
    f.text([...kinds].map(([k, n]) => `${W[k] ?? k}: ${n}`).join("   ·   "), 12, RED, { gap: 10 });
  } else if (r.total >= r.max_total) f.text(W.none, 14, RED, { bold: true, gap: 10 });
  const tip = r.pen_tip || (r.pen_lang && r.pen_lang !== "en" ? "" : r.presentation_tip);
  if (tip) {
    f.text(W.tip, 13, INK, { bold: true, gap: 2 });
    f.text(tip, 12, INK, { gap: 8 });
  }
}
