// Paper Maker: model question papers and answer keys for teachers.
// Questions are always newly written. Our database supplies patterns only (question types, usual marks,
// how students really scored), and every new question is checked against stored questions so that no
// school's or tuition class's paper is copied into another's.

import type { AIProvider, ImagePart } from "./ai.ts";
import { cleanFigure, cleanParts, describeFigure, type Figure, FIGURE_GUIDE, type PaperPart } from "./paper_figures.ts";
export type { Figure, PaperPart };
import { addMonths, monthStartIST } from "./billing.ts";
import { similarity } from "./compare.ts";
import type { Board, SchemeItem, Teacher } from "./types.ts";

export type Difficulty = "easy" | "medium" | "hard";

export interface SpecSection {
  topic: string;
  count: number; // number of questions from this topic
  marks_each: number;
  difficulty: Difficulty;
  type?: string; // mcq | short | long | numerical | diagram | ... (optional)
  /** Grouped questions: one stem (a figure, passage, table or case) with this many parts (a), (b), … */
  parts?: number;
  /** The stem is a figure (true) or a passage or case (false). Only with parts. */
  figure?: boolean;
}

export interface PaperSpec {
  board: Board | null;
  standard: string; // "8", "FY BCom"
  subject: string;
  total_marks: number;
  language: "English" | "Marathi" | "Hindi";
  title?: string;
  sections: SpecSection[];
}

export interface PaperQuestion {
  id: string; // "Q1", "Q2", ...
  topic: string;
  difficulty: Difficulty;
  type: string;
  marks: number; // for a grouped question: the parts added up
  question: string; // for a grouped question: the stem ("Study the figure and answer:")
  figure?: Figure | null;
  parts?: PaperPart[];
}

/** The question in words, with its figure and parts, for the answer key and the checker. */
export function questionText(q: PaperQuestion): string {
  return [q.question, describeFigure(q.figure ?? null)].filter(Boolean).join(" ");
}

export interface Pattern {
  type: string;
  questions: number;
  avg_marks: number;
  score_pct: number | null;
}

export const PAPERS_PER_MONTH = 30; // Teacher Pro add-on; also fair use per standard for schools and colleges
export const REGENERATIONS_PER_PAPER = 20;
export const SIMILARITY_LIMIT = 0.8;
export const PAPER_MAKER_PLAN_MONTHS = 1;

export function specTotal(spec: PaperSpec): number {
  return spec.sections.reduce((a, s) => a + s.count * s.marks_each, 0);
}

/** Returns a problem to show the teacher, or null when the choices are complete and add up. */
export function validateSpec(spec: PaperSpec): string | null {
  if (!spec.subject || !spec.standard) return "Choose the standard and subject.";
  if (!Number.isFinite(spec.total_marks) || spec.total_marks < 5 || spec.total_marks > 200) {
    return "Total marks must be between 5 and 200.";
  }
  if (!spec.sections.length) return "Choose at least one topic.";
  for (const s of spec.sections) {
    if (!s.topic.trim()) return "Every row needs a topic.";
    if (!Number.isInteger(s.count) || s.count < 1 || s.count > 30) return `"${s.topic}": 1 to 30 questions.`;
    if (!(s.marks_each > 0) || s.marks_each > 20 || (s.marks_each * 2) % 1 !== 0) {
      return `"${s.topic}": marks per question must be 0.5 to 20, in halves.`;
    }
    if (!["easy", "medium", "hard"].includes(s.difficulty)) return `"${s.topic}": choose easy, medium or hard.`;
    if (s.parts !== undefined && s.parts !== null && (!Number.isInteger(s.parts) || s.parts < 2 || s.parts > 6)) {
      return `"${s.topic}": 2 to 6 parts in a grouped question.`;
    }
    if (s.parts && s.marks_each < s.parts * 0.5) return `"${s.topic}": give at least half a mark to each part.`;
  }
  const n = spec.sections.reduce((a, s) => a + s.count, 0);
  if (n > 60) return "At most 60 questions in one paper.";
  const total = specTotal(spec);
  if (total !== spec.total_marks) return `The questions add up to ${total} marks, not ${spec.total_marks}.`;
  return null;
}

// ---------- who may use it ----------

