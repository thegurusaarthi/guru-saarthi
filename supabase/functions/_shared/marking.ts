// The marking pipeline: photo check -> two independent readings -> compare -> mark with memory.
// The answer key is never shown while reading, so the AI cannot "see" a correct answer
// in handwriting that does not contain it.

import type { AIProvider, ImagePart } from "./ai.ts";
import { type Agreement, compareReadings } from "./compare.ts";
import type { Correction } from "./repo.ts";
import type { Board, MarkingResult, QuestionMark, QuestionReading, SchemeItem, Subject } from "./types.ts";

/** Question types that start in teacher-confirm mode until they pass the gold-set gate. */
export const DEFAULT_CONFIRM_TYPES = new Set(["essay", "map", "construction", "translation_sanskrit"]);
export const CONFIDENCE_FLOOR = 0.75;

const SCRIPT_GUIDE: Record<Subject, string> = {
  marathi:
    "The answers are mostly in Marathi (Devanagari). Pay close attention to matras (ा ि ी ु ू े ै ो ौ ं ः), half letters and conjuncts (क्ष, ज्ञ, त्र, श्र), and letters that look alike in handwriting: ण/प, ब/व, घ/ध, भ/म, ड/ङ, ळ/ल.",
  hindi:
    "The answers are mostly in Hindi (Devanagari). Pay close attention to matras, nukta, chandrabindu, half letters and conjuncts, and look-alike letters: ब/व, घ/ध, भ/म, ख/रव.",
  sanskrit:
    "The answers are in Sanskrit (Devanagari). Preserve every visarga (ः), anusvara (ं), halant (्) and sandhi exactly as written; do not correct grammar.",
  english:
    "The answers are in English, possibly cursive. Preserve spelling mistakes and punctuation exactly as written; do not correct them.",
  maths:
    "The answers contain mathematics. Transcribe each step on its own line using plain text maths (x^2, sqrt(), fractions as a/b). Describe any figure briefly in [figure: ...].",
  science:
    "The answers may contain formulas, units, chemical equations and labelled diagrams. Keep units exactly as written. Describe diagrams in [diagram: ...] including every label you can read.",
  history: "The answers are descriptive. Keep dates, names and the order of points exactly as written.",
  geography:
    "The answers may contain maps, graphs and diagrams. Describe them in [map: ...] or [diagram: ...] with every label you can read.",
};

// ---------- 1. photo check ----------

export interface PhotoCheck {
  ok: boolean;
  issues: string[]; // e.g. "blurred", "cut off at bottom", "shadow", "glare", "too dark"
}

export async function checkPhotos(ai: AIProvider, pages: ImagePart[]): Promise<PhotoCheck> {
  const res = await ai.json<{ pages: { readable: boolean; issues: string[] }[] }>({
    role: "read",
    purpose: "photo_check",
    mediaResolution: "medium", // enough to judge blur and cut-off pages, at half the image tokens
    system:
      "You check photos of handwritten school answer sheets before they are read. Be strict but fair: only reject a page if a careful teacher could not read most of it.",
    prompt:
      `There are ${pages.length} page photo(s). For each page return {"readable": boolean, "issues": [short English phrases from: "blurred", "cut off", "shadow", "glare", "too dark", "tilted", "not an answer sheet"]}. Return JSON {"pages": [...]} in page order.`,
    images: pages,
  });
  const issues = [...new Set(res.pages.flatMap((p) => (p.readable ? [] : p.issues)))];
  return { ok: res.pages.every((p) => p.readable), issues };
}

// ---------- 2. reading ----------

export interface ReadContext {
  subject: Subject | null;
  questionLabels: string[]; // labels from the scheme so answers can be mapped
  handwritingNotes: string[]; // learned notes for this child
}

