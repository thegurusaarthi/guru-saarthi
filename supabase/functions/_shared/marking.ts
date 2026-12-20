// The marking pipeline: photo check -> two independent readings -> compare -> mark with memory.
// The answer key is never shown while reading, so the AI cannot "see" a correct answer
// in handwriting that does not contain it.

import { cleanItem, conventionsText, QUESTION_TYPES, ruleOn, type RulesChoice, rulesText } from "./questions.ts";
import type { AIProvider, ImagePart } from "./ai.ts";
import { type Agreement, compareReadings } from "./compare.ts";
import type { Correction } from "./repo.ts";
import {
  type Board,
  type LostExplained,
  type MarkingResult,
  MISTAKE_KINDS,
  type MistakeKind,
  type PenNote,
  type QuestionMark,
  type QuestionReading,
  type SchemeItem,
  type StepMark,
  type Subject,
} from "./types.ts";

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
  /** Also say where each answer is written, for red-pen marks on the copy (reading A, families on a plan). */
  locate?: boolean;
}

/** A position the model gave, checked: page from 1, box [top, left, bottom, right] in 0-1000. */
export function cleanWhere(v: unknown, pages: number): QuestionReading["where"] {
  const w = v as { page?: unknown; box?: unknown } | null;
  if (!w || !Array.isArray(w.box) || w.box.length !== 4) return null;
  const page = Math.round(Number(w.page));
  if (!(page >= 1 && page <= pages)) return null;
  const b = w.box.map((x) => Math.max(0, Math.min(1000, Math.round(Number(x)))));
  if (b.some((x) => !Number.isFinite(x))) return null;
  const [top, left, bottom, right] = b;
  if (bottom - top < 5 || right - left < 5) return null;
  return { page, box: [top, left, bottom, right] };
}

/** Line positions that match the transcription's lines, or null. Exported for tests. */
export function cleanLines(v: unknown, pages: number, text: string): [number, number, number][] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const out: [number, number, number][] = [];
  for (const l of v.slice(0, 80)) {
    if (!Array.isArray(l) || l.length !== 3) return null;
    const [p, t, b] = l.map((x) => Math.round(Number(x)));
    if (!(p >= 1 && p <= pages) || !(t >= 0 && b <= 1000 && b - t >= 3)) return null;
    out.push([p, t, b]);
  }
  const written = text.split("\n").filter((x) => x.trim()).length;
  return written === out.length ? out : null;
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
  const locate = ctx.locate && variant === "A"
    ? 'Also give "where" for each answer: {"page": the page number from 1, "box": [top, left, bottom, right]} covering the lines of that answer, with coordinates from 0 to 1000 on that page. If an answer runs onto the next page, give the part where it starts. Write "text" line by line, with a line break (\\n) between the lines as they are written on the sheet, and give "lines": one [page, top, bottom] for each written line of the answer, in order, with coordinates from 0 to 1000 on that page, so that "lines" has as many entries as "text" has lines.'
    : "";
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
      locate,
      locate
        ? 'Return JSON {"answers": [{"q": "label", "text": "transcription", "illegible": false, "where": {"page": 1, "box": [0, 0, 0, 0]}, "lines": [[1, 0, 0]]}]}.'
        : 'Return JSON {"answers": [{"q": "label", "text": "transcription", "illegible": false}]}.',
    ].filter(Boolean).join("\n\n"),
    images: pages,
    // Same system text and the same photos first in both readings: the second reading gets the photos from
    // Gemini's cache. The two readings stay independent (different method, temperature and answer).
    imagesFirst: true,
    temperature: variant === "A" ? 0 : 0.2,
  });
  return res.answers.map((a) => {
    const r: QuestionReading = { q: String(a.q), text: String(a.text ?? ""), illegible: Boolean(a.illegible) };
    if (locate) {
      r.where = cleanWhere((a as { where?: unknown }).where, pages.length);
      r.lines = cleanLines((a as { lines?: unknown }).lines, pages.length, r.text);
    }
    return r;
  });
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
  /** The teacher's rules for checking (null = the defaults). */
  checkRules?: RulesChoice | null;
  /** Families on a plan: marks step by step where marks were lost, the kind of mistake, and a presentation tip. */
  rich?: boolean;
}

interface RawMark {
  q: string;
  awarded: number;
  confidence: number;
  lost: string;
  good: string;
  steps?: { step: string; awarded: number; max: number }[];
  kind?: string;
  pen?: unknown;
  explain?: unknown;
}

interface RawMarking {
  marks: RawMark[];
  handwriting_score: number;
  weakest_topic: string;
  practice_questions: string[];
  presentation_tip?: string;
  pen_lang?: string;
  pen_tip?: string;
}

