// Practice papers for families on a plan: 20-mark papers in the board's pattern, written once by Paper Maker and
// shared by every family at the same board, standard and subject (and chapter). A child never gets the same paper
// twice. The paper comes with its marking scheme, so checking it needs only the answer pages (no reading of the
// paper), and it counts in the child's tests for the month like any other test.
//
// A new paper waits for an admin to check its questions and answer key before any family gets it (17 Dec): a key is
// shared, so one wrong answer would repeat for every family. The families who asked get it as soon as it's approved.

import type { PaperQuestion, PaperSpec } from "./papermaker.ts";
import { type Board, type SchemeItem, type Subject, SUBJECTS } from "./types.ts";
import { AuthError } from "./user_auth.ts";

export type PracticeStatus = "waiting" | "approved" | "rejected";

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
  status?: PracticeStatus;
  created_at?: string;
  reviewed_at?: string | null;
}

export type PracticeFilter = { board: Board | null; standard: number | null; subject: string; chapter: string | null };

/** A family asking for a paper: given straight away (done), waiting for a paper to be approved, or failed. */
export interface PracticeRequest {
  id: string;
  parent_id: string;
  student_id: string;
  subject: string;
  chapter: string | null;
  practice_paper_id: string | null;
  paper_id: string | null;
  created_at: string;
  done_at: string | null;
  failed_at: string | null;
}

export interface PracticeBank {
  /** An approved paper this child hasn't had yet. */
  findUnused(f: PracticeFilter, studentId: string): Promise<PracticePaper | null>;
  /** A paper for the same class and chapter that is waiting for an admin (so we don't write a second one). */
  findWaiting(f: PracticeFilter): Promise<PracticePaper | null>;
  /** Saves a new paper; it waits for an admin. */
  save(p: Omit<PracticePaper, "id">): Promise<PracticePaper>;
  get(id: string): Promise<PracticePaper | null>;
  give(practiceId: string, studentId: string, parentId: string, paperId: string): Promise<void>;
  addRequest(r: Omit<PracticeRequest, "id" | "created_at">): Promise<PracticeRequest>;
  /** Requests for this child since a time (the daily limit counts every ask). */
  requestsSince(studentId: string, since: string): Promise<PracticeRequest[]>;
  /** Open requests waiting for a paper. */
  openRequestsFor(practiceId: string): Promise<PracticeRequest[]>;
  closeRequest(id: string, patch: { done_at?: string; failed_at?: string; paper_id?: string }): Promise<void>;
  /** Papers given to this child since a time, newest first, with the paper's questions (to print again). */
  givenTo(studentId: string, since: string): Promise<{ paper_id: string; given_at: string; paper: PracticePaper }[]>;
  /** For the admin page: papers waiting first, then the latest decided. */
  forReview(limit: number): Promise<(PracticePaper & { asking: number })[]>;
  review(
    id: string,
    patch: Partial<Pick<PracticePaper, "questions" | "scheme" | "total" | "title">> & { status: PracticeStatus },
    adminId: string,
  ): Promise<void>;
}

export type MakePractice = (spec: PaperSpec) => Promise<{ questions: PaperQuestion[]; scheme: SchemeItem[] }>;

export let PRACTICE_PER_DAY = 3;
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

/** Making the family's own copy of a paper (a parent paper with the marking scheme). */
export interface HandOverDeps {
  bank: PracticeBank;
  createPaper(
    parentId: string,
    f: { board: Board | null; standard: number | null; subject: Subject | null; subject_name: string | null },
  ): Promise<{ id: string }>;
  updatePaper(id: string, patch: Record<string, unknown>): Promise<void>;
}

export interface PracticeDeps extends HandOverDeps {
  make?: MakePractice;
  now: Date;
}

function subjectOf(raw: string) {
  const subjectKey = SUBJECTS.find((s) => s === raw.toLowerCase()) ?? null;
  return { subjectKey, subject: subjectKey ?? raw.replace(/\s+/g, " ").slice(0, 40) };
}

/** Gives an approved paper to a child: the family's own copy, with the marking scheme, so checking needs only the answer pages. */
async function handOver(p: PracticePaper, kid: { id: string }, parentId: string, d: HandOverDeps) {
  const { subjectKey, subject } = subjectOf(p.subject);
  const paper = await d.createPaper(parentId, {
    board: p.board,
    standard: p.standard,
    subject: subjectKey as Subject | null,
    subject_name: subjectKey ? null : subject,
  });
  await d.updatePaper(paper.id, { scheme: p.scheme, scheme_approved: true, title: p.title });
  await d.bank.give(p.id, kid.id, parentId, paper.id);
  return paper.id;
}

/**
 * A family asks for a practice paper. An approved paper this child hasn't had is given straight away. Otherwise a
 * new one is written once (or one already waiting is used) and the family gets it when an admin approves it.
 */