export async function readCopy(
  ai: AIProvider,
  pages: ImagePart[],
  ctx: ReadContext,
  variant: "A" | "B",
): Promise<QuestionReading[]> {
  const guide = ctx.subject ? SCRIPT_GUIDE[ctx.subject] : "";
  const notes = ctx.handwritingNotes.length
    ? `Known habits of this student's handwriting (confirmed by the teacher):\n- ${ctx.handwritingNotes.join("\n- ")}`
    : "";
  const labels = ctx.questionLabels.length
    ? `The paper's question labels are: ${
      ctx.questionLabels.join(", ")
    }. Map each answer to its label; use "unlabelled-1", "unlabelled-2"... for answers you cannot map.`
    : `Use the question numbers the student wrote.`;
  const method = variant === "A"
    ? "Read the pages in order and transcribe each answer as a whole."
    : "First transcribe every line exactly as written, top to bottom on every page, then group the lines by question.";
  const res = await ai.json<{ answers: QuestionReading[] }>({
    role: "read",
    purpose: "read",
    system:
      "You are a careful transcriber of Indian school students' handwritten answer sheets. You transcribe exactly what is written, including mistakes. You never complete, correct or improve an answer. If a word cannot be read, write [?] in its place. If most of an answer cannot be read, set illegible to true.",
    prompt: [
      method,
      guide,
      notes,
      labels,
      'Return JSON {"answers": [{"q": "label", "text": "transcription", "illegible": false}]}.',
    ].filter(Boolean).join("\n\n"),
    images: pages,
    // Same system text and the same photos first in both readings: the second reading gets the photos from
    // Gemini's cache. The two readings stay independent (different method, temperature and answer).
    imagesFirst: true,
    temperature: variant === "A" ? 0 : 0.2,
  });
  return res.answers.map((a) => ({ q: String(a.q), text: String(a.text ?? ""), illegible: Boolean(a.illegible) }));
}

// ---------- 3. marking ----------

export interface MarkContext {
  board: Board | null;
  standard: number | null;
  subject: Subject | null;
  scheme: SchemeItem[];
  readings: QuestionReading[];
  agreement: Agreement[];
  memory: Correction[]; // similar past corrections
  teacherRules: string[];
  confirmTypes?: Set<string>;
}

interface RawMark {
  q: string;
  awarded: number;
  confidence: number;
  lost: string;
  good: string;
}

interface RawMarking {
  marks: RawMark[];
  handwriting_score: number;
  weakest_topic: string;
  practice_questions: string[];
}

/** How answers are judged: the concept, not the wording (see the "between tests" plan). Exported for tests. */
export const MARKING_RULES = `How to judge answers:
- Give full marks when the idea is right and complete, whatever the wording, order or sentence length. Synonyms, the student's own examples and simpler language all count.
- Mark by points: give the marks for each idea in "points" that the answer shows, so a half-right answer gets part marks.
- Do not take marks off for wording that differs from the key, for extra correct information, or (outside language subjects) for spelling and grammar, as long as the meaning is clear.
- Do take marks off for a wrong or missing idea, cause and effect mixed up, or a statement that contradicts the key.
- These must still be exact: dates, names, numbers, units, formulas, chemical equations, map work, and any question marked "exact": true (definitions or terms the board expects word for word).
- Maths and numericals: give marks for the method as well as the answer; accept any correct method, not only the key's; if an early slip carries forward, later steps done correctly on the wrong number still earn their method marks.
- Language subjects (English, Hindi, Marathi, Sanskrit): grammar, spelling and expression count where the question tests them; comprehension and writing tasks are judged on meaning and quality, not on matching a sample answer.
- If you are not sure whether the student's wording shows the idea, give your best mark with confidence below 0.7 so the teacher checks it. Do not guess with high confidence.`;

export function roundHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