export interface Access {
  allowed: boolean;
  reason?: "need_pro" | "need_addon" | "standard_not_enabled" | "limit";
  used: number;
  limit: number;
}

/** Tuition: Teacher Pro plus the ₹99 add-on, 30 papers a month. Schools and colleges: standards with Paper Maker
 *  (₹999 per standard per year), fair use 30 papers per standard a month. */
/** Whose plan counts for Paper Maker: the class owner's for a tuition class's staff, otherwise the teacher's own. */
export async function planHolder(
  teacher: Teacher,
  getTeacher: (id: string) => Promise<Teacher | null>,
): Promise<Teacher> {
  return teacher.class_owner_id ? (await getTeacher(teacher.class_owner_id)) ?? teacher : teacher;
}

/** Tuition: Teacher Pro with the Paper Maker add-on, or a free trial (which includes it, as the plan page says). */
export function tuitionAccess(teacher: Teacher, usedThisMonth: number, now: Date): Access {
  const trial = Boolean(teacher.trial_until && new Date(teacher.trial_until) > now);
  const pro = teacher.plan === "pro" && (!teacher.plan_until || new Date(teacher.plan_until) > now);
  if (!pro && !trial) return { allowed: false, reason: "need_pro", used: usedThisMonth, limit: PAPERS_PER_MONTH };
  const t = teacher as Teacher & { paper_maker_until?: string | null };
  if (!trial && (!t.paper_maker_until || new Date(t.paper_maker_until) <= now)) {
    return { allowed: false, reason: "need_addon", used: usedThisMonth, limit: PAPERS_PER_MONTH };
  }
  if (usedThisMonth >= PAPERS_PER_MONTH) {
    return { allowed: false, reason: "limit", used: usedThisMonth, limit: PAPERS_PER_MONTH };
  }
  return { allowed: true, used: usedThisMonth, limit: PAPERS_PER_MONTH };
}

export function institutionAccess(enabled: boolean, usedThisMonth: number): Access {
  if (!enabled) return { allowed: false, reason: "standard_not_enabled", used: usedThisMonth, limit: PAPERS_PER_MONTH };
  if (usedThisMonth >= PAPERS_PER_MONTH) {
    return { allowed: false, reason: "limit", used: usedThisMonth, limit: PAPERS_PER_MONTH };
  }
  return { allowed: true, used: usedThisMonth, limit: PAPERS_PER_MONTH };
}

export { addMonths, monthStartIST };

// ---------- AI ----------

const SYSTEM =
  "You are an experienced Indian school and college teacher who sets fair, clear question papers that follow the board's syllabus and style (Maharashtra State Board, CBSE, ICSE, or the university course given). You write every question yourself; you never copy questions from textbooks, published papers or examples.";

export async function syllabusTopics(
  ai: AIProvider,
  board: Board | null,
  standard: string,
  subject: string,
): Promise<string[]> {
  const res = await ai.json<{ topics: string[] }>({
    role: "write",
    purpose: "syllabus_topics",
    system: SYSTEM,
    prompt: `List the chapters or topics of the current ${board ?? ""} syllabus for ${
      /^\d+$/.test(standard) ? `Std ${standard}` : standard
    } ${subject}, in teaching order. Short names (2 to 6 words). Return JSON {"topics": ["..."]}, at most 40.`,
    temperature: 0,
  });
  return (res.topics ?? []).map((t) => String(t).trim()).filter(Boolean).slice(0, 40);
}

function patternText(patterns: Pattern[]): string {
  if (!patterns.length) return "No checked papers of this kind yet: use the board's usual pattern.";
  return "How this standard's papers usually look in our checked papers, and how students really scored:\n" +
    patterns.map((p) =>
      `- ${p.type}: ${p.questions} questions seen, usually ${p.avg_marks} marks each` +
      (p.score_pct !== null ? `, students scored ${p.score_pct}% on average` : "")
    ).join("\n") +
    "\nUse the scores to set difficulty: an 'easy' question should be easier than the usual one of its type, a 'hard' one harder.";
}