/** Extra instructions for families on a plan. Kept short: only questions that lost marks get steps. */
export const RICH_MARKING = [
  'For each question that lost marks and is marked by "steps" or "points" (sums, numericals, reasons, answers in brief, long answers), also return "steps": the steps or points of that question in order, each {"step": a few words saying what the student did or missed, e.g. "Converted 5 minutes to 300 s", "awarded", "max"}. The step marks must add up to the question\'s "awarded" and its maximum. Leave "steps" out for questions with full marks and for objective questions.',
  `For each question that lost marks, also return "kind": the main kind of mistake, one of ${
    MISTAKE_KINDS.map((k) => `"${k}"`).join(", ")
  } ("concept" = wrong or missing idea, "steps" = method or a step missing, "calculation" = arithmetic slip, "units" = unit or notation missing or wrong, "incomplete" = answer left short or not attempted, "language" = spelling or grammar in a language subject, "presentation" = diagram, labelling or underlining).`,
  'Also return "presentation_tip": one short sentence on presentation that would earn marks in the board exam (underlining key words, labelled diagrams, units, neat steps); empty if presentation is good.',
  // The pen-checked copy: red notes on the lines where marks went, and a page explaining each lost mark.
  'The lines of each transcribed answer are numbered "(1) …", "(2) …". For each question that lost marks, also return "pen": up to 3 places where marks were lost, each {"line": the number of the line in that answer where the mistake is, or where the missing step or point should have been, "note": a teacher\'s margin note of at most 6 words, e.g. "Unit missing" or "Formula wrong"}, and "explain": {"wrote": what the student wrote there, in a few words, "expected": what a full-mark answer needed, "why": why the marks were lost, in one or two simple sentences, "next": how to write it next time, in one sentence}.',
  'Write every "note" and "explain" field for the student, simply, in the language the student wrote the answers in (English, Marathi or Hindi; for a language paper, that language). Also return "pen_lang": that language as "en", "mr" or "hi", and "pen_tip": the presentation tip in that language. Every other field stays in English.',
].join("\n");

/** Red-pen notes that point at lines of the answer, or nothing. Exported for tests. */
export function cleanPen(raw: unknown, lineCount: number): PenNote[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.slice(0, 3).map((p) => {
    const o = p as { line?: unknown; note?: unknown };
    return { line: Math.round(Number(o.line)), note: String(o.note ?? "").trim().slice(0, 60) };
  }).filter((p) => p.note && p.line >= 1 && (!lineCount || p.line <= lineCount));
  return out.length ? out : undefined;
}

/** The explanation of a lost mark, or nothing. Exported for tests. */
export function cleanExplain(raw: unknown): LostExplained | undefined {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return undefined;
  const f = (k: string, n: number) => String(o[k] ?? "").trim().slice(0, n);
  const e = { wrote: f("wrote", 200), expected: f("expected", 300), why: f("why", 400), next: f("next", 300) };
  return e.why || e.expected ? e : undefined;
}

/** "(1) first line\n(2) second line": answers as the marker sees them on the pen-checked copy. */
export function numberedReadings(readings: QuestionReading[]): { q: string; text: string; illegible: boolean }[] {
  return readings.map((r) => ({
    q: r.q,
    illegible: r.illegible,
    text: r.text.split("\n").filter((x) => x.trim()).map((x, i) => `(${i + 1}) ${x.trim()}`).join("\n"),
  }));
}