export async function markCopy(ai: AIProvider, ctx: MarkContext): Promise<MarkingResult> {
  const memoryText = ctx.memory.length
    ? ctx.memory.map((m, i) =>
      `Example ${i + 1} (${
        m.subject ?? ""
      }, ${m.question_type}): question "${m.question_text}". Student wrote: "${m.student_answer_text}". AI first gave ${m.ai_mark}/${m.max_mark}; the teacher corrected it to ${m.correct_mark}/${m.max_mark}. Reason: ${
        m.reason || "not given"
      }.`
    ).join("\n")
    : "None yet.";
  const rules = ctx.teacherRules.length ? ctx.teacherRules.map((r) => `- ${r}`).join("\n") : "None yet.";
  const board = ctx.board === "STATE" ? "Maharashtra State Board" : ctx.board ?? "the school's board";

  const raw = await ai.json<RawMarking>({
    role: "mark",
    purpose: "mark",
    system: `You are an experienced ${board} examiner for Std ${ctx.standard ?? "5-12"} ${
      ctx.subject ?? ""
    }. You mark for understanding: students write answers in their own words, so the marking scheme lists the ideas each answer needs, not words to match. You give step marks the way board examiners do, use only whole or half marks, and never give more than the maximum. You mark only what the student wrote (the transcription), never what they probably meant. Write feedback in simple English for a parent.`,
    prompt: [
      `Marking scheme (JSON). "points" are the ideas that earn marks; "exact": true means the teacher wants exact wording for that question:\n${
        JSON.stringify(ctx.scheme)
      }`,
      MARKING_RULES,
      `Student's answers as transcribed (JSON; [?] = unreadable word):\n${JSON.stringify(ctx.readings)}`,
      `Past corrections by teachers for similar questions. Follow them where they apply:\n${memoryText}`,
      `This teacher's marking preferences:\n${rules}`,
      'For every scheme question return {"q", "awarded", "confidence" (0-1, how sure you are of the mark), "lost" (one short sentence saying what was missing or wrong, e.g. "Explained what photosynthesis makes, but not that it needs sunlight"; empty if full marks), "good" (one short sentence)}. If an answer is missing, award 0 with confidence 1.',
      'Also return "handwriting_score" (1-5, legibility and presentation), "weakest_topic" (a few words) and "practice_questions" (3 short questions on the weakest topic, at the same level).',
      'Return JSON {"marks": [...], "handwriting_score": n, "weakest_topic": "...", "practice_questions": [...]}.',
    ].join("\n\n"),
  });

  return finaliseMarks(raw, ctx);
}

/** Clamp, round, and decide which questions need the teacher. Exported for tests. */
export function finaliseMarks(raw: RawMarking, ctx: MarkContext): MarkingResult {
  const confirm = ctx.confirmTypes ?? DEFAULT_CONFIRM_TYPES;
  const agreeByQ = new Map(ctx.agreement.map((a) => [a.q.toLowerCase(), a]));
  const rawByQ = new Map(raw.marks.map((m) => [String(m.q).toLowerCase(), m]));

  const marks: QuestionMark[] = ctx.scheme.map((item) => {
    const r = rawByQ.get(item.q.toLowerCase());
    const awarded = r ? Math.max(0, Math.min(item.max, roundHalf(Number(r.awarded) || 0))) : 0;
    const confidence = r ? Math.max(0, Math.min(1, Number(r.confidence) || 0)) : 0;
    const agree = agreeByQ.get(item.q.toLowerCase());
    let reason: string | undefined;
    if (!r) reason = "not marked by AI";
    else if (agree?.illegible) reason = "illegible";
    else if (agree && !agree.agree && awarded > 0) reason = "two readings disagree";
    else if (confidence < CONFIDENCE_FLOOR) reason = "low confidence";
    else if (confirm.has(item.type) || (ctx.subject === "sanskrit" && item.type === "translation")) {
      reason = "question type in teacher-confirm mode";
    }
    return {
      q: item.q,
      awarded,
      max: item.max,
      confidence,
      lost: r?.lost ?? "",
      good: r?.good ?? "",
      needs_teacher: reason !== undefined,
      reason_for_flag: reason,
    };
  });
  const total = marks.reduce((s, m) => s + m.awarded, 0);
  const max_total = marks.reduce((s, m) => s + m.max, 0);
  return {
    marks,
    total,
    max_total,
    needs_teacher: marks.some((m) => m.needs_teacher),
    handwriting_score: Math.max(1, Math.min(5, Math.round(Number(raw.handwriting_score) || 3))),
    weakest_topic: raw.weakest_topic ?? "",
    practice_questions: (raw.practice_questions ?? []).slice(0, 3),
  };
}

// ---------- full pipeline ----------

export interface PipelineInput {
  pages: ImagePart[];
  board: Board | null;
  standard: number | null;
  subject: Subject | null;
  scheme: SchemeItem[];
  handwritingNotes: string[];
  teacherRules: string[];
  findMemory: (item: SchemeItem) => Promise<Correction[]>;
}

