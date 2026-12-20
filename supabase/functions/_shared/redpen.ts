// Red-pen marks on a checked copy: a tick where an answer got full marks, and the marks and a numbered note on the
// line where marks were lost. Positions come from the first reading (families on a plan only). The website draws
// them over the photos; the pen-checked PDF (checked_copy.ts) draws them beside the photos.

import type { LostExplained, MarkingResult, MistakeKind, QuestionReading } from "./types.ts";

/** A numbered note on one line of an answer. */
export interface PenAt {
  n: number; // number shown on the copy and on the "where marks were lost" page
  page: number;
  box: [number, number, number, number]; // the line: top, left, bottom, right in 0-1000
  text: string;
}

export interface Pen {
  page: number; // from 1
  box: [number, number, number, number]; // top, left, bottom, right in 0-1000
  q: string;
  ok: boolean; // full marks
  awarded: number;
  max: number;
  note: string; // what was missing (empty when full marks)
  kind: MistakeKind | null;
  /** Notes on the exact lines (pen-checked copy), numbered in page order across the copy. */
  notes?: PenAt[];
  explain?: LostExplained;
}

const norm = (q: string) => q.toLowerCase().replace(/^q\.?\s*/, "").replace(/\s+/g, "");

/** A short note from a longer sentence: up to `n` characters, ending at a word. */
function short(text: string, n = 60): string {
  const t = text.trim().split(/(?<=[.!?।])\s/)[0];
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), n - 12)).trim()}…`;
}

/** The red-pen marks for a copy, in page order. Empty when the copy has no positions. */
export function pensFor(
  reading: QuestionReading[] | null | undefined,
  result: MarkingResult | null | undefined,
): Pen[] {
  if (!reading?.length || !result) return [];
  const byQ = new Map(reading.filter((r) => r.where).map((r) => [norm(r.q), r]));
  const out: Pen[] = [];
  const local = (result.pen_lang ?? "en") !== "en";
  for (const m of result.marks) {
    if (m.counted === false) continue;
    const r = byQ.get(norm(m.q));
    const w = r?.where;
    if (!w) continue;
    const ok = m.awarded >= m.max;
    const pen: Pen = {
      page: w.page,
      box: w.box,
      q: m.q,
      ok,
      awarded: m.awarded,
      max: m.max,
      note: ok ? "" : (m.lost || "").slice(0, 140),
      kind: m.kind ?? null,
    };
    if (!ok) {
      const [, left, , right] = w.box;
      const notes: PenAt[] = [];
      for (const p of m.pen ?? []) {
        const line = r?.lines?.[p.line - 1];
        // Without line positions the note goes at the top of the answer.
        const box: PenAt["box"] = line
          ? [line[1], line[0] === w.page ? left : 40, line[2], line[0] === w.page ? right : 960]
          : [w.box[0], left, Math.min(1000, w.box[0] + 30), right];
        notes.push({ n: 0, page: line ? line[0] : w.page, box, text: p.note });
      }
      if (!notes.length) {
        const text = local && m.explain?.why ? short(m.explain.why) : short(m.lost || "");
        if (text) notes.push({ n: 0, page: w.page, box: [w.box[0], left, Math.min(1000, w.box[0] + 30), right], text });
      }
      pen.notes = notes;
      if (m.explain) pen.explain = m.explain;
    }
    out.push(pen);
  }
  out.sort((a, b) => a.page - b.page || a.box[0] - b.box[0]);
  // Number the notes in reading order: page, then from the top.
  const all = out.flatMap((p) => p.notes ?? []).sort((a, b) => a.page - b.page || a.box[0] - b.box[0]);
  all.forEach((x, i) => (x.n = i + 1));
  return out;
}