/** Step marks that agree with the question's marks, or nothing. Exported for tests. */
export function cleanSteps(raw: unknown, awarded: number, max: number): StepMark[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const steps = raw.slice(0, 8).map((s) => {
    const o = s as { step?: unknown; awarded?: unknown; max?: unknown };
    const m = Math.max(0, Number(o.max) || 0);
    return {
      step: String(o.step ?? "").trim().slice(0, 120),
      awarded: Math.max(0, Math.min(m, Number(o.awarded) || 0)),
      max: m,
    };
  }).filter((s) => s.step && s.max > 0);
  const sum = (k: "awarded" | "max") => Math.round(steps.reduce((t, s) => t + s[k], 0) * 2) / 2;
  if (steps.length < 2 || sum("max") !== max || sum("awarded") !== awarded) return undefined;
  return steps;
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
  const checking = rulesText(ctx.checkRules).map((r) => `- ${r}`).join("\n");
  const board = ctx.board === "STATE" ? "Maharashtra State Board" : ctx.board ?? "the school's board";

  const raw = await ai.json<RawMarking>({
    role: "mark",
    purpose: "mark",
    system: `You are an experienced ${board} examiner for Std ${ctx.standard ?? "5-12"} ${
      ctx.subject ?? ""
    }. You mark each question the way its "mark_by" says: objective questions on the final answer only and numericals on their steps; for written answers you mark for understanding, in the student's own words. You use only whole or half marks and never give more than the maximum. You mark only what the student wrote (the transcription), never what they probably meant. Write feedback in simple English for a parent.`,
    prompt: [
      `Marking scheme (JSON). "points" are the ideas or steps that earn marks, "type" is the kind of question and "mark_by" says how it is marked:\n${
        JSON.stringify(ctx.scheme)
      }`,
      conventionsText(ctx.scheme),
      MARKING_RULES,
      `Rules for checking chosen by the teacher. Follow them; where one conflicts with the general guidance above, the teacher's rule wins:\n${checking}`,
      `Student's answers as transcribed (JSON; [?] = unreadable word):\n${
        JSON.stringify(ctx.rich ? numberedReadings(ctx.readings) : ctx.readings)
      }`,
      `Past corrections by teachers for similar questions. Follow them where they apply:\n${memoryText}`,
      `This teacher's marking preferences:\n${rules}`,
      'For every scheme question return {"q", "awarded", "confidence" (0-1, how sure you are of the mark), "lost" (one short sentence saying what was missing or wrong, e.g. "Explained what photosynthesis makes, but not that it needs sunlight"; empty if full marks), "good" (one short sentence)}. If an answer is missing, award 0 with confidence 1.',
      'Also return "handwriting_score" (1-5, legibility and presentation), "weakest_topic" (a few words) and "practice_questions" (3 short questions on the weakest topic, at the same level).',
      ctx.rich ? RICH_MARKING : "",
      ctx.rich
        ? 'Return JSON {"marks": [...], "handwriting_score": n, "weakest_topic": "...", "practice_questions": [...], "presentation_tip": "...", "pen_lang": "en", "pen_tip": "..."}.'
        : 'Return JSON {"marks": [...], "handwriting_score": n, "weakest_topic": "...", "practice_questions": [...]}.',
    ].filter(Boolean).join("\n\n"),
  });

  return finaliseMarks(raw, ctx);
}

