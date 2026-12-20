// Handwritten-looking text for pen-checked copies, in English, Marathi and Hindi.
// fontkit shapes the text (Devanagari joins letters and moves vowel signs, which a plain PDF font cannot), and
// each letter shape is stored once per PDF and reused, so a page of notes stays small and quick to make.

import * as fontkit from "npm:fontkit@2.0.4";
import {
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  drawObject,
  fill,
  lineTo,
  moveTo,
  type PDFDocument,
  type PDFName,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
  popGraphicsState,
  pushGraphicsState,
  setFillingRgbColor,
} from "npm:pdf-lib@1.17.1";
import { KALAM_BOLD, KALAM_REGULAR } from "./fonts/kalam.ts";

type FkFont = fontkit.Font;
export type Rgb = [number, number, number];

let fonts: { regular: FkFont; bold: FkFont } | null = null;

function decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function loadFonts() {
  if (!fonts) {
    // deno-lint-ignore no-explicit-any
    const make = (b64: string) => fontkit.create(decode(b64) as any) as FkFont;
    fonts = { regular: make(KALAM_REGULAR), bold: make(KALAM_BOLD) };
  }
  return fonts;
}

/** Letters the font has no shape for (emoji, symbols) are replaced or dropped, never drawn as boxes. */
function tidy(font: FkFont, text: string): string {
  const swap: Record<string, string> = {
    "‘": "'",
    "’": "'",
    "“": '"',
    "”": '"',
    "–": "-",
    "—": "-",
    "×": "x",
    "→": "->",
    "≈": "~",
    "…": "...",
    "\u00a0": " ",
  };
  let out = "";
  for (const ch of text.replace(/\s+/g, " ")) {
    const c = swap[ch] ?? ch;
    for (const x of c) {
      const cp = x.codePointAt(0)!;
      // Joiners and vowel signs belong to the letter before them; fontkit handles them.
      if (cp === 0x200c || cp === 0x200d || font.hasGlyphForCodePoint(cp)) out += x;
    }
  }
  return out;
}

interface Shaped {
  glyphs: { id: number; x: number; y: number }[]; // font units
  width: number; // font units
}

export class PenWriter {
  private shapes = new Map<string, PDFRef | null>(); // "r12" / "b12" -> letter shape
  private names = new Map<PDFPage, Map<string, PDFName>>();
  private cache = new Map<string, Shaped>();
  private f = loadFonts();

  constructor(private doc: PDFDocument) {}

  private font(bold?: boolean) {
    return bold ? this.f.bold : this.f.regular;
  }

  private shape(text: string, bold?: boolean): Shaped {
    const key = `${bold ? "b" : "r"}${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const font = this.font(bold);
    const run = font.layout(tidy(font, text));
    let x = 0;
    const glyphs = run.glyphs.map((g: { id: number }, i: number) => {
      const p = run.positions[i];
      const out = { id: g.id, x: x + p.xOffset, y: p.yOffset };
      x += p.xAdvance;
      return out;
    });
    const s = { glyphs, width: x };
    if (this.cache.size < 4000) this.cache.set(key, s);
    return s;
  }

  /** The PDF drawing of one letter shape, in font units, made once per PDF. */
  private shapeRef(id: number, bold?: boolean): PDFRef | null {
    const key = `${bold ? "b" : "r"}${id}`;
    if (this.shapes.has(key)) return this.shapes.get(key)!;
    const glyph = this.font(bold).getGlyph(id);
    const ops: PDFOperator[] = [];
    let cx = 0, cy = 0;
    for (const c of glyph.path.commands) {
      const a = c.args;
      if (c.command === "moveTo") {
        ops.push(moveTo(a[0], a[1]));
        [cx, cy] = [a[0], a[1]];
      } else if (c.command === "lineTo") {
        ops.push(lineTo(a[0], a[1]));
        [cx, cy] = [a[0], a[1]];
      } else if (c.command === "quadraticCurveTo") {
        // A quadratic curve as the cubic one PDF draws.
        const [qx, qy, x, y] = a;
        ops.push(
          appendBezierCurve(
            cx + (2 / 3) * (qx - cx),
            cy + (2 / 3) * (qy - cy),
            x + (2 / 3) * (qx - x),
            y + (2 / 3) * (qy - y),
            x,
            y,
          ),
        );
        [cx, cy] = [x, y];
      } else if (c.command === "bezierCurveTo") {
        ops.push(appendBezierCurve(a[0], a[1], a[2], a[3], a[4], a[5]));
        [cx, cy] = [a[4], a[5]];
      } else if (c.command === "closePath") ops.push(closePath());
    }
    if (!ops.length) {
      this.shapes.set(key, null);
      return null;
    }
    ops.push(fill());
    const bb = glyph.bbox;
    const stream = this.doc.context.formXObject(ops, {
      BBox: this.doc.context.obj([bb.minX - 2, bb.minY - 2, bb.maxX + 2, bb.maxY + 2]),
    });
    const ref = this.doc.context.register(stream);
    this.shapes.set(key, ref);
    return ref;
  }

  private nameOn(page: PDFPage, key: string, ref: PDFRef): PDFName {
    let m = this.names.get(page);
    if (!m) this.names.set(page, m = new Map());
    let n = m.get(key);
    if (!n) m.set(key, n = page.node.newXObject("G", ref));
    return n;
  }

  width(text: string, size: number, bold?: boolean): number {
    return (this.shape(text, bold).width * size) / this.font(bold).unitsPerEm;
  }

  /** Draws text with its baseline at (x, y). Returns the width drawn. */
  draw(page: PDFPage, text: string, x: number, y: number, size: number, color: Rgb, bold?: boolean): number {
    const font = this.font(bold);
    const s = size / font.unitsPerEm;
    const shaped = this.shape(text, bold);
    const ops: PDFOperator[] = [pushGraphicsState(), setFillingRgbColor(...color)];
    for (const g of shaped.glyphs) {
      const ref = this.shapeRef(g.id, bold);
      if (!ref) continue;
      const name = this.nameOn(page, `${bold ? "b" : "r"}${g.id}`, ref);
      ops.push(
        pushGraphicsState(),
        concatTransformationMatrix(s, 0, 0, s, x + g.x * s, y + g.y * s),
        drawObject(name),
        popGraphicsState(),
      );
    }
    ops.push(popGraphicsState());
    page.pushOperators(...ops);
    return shaped.width * s;
  }

  /** Splits text into lines no wider than `width`; long words are broken. */
  wrap(text: string, size: number, width: number, bold?: boolean): string[] {
    const lines: string[] = [];
    for (const para of text.split(/\n/)) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (this.width(next, size, bold) <= width || !line) {
          if (!line && this.width(word, size, bold) > width) {
            // A word longer than the line: break it by letters.
            let part = "";
            // By whole letters: a Devanagari letter with its vowel sign never splits.
            for (const { segment: ch } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(word)) {
              if (this.width(part + ch, size, bold) > width && part) {
                lines.push(part);
                part = "";
              }
              part += ch;
            }
            line = part;
          } else line = next;
        } else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }
}