export async function givePractice(
  kid: { id: string; board: Board | null; standard: number | null; medium?: string | null },
  parentId: string,
  b: Record<string, unknown>,
  d: PracticeDeps,
) {
  const { subject } = subjectOf(String(b.subject ?? "").trim());
  if (!subject) throw new AuthError(400, "Choose the subject.");
  if (!kid.standard) throw new AuthError(400, "Practice papers are for Std 5 to 12 for now.");
  const chapter = String(b.chapter ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || null;
  const since = new Date(d.now.getTime() - 864e5).toISOString();
  const recent = await d.bank.requestsSince(kid.id, since);
  const same = (r: PracticeRequest) =>
    r.subject === subject && (r.chapter ?? "").toLowerCase() === (chapter ?? "").toLowerCase();
  if (recent.some((r) => !r.done_at && !r.failed_at && same(r))) {
    throw new AuthError(409, "That paper is already being checked by our team. It will appear here when it's ready.");
  }
  if (recent.length >= PRACTICE_PER_DAY) {
    throw new AuthError(429, `Up to ${PRACTICE_PER_DAY} practice papers a day. Try again tomorrow.`);
  }
  const f = { board: kid.board, standard: kid.standard, subject, chapter };
  const ready = await d.bank.findUnused(f, kid.id);
  if (ready) {
    const paperId = await handOver(ready, kid, parentId, d);
    await d.bank.addRequest({
      parent_id: parentId,
      student_id: kid.id,
      subject,
      chapter,
      practice_paper_id: ready.id,
      paper_id: paperId,
      done_at: d.now.toISOString(),
      failed_at: null,
    });
    return { ready: true, paper_id: paperId, title: ready.title, total: ready.total, questions: ready.questions };
  }
  let p = await d.bank.findWaiting(f);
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
      status: "waiting",
    });
  }
  await d.bank.addRequest({
    parent_id: parentId,
    student_id: kid.id,
    subject,
    chapter,
    practice_paper_id: p.id,
    paper_id: null,
    done_at: null,
    failed_at: null,
  });
  return { ready: false, title: p.title };
}

/** Cleans an admin's edits of a paper: question text, marks and the points each answer needs. */
export function cleanReview(p: PracticePaper, edits: unknown) {
  const list = Array.isArray(edits) ? edits as { q?: unknown; text?: unknown; max?: unknown; points?: unknown }[] : [];
  const byQ = new Map(list.map((e) => [String(e.q ?? ""), e]));
  const questions = p.questions.map((q) => {
    const e = byQ.get(q.q);
    const text = e && typeof e.text === "string" && e.text.trim() ? e.text.trim().slice(0, 1000) : q.text;
    const m = e ? Number(e.max) : q.max;
    const max = Number.isFinite(m) && m > 0 && m <= 20 ? Math.round(m * 2) / 2 : q.max;
    return { q: q.q, text, max };
  });
  const scheme = p.scheme.map((s) => {
    const e = byQ.get(s.q);
    const q = questions.find((x) => x.q === s.q);
    const points = e && Array.isArray(e.points)
      ? e.points.map((x) => String(x).trim()).filter(Boolean).slice(0, 12).map((x) => x.slice(0, 300))
      : s.points;
    return { ...s, max: q?.max ?? s.max, points: points.length ? points : s.points, question: q?.text ?? s.question };
  });
  return { questions, scheme, total: questions.reduce((t, q) => t + q.max, 0) };
}

/** An admin approves a paper (with any edits): every family waiting for it gets it now. */
export async function approvePractice(id: string, edits: unknown, adminId: string, d: HandOverDeps & { now: Date }) {
  const p = await d.bank.get(id);
  if (!p) throw new AuthError(404, "No such practice paper.");
  const fixed = cleanReview(p, edits);
  await d.bank.review(id, { ...fixed, status: "approved" }, adminId);
  const approved = { ...p, ...fixed, status: "approved" as const };
  let given = 0;
  for (const r of await d.bank.openRequestsFor(id)) {
    const paperId = await handOver(approved, { id: r.student_id }, r.parent_id, d);
    await d.bank.closeRequest(r.id, { done_at: d.now.toISOString(), paper_id: paperId });
    given++;
  }
  return { ok: true, given };
}

/** An admin rejects a paper: the families waiting for it are told to ask again (a new paper is written then). */
export async function rejectPractice(id: string, adminId: string, d: { bank: PracticeBank; now: Date }) {
  const p = await d.bank.get(id);
  if (!p) throw new AuthError(404, "No such practice paper.");
  await d.bank.review(id, { status: "rejected" }, adminId);
  const open = await d.bank.openRequestsFor(id);
  for (const r of open) await d.bank.closeRequest(r.id, { failed_at: d.now.toISOString() });
  return { ok: true, told: open.length };
}

/** For the parent page: papers ready to print (last 30 days) and requests waiting or failed (last 7 days). */
export async function practiceOf(
  studentId: string,
  checkedPaperIds: Set<string>,
  d: { bank: PracticeBank; now: Date },
) {
  const [given, asked] = await Promise.all([
    d.bank.givenTo(studentId, new Date(d.now.getTime() - 30 * 864e5).toISOString()),
    d.bank.requestsSince(studentId, new Date(d.now.getTime() - 7 * 864e5).toISOString()),
  ]);
  return {
    ready: given.slice(0, 10).map((g) => ({
      paper_id: g.paper_id,
      given_at: g.given_at,
      title: g.paper.title,
      total: g.paper.total,
      questions: g.paper.questions,
      checked: checkedPaperIds.has(g.paper_id),
    })),
    waiting: asked.filter((r) => !r.done_at && !r.failed_at).map((r) => ({
      subject: r.subject,
      chapter: r.chapter,
      asked_at: r.created_at,
    })),
    failed: asked.filter((r) => r.failed_at).map((r) => ({ subject: r.subject, chapter: r.chapter })),
  };
}

/** Changed from the Admin page (Prices, limits and switches). */
export function setPracticePerDay(v: number) {
  PRACTICE_PER_DAY = v;
}
