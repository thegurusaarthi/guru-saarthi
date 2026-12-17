// Practice papers for families on a plan: State Board-style 20-mark papers, written once by Paper Maker and shared
// by every family at the same board, standard and subject (and chapter). A child never gets the same paper twice.
// The paper comes with its marking scheme, so checking it needs only the answer pages (no reading of the paper),
// and it counts in the child's tests for the month like any other test.

import type { PaperQuestion, PaperSpec } from "./papermaker.ts";
import { type Board, type SchemeItem, type Subject, SUBJECTS } from "./types.ts";
import { AuthError } from "./user_auth.ts";

export interface PracticePaper {
  id: string;
  board: Board | null;
  standard: number | null;
  subject: string;
  chapter: string | null;
  title: string;
  questions: { q: string; text: string; max: number }[];
  scheme: SchemeItem[];
  total: number;
}

export interface PracticeBank {
  /** A paper of the bank this child hasn't had yet. */
  findUnused(
    f: { board: Board | null; standard: number | null; subject: string; chapter: string | null },
    studentId: string,
  ): Promise<PracticePaper | null>;
  save(p: Omit<PracticePaper, "id">): Promise<PracticePaper>;
  give(practiceId: string, studentId: string, parentId: string, paperId: string): Promise<void>;
  /** Papers given to this child since a time (a few a day at most). */
  givenSince(studentId: string, since: string): Promise<number>;
}

export type MakePractice = (spec: PaperSpec) => Promise<{ questions: PaperQuestion[]; scheme: SchemeItem[] }>;

export const PRACTICE_PER_DAY = 3;
export const PRACTICE_MARKS = 20;

const NUMERIC = new Set(["maths", "science"]);
const LANGUAGE = new Set(["english", "hindi", "marathi", "sanskrit"]);

/** A 20-mark paper in the board's pattern: objective, short, medium and one longer question. */
export function practiceSpec(
  board: Board | null,
  standard: number | string,
  subject: string,
  chapter: string | null,
  medium: string | null,
): PaperSpec {
  const topic = chapter || "Chapters done so far";
  const key = subject.toLowerCase();
  const mid = NUMERIC.has(key) ? "numerical" : LANGUAGE.has(key) ? "grammar" : "short";
  const long = NUMERIC.has(key) ? "numerical" : "long";
  const language = /marathi/i.test(medium ?? "") ? "Marathi" : /hindi/i.test(medium ?? "") ? "Hindi" : "English";
  return {
    board,
    standard: String(standard),
    subject,
    total_marks: PRACTICE_MARKS,
    language: LANGUAGE.has(key) && key !== "english" ? (key === "marathi" ? "Marathi" : "Hindi") : language,
    title: `Practice paper: ${chapter || subject}`,
    sections: [
      { topic, count: 4, marks_each: 1, difficulty: "easy", type: "mcq" },
      { topic, count: 3, marks_each: 2, difficulty: "medium", type: "short" },
      { topic, count: 2, marks_each: 3, difficulty: "medium", type: mid },
      { topic, count: 1, marks_each: 4, difficulty: "hard", type: long },
    ],
  };
}

export interface PracticeDeps {
  bank: PracticeBank;
  make?: MakePractice;
  now: Date;
  createPaper(
    f: { board: Board | null; standard: number | null; subject: Subject | null; subject_name: string | null },
  ): Promise<{ id: string }>;
  updatePaper(id: string, patch: Record<string, unknown>): Promise<void>;
}

/** Hands a child a practice paper: an unused one from the bank, or a new one written once and kept for everyone. */
export async function givePractice(
  kid: { id: string; board: Board | null; standard: number | null; medium?: string | null },
  parentId: string,
  b: Record<string, unknown>,
  d: PracticeDeps,
) {
  const raw = String(b.subject ?? "").trim();
  const subjectKey = SUBJECTS.find((s) => s === raw.toLowerCase()) ?? null;
  const subject = subjectKey ?? raw.replace(/\s+/g, " ").slice(0, 40);
  if (!subject) throw new AuthError(400, "Choose the subject.");
  if (!kid.standard) throw new AuthError(400, "Practice papers are for Std 5 to 12 for now.");
  const chapter = String(b.chapter ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || null;
  const since = new Date(d.now.getTime() - 864e5).toISOString();
  if ((await d.bank.givenSince(kid.id, since)) >= PRACTICE_PER_DAY) {
    throw new AuthError(429, `Up to ${PRACTICE_PER_DAY} practice papers a day. Try again tomorrow.`);
  }
  const f = { board: kid.board, standard: kid.standard, subject, chapter };
  let p = await d.bank.findUnused(f, kid.id);
  if (!p) {
    if (!d.make) throw new AuthError(503, "Practice papers aren't available right now. Please try again later.");
    const spec = practiceSpec(kid.board, kid.standard, subject, chapter, kid.medium ?? null);
    const made = await d.make(spec);
    if (!made.questions.length || !made.scheme.length) throw new AuthError(502, "Please try again in a minute.");
    p = await d.bank.save({
      ...f,
      title: spec.title!,
      questions: made.questions.map((q) => ({ q: q.id, text: q.question, max: q.marks })),
      scheme: made.scheme,
      total: made.questions.reduce((s, q) => s + q.marks, 0),
    });
  }
  // The family's own copy of the paper, with its marking scheme, so checking needs only the answer pages.
  const paper = await d.createPaper({
    board: kid.board,
    standard: kid.standard,
    subject: subjectKey as Subject | null,
    subject_name: subjectKey ? null : subject,
  });
  await d.updatePaper(paper.id, { scheme: p.scheme, scheme_approved: true, title: p.title });
  await d.bank.give(p.id, kid.id, parentId, paper.id);
  return { paper_id: paper.id, title: p.title, total: p.total, questions: p.questions };
}