/** Clamp, round, and decide which questions need the teacher. Exported for tests. */
export function finaliseMarks(raw: RawMarking, ctx: MarkContext): MarkingResult {
  const confirm = ctx.confirmTypes ?? DEFAULT_CONFIRM_TYPES;
  const halves = ruleOn(ctx.checkRules, "half_marks");
  const round = (n: number) => (halves ? roundHalf(n) : Math.round(n));
  const agreeByQ = new Map(ctx.agreement.map((a) => [a.q.toLowerCase(), a]));
  const rawByQ = new Map(raw.marks.map((m) => [String(m.q).toLowerCase(), m]));
  const readByQ = new Map((ctx.readings ?? []).map((r) => [r.q.toLowerCase(), r]));
  const lineCount = (q: string) =>
    (readByQ.get(q.toLowerCase())?.text ?? "").split("\n").filter((x) => x.trim()).length;

  const marks: QuestionMark[] = ctx.scheme.map((item) => {
    const r = rawByQ.get(item.q.toLowerCase());
    const awarded = r ? Math.max(0, Math.min(item.max, round(Number(r.awarded) || 0))) : 0;
    const confidence = r ? Math.max(0, Math.min(1, Number(r.confidence) || 0)) : 0;
    const agree = agreeByQ.get(item.q.toLowerCase());
    let reason: string | undefined;
    if (!r) reason = "not marked by AI";
    else if (agree?.illegible) reason = "illegible";
    else if (agree && !agree.agree && awarded > 0) reason = "two readings disagree";
    else if (confidence < CONFIDENCE_FLOOR) reason = "low confidence";
    else if (
      confirm.has(item.type) || item.mark_by === "judgement" ||
      (ctx.subject === "sanskrit" && item.type === "translation")
    ) {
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
      ...(ctx.rich && r && awarded < item.max
        ? {
          steps: cleanSteps(r.steps, awarded, item.max),
          kind: (MISTAKE_KINDS as readonly string[]).includes(String(r.kind)) ? r.kind as MistakeKind : null,
          pen: cleanPen(r.pen, lineCount(item.q)),
          explain: cleanExplain(r.explain),
        }
        : {}),
    };
  });
  // Choice questions ("answer any 4 of these 5"): only the best (or the first answered) count.
  const best = ruleOn(ctx.checkRules, "choice_best");
  const answered = new Set(
    (ctx.readings ?? []).filter((r) => r.text.trim() && !/^\[?(blank|none|not answered)\]?$/i.test(r.text.trim()))
      .map((r) => r.q.toLowerCase()),
  );
  const groups = new Map<string, { attempt: number; idx: number[] }>();
  ctx.scheme.forEach((it, k) => {
    if (!it.group || !it.attempt) return;
    const g = groups.get(it.group) ?? { attempt: it.attempt, idx: [] };
    g.idx.push(k);
    groups.set(it.group, g);
  });
  for (const g of groups.values()) {
    const isAns = (k: number) => answered.has(ctx.scheme[k].q.toLowerCase());
    const order = best
      ? [...g.idx].sort((a, b) => marks[b].awarded - marks[a].awarded || a - b)
      : [...g.idx].sort((a, b) => Number(!isAns(a)) - Number(!isAns(b)) || a - b);
    order.slice(g.attempt).forEach((k) => {
      marks[k].counted = false;
      marks[k].needs_teacher = false;
    });
  }
  const counted = marks.filter((m) => m.counted !== false);
  let total = counted.reduce((s, m) => s + m.awarded, 0);
  if (ruleOn(ctx.checkRules, "round_total")) total = Math.ceil(total);
  let max_total = marks.filter((_, k) => !ctx.scheme[k].group || !ctx.scheme[k].attempt).reduce((s, m) => s + m.max, 0);
  for (const g of groups.values()) {
    max_total += g.idx.map((k) => marks[k].max).sort((a, b) => b - a).slice(0, g.attempt).reduce((a, b) => a + b, 0);
  }
  return {
    marks,
    total,
    max_total,
    needs_teacher: marks.some((m) => m.needs_teacher && m.counted !== false),
    handwriting_score: Math.max(1, Math.min(5, Math.round(Number(raw.handwriting_score) || 3))),
    weakest_topic: raw.weakest_topic ?? "",
    practice_questions: (raw.practice_questions ?? []).slice(0, 3),
    ...(ctx.rich
      ? {
        presentation_tip: String(raw.presentation_tip ?? "").trim().slice(0, 200),
        pen_lang: (["en", "mr", "hi"] as const).find((l) => l === raw.pen_lang) ?? "en",
        pen_tip: String(raw.pen_tip ?? raw.presentation_tip ?? "").trim().slice(0, 200),
      }
      : {}),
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
  checkRules?: RulesChoice | null;
  findMemory: (item: SchemeItem) => Promise<Correction[]>;
  /** Families on a plan: answer positions (red pen), step marks, kinds of mistakes, a presentation tip. */
  rich?: boolean;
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
    locate: input.rich,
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
    checkRules: input.checkRules,
    rich: input.rich,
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
      'Read every question and sub-question separately: Q1 (A) 1, Q1 (A) 2, Q1 (B) i and so on are separate items, each with its own marks as printed (marks are often in brackets at the right, or given once for a whole set, like "(5 × 1 = 5)").',
      `Decide what kind each one is. "type" is one of: ${
        Object.entries(QUESTION_TYPES).map(([k, v]) => `${k} (${v.label})`).join(", ")
      }.`,
      'Decide how it is marked. "mark_by" is one of: final (only the final answer or chosen option counts; for MCQ, true or false, fill in the blank, one word, complete the pair, odd one out, most grammar), each (each blank, pair, label or part earns its own marks; for match the columns, map work, a set of blanks given as one question; also give "items" = number of parts and "per_item" = marks for each), steps (method marks then the answer; numericals, constructions), points (each idea earns marks; one sentence, give reasons, answer in brief, long answers, diagrams), exact (exact textbook words; definitions and terms), judgement (overall quality; essays, letters, stories, writing tasks).',
      'For each item return {"q": label as printed, e.g. "1(A)(i)", "max": marks, "type", "mark_by", "question": the question text (for MCQ include the options), "answer": the correct option or expected short answer when it is known from the key or certain (for match the columns, the pairs like "a-3, b-1"), "items" and "per_item" for mark_by each, "word_limit" when the question says "in about N words", "topic": the chapter or topic in 2 to 5 words, "points": ordered list of the ideas or steps that earn marks, each ending with its marks like "(1)" (for final-answer questions, one point: the answer)}.',
      'Choice questions: when the paper says "Solve any 4" or "Attempt any two" for a set of sub-questions, give each of those items "group": the question label (e.g. "Q3") and "attempt": how many to answer.',
      'Return JSON {"board", "standard", "subject", "title", "items": [...]}.',
    ].join("\n"),
    images: [...questionPages, ...keyPages],
  });
  return { ...d, items: cleanScheme(d.items ?? []) };
}

/** Tidies AI scheme items: known kinds and conventions, whole or half marks, a short topic (see questions.ts). */
export function cleanScheme(items: SchemeItem[]): SchemeItem[] {
  return (items ?? []).map((i) => cleanItem(i as unknown as Record<string, unknown>)).filter((i) => i.max > 0);
}