export type PipelineOutput =
  | { status: "photo_rejected"; issues: string[] }
  | {
    status: "done" | "needs_teacher";
    readingA: QuestionReading[];
    readingB: QuestionReading[];
    agreement: Agreement[];
    result: MarkingResult;
  };

export async function runPipeline(ai: AIProvider, input: PipelineInput): Promise<PipelineOutput> {
  const photo = await checkPhotos(ai, input.pages);
  if (!photo.ok) return { status: "photo_rejected", issues: photo.issues };

  const ctx: ReadContext = {
    subject: input.subject,
    questionLabels: input.scheme.map((s) => s.q),
    handwritingNotes: input.handwritingNotes,
  };
  // Every copy is read twice. Reading B starts after reading A so that the photos are already in Gemini's cache.
  const readingA = await readCopy(ai, input.pages, ctx, "A");
  const readingB = await readCopy(ai, input.pages, ctx, "B");
  const agreement = compareReadings(readingA, readingB);

  // Up to 3 similar corrections per question type, de-duplicated.
  const seen = new Set<string>();
  const memory: Correction[] = [];
  for (const item of input.scheme) {
    if (seen.has(item.type)) continue;
    seen.add(item.type);
    memory.push(...(await input.findMemory(item)).slice(0, 3));
  }

  const result = await markCopy(ai, {
    board: input.board,
    standard: input.standard,
    subject: input.subject,
    scheme: input.scheme,
    readings: readingA,
    agreement,
    memory: memory.slice(0, 6),
    teacherRules: input.teacherRules,
  });
  return { status: result.needs_teacher ? "needs_teacher" : "done", readingA, readingB, agreement, result };
}

// ---------- marking scheme drafting ----------

export interface DraftedScheme {
  board: Board | null;
  standard: number | null;
  subject: Subject | null;
  title: string;
  items: SchemeItem[];
}

export async function draftScheme(
  ai: AIProvider,
  questionPages: ImagePart[],
  keyPages: ImagePart[],
): Promise<DraftedScheme> {
  const d = await ai.json<DraftedScheme>({
    role: "mark",
    purpose: "scheme",
    system:
      "You are an experienced Maharashtra teacher who writes marking schemes for State Board, CBSE and ICSE papers, Std 5 to 12. Schemes follow the board's step-marking style and use whole or half marks.",
    prompt: [
      `The first ${questionPages.length} image(s) are the question paper.`,
      keyPages.length
        ? `The next ${keyPages.length} image(s) are the teacher's answer key. Use it for the ideas and facts each answer needs and for the marks; students will write in their own words, so turn each model answer into its points rather than copying its sentences.`
        : "There is no answer key; write the expected points yourself.",
      'Identify board ("STATE", "CBSE" or "ICSE", or null), standard (5-12 or null), subject (one of english, hindi, marathi, sanskrit, science, maths, history, geography; or null) and a short title.',
      'For every question return {"q": label as printed, "max": marks, "type": one of mcq, short, long, numerical, diagram, map, construction, essay, grammar, translation, "question": question text, "topic": the chapter or topic it tests in 2 to 5 words, "exact": true only for definitions or terms the board expects word for word (otherwise false), "points": ordered list of the ideas that earn marks, each written as the idea (not a sentence to copy) and ending with its marks like "(1)"}.',
      'Return JSON {"board", "standard", "subject", "title", "items": [...]}.',
    ].join("\n"),
    images: [...questionPages, ...keyPages],
  });
  return { ...d, items: cleanScheme(d.items ?? []) };
}

/** Tidies AI scheme items: whole or half marks, a short topic, and "exact" only when explicitly true. */
export function cleanScheme(items: SchemeItem[]): SchemeItem[] {
  return items.map((i) => ({
    q: String(i.q),
    max: roundHalf(Number(i.max) || 0),
    type: String(i.type ?? "short"),
    ...(i.question ? { question: String(i.question) } : {}),
    points: (i.points ?? []).map(String),
    ...(i.topic ? { topic: String(i.topic).trim().slice(0, 60) } : {}),
    exact: i.exact === true,
  }));
}