export async function generateQuestions(
  ai: AIProvider,
  spec: PaperSpec,
  patterns: Pattern[],
): Promise<PaperQuestion[]> {
  const rows = spec.sections.map((s, i) =>
    s.parts
      ? `${
        i + 1
      }. Topic "${s.topic}": ${s.count} grouped question(s), each ${s.marks_each} marks in ${s.parts} parts (a)–(${
        String.fromCharCode(96 + s.parts)
      }), ${s.difficulty}, all parts based on ${
        s.figure === false
          ? "one short passage, case or data table given in the stem"
          : "one figure given with the stem"
      }`
      : `${i + 1}. Topic "${s.topic}": ${s.count} question(s), ${s.marks_each} mark(s) each, ${s.difficulty}${
        s.type ? `, type ${s.type}` : ""
      }`
  );
  const res = await ai.json<{ questions: Omit<PaperQuestion, "id">[] }>({
    role: "write",
    purpose: "paper_generate",
    system: SYSTEM,
    prompt: [
      `Write a ${spec.total_marks}-mark question paper for ${spec.board ?? ""} ${
        /^\d+$/.test(spec.standard) ? `Std ${spec.standard}` : spec.standard
      } ${spec.subject}, in ${spec.language}.`,
      `Exactly these questions, in this order:\n${rows.join("\n")}`,
      patternText(patterns),
      "Questions must be clear, answerable from the syllabus, and not repeat each other. For MCQs put the four options inside the question text as (a) (b) (c) (d).",
      'A grouped question has a stem ("Study the figure and answer the questions:", or the passage, case or data itself) and parts that all use it, from easy to harder; their marks add up to the question\'s marks.',
      FIGURE_GUIDE,
      'Return JSON {"questions": [{"topic": "...", "difficulty": "easy|medium|hard", "type": "mcq|short|long|numerical|diagram|map|essay|grammar|translation|case", "marks": 2, "question": "...", "figure": {…} or null, "parts": [{"question": "...", "marks": 1}] or []}]}.',
    ].join("\n\n"),
    temperature: 0.7,
  });
  return normalise(res.questions ?? [], spec);
}

/** Make the AI's list match the teacher's choices exactly (count, marks, topic, difficulty) and number it. */
export function normalise(raw: Omit<PaperQuestion, "id">[], spec: PaperSpec): PaperQuestion[] {
  const out: PaperQuestion[] = [];
  let k = 0;
  for (const s of spec.sections) {
    for (let i = 0; i < s.count; i++) {
      const q = raw[k++];
      out.push({
        id: `Q${out.length + 1}`,
        topic: s.topic,
        difficulty: s.difficulty,
        type: String(q?.type ?? s.type ?? "short"),
        marks: s.marks_each,
        question: String(q?.question ?? "").trim() || "(write this question)",
        ...withExtras(q, s),
      });
    }
  }
  return out;
}

/** A question's figure and parts, cleaned; a grouped section always gets parts that add up to its marks. */
function withExtras(q: Partial<PaperQuestion> | undefined, s: SpecSection): Partial<PaperQuestion> {
  const out: Partial<PaperQuestion> = {};
  const figure = cleanFigure(q?.figure);
  if (figure) out.figure = figure;
  if (s.parts) {
    const parts = cleanParts(q?.parts, s.marks_each);
    out.parts = parts.length ? parts : cleanParts(
      Array.from({ length: s.parts }, () => ({ question: "", marks: s.marks_each / s.parts! })),
      s.marks_each,
    );
  }
  return out;
}

/** Indexes of generated questions that are too close to a question already in our database. */
export function tooSimilar(questions: PaperQuestion[], stored: string[]): number[] {
  const out: number[] = [];
  questions.forEach((q, i) => {
    const texts = [q.question, ...(q.parts ?? []).map((p) => p.question)].map((t) => t.toLowerCase());
    if (texts.some((t) => stored.some((s) => similarity(t, s.toLowerCase()) >= SIMILARITY_LIMIT))) out.push(i);
  });
  return out;
}

export async function rewriteQuestion(
  ai: AIProvider,
  spec: PaperSpec,
  q: PaperQuestion,
  avoid: string[],
  instruction?: string,
): Promise<PaperQuestion> {
  const grouped = Boolean(q.parts?.length);
  const res = await ai.json<{ question: string; type: string; figure?: unknown; parts?: unknown }>({
    role: "write",
    purpose: "paper_regenerate",
    system: SYSTEM,
    prompt: [
      `${spec.board ?? ""} ${
        /^\d+$/.test(spec.standard) ? `Std ${spec.standard}` : spec.standard
      } ${spec.subject}, in ${spec.language}.`,
      grouped
        ? `Write one new ${q.difficulty} grouped question on "${q.topic}": a stem with ${
          q.parts!.length
        } parts adding up to ${q.marks} marks, all based on ${
          q.figure ? "one figure" : "one passage, case or data table"
        }.`
        : `Write one new ${q.difficulty} question on "${q.topic}" worth ${q.marks} mark(s)${
          q.type ? `, type ${q.type}` : ""
        }.`,
      instruction ? `Teacher's request: """${instruction.slice(0, 300)}"""` : "",
      avoid.length ? `It must be clearly different from these:\n- ${avoid.slice(0, 15).join("\n- ")}` : "",
      FIGURE_GUIDE,
      'Return JSON {"question": "...", "type": "...", "figure": {…} or null, "parts": [{"question": "...", "marks": 1}] or []}.',
    ].filter(Boolean).join("\n\n"),
    temperature: 0.8,
  });
  const out: PaperQuestion = {
    ...q,
    question: String(res.question ?? q.question).trim(),
    type: String(res.type ?? q.type),
  };
  // A teacher's own picture stays unless the teacher asked for something new; otherwise the new figure, if any.
  const fig = cleanFigure(res.figure);
  out.figure = q.figure?.kind === "image" && !instruction
    ? q.figure
    : fig ?? (q.figure?.kind === "image" ? q.figure : null);
  if (grouped) out.parts = cleanParts(res.parts, q.marks).length ? cleanParts(res.parts, q.marks) : q.parts;
  return out;
}

/** Answer key in the same scheme format the checker uses, so copies of this paper can be checked at once. */
export async function answerKey(
  ai: AIProvider,
  spec: PaperSpec,
  questions: PaperQuestion[],
  pictures: ImagePart[] = [],
): Promise<SchemeItem[]> {
  // One answer-key item per question, or per part of a grouped question ("Q3(a)").
  const items = questions.flatMap((q) =>
    q.parts?.length
      ? q.parts.map((p) => ({
        id: `${q.id}(${p.id})`,
        marks: p.marks,
        type: q.type,
        topic: q.topic,
        text: `${questionText(q)} (${p.id}) ${p.question}`,
      }))
      : [{ id: q.id, marks: q.marks, type: q.type, topic: q.topic, text: questionText(q) }]
  );
  const res = await ai.json<{ items: { q: string; points: string[]; answer: string }[] }>({
    role: "mark",
    purpose: "paper_key",
    system:
      "You are an experienced Indian board examiner. You write correct model answers and step-marking schemes. Work each numerical answer out carefully and check it before writing it.",
    prompt: [
      `Paper: ${spec.board ?? ""} ${
        /^\d+$/.test(spec.standard) ? `Std ${spec.standard}` : spec.standard
      } ${spec.subject}, ${spec.language}.`,
      items.map((q) => `${q.id} (${q.marks} marks, ${q.type}): ${q.text}`).join("\n"),
      pictures.length
        ? "The teacher's own pictures for these questions are attached, in the order the questions use them."
        : "",
      "For each question give the model answer and the marking points in order, each point worth a whole or half mark, adding up to the question's marks. Write each point as the idea that earns the mark, not a sentence the student must copy: students answer in their own words.",
      'Return JSON {"items": [{"q": "Q1", "answer": "...", "points": ["... (1)", "... (1)"]}]} with one item for each id above (for example "Q3(a)").',
    ].filter(Boolean).join("\n\n"),
    images: pictures.length ? pictures : undefined,
    temperature: 0,
  });
  const byQ = new Map((res.items ?? []).map((i) => [String(i.q).replace(/\s+/g, ""), i]));
  return items.map((q) => {
    const k = byQ.get(q.id);
    return {
      q: q.id,
      max: q.marks,
      type: q.type,
      question: q.text,
      topic: q.topic,
      points: k ? [String(k.answer ?? ""), ...(k.points ?? []).map(String)].filter(Boolean) : ["(answer missing)"],
    };
  });
}
