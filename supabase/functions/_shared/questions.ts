// Kinds of questions, how each is marked, and the teacher's "rules for checking".
// The question paper is read into a scheme of items (one per sub-question). Each item has a kind (MCQ, fill in the
// blank, match the columns, answer in brief...) and a marking convention: only the final answer counts, each part
// earns its own marks, steps earn marks, each idea earns marks, exact words, or overall quality. Teachers can change
// any of it, and choose the rules for checking that their marking follows.

import type { SchemeItem } from "./types.ts";

export type MarkBy = "final" | "each" | "steps" | "points" | "exact" | "judgement";

export const MARK_BY: Record<MarkBy, { label: string; help: string; prompt: string }> = {
  final: {
    label: "Only the final answer counts",
    help: "Only the chosen option or the final answer decides the marks. Working is not marked.",
    prompt:
      "Only the chosen option or the final answer decides the marks. Working is not marked: a right answer gets full marks even if the working is wrong or missing, and a wrong answer gets 0.",
  },
  each: {
    label: "Marks for each part",
    help: "Each blank, pair, label or part earns its own marks. Set how many parts and the marks for each.",
    prompt:
      'Each blank, pair, label or part earns its own marks ("per_item" each; "items" parts in all). Count the correct parts.',
  },
  steps: {
    label: "Steps earn marks",
    help: "Each correct step earns its marks, then the final answer with its unit. Any correct method counts.",
    prompt:
      "Method marks for each correct step as listed in points, then marks for the final answer with its unit. Accept any correct method.",
  },
  points: {
    label: "Marks for each idea",
    help: "Each idea under \u201cWhat earns the marks\u201d earns its marks, in the student's own words.",
    prompt:
      "Give the marks of each idea in points that the answer shows, in the student's own words. A half-right answer gets part marks.",
  },
  exact: {
    label: "Exact words needed",
    help: "The textbook's exact words or term are needed, as for a definition.",
    prompt: "The answer must use the textbook's words or term (a definition, a technical term). Close is not enough.",
  },
  judgement: {
    label: "Overall quality",
    help: "Content, organisation and language judged together, as for a letter or essay. You confirm these marks.",
    prompt:
      "Judge content, organisation and language together, as a board examiner would for a writing task, and say what lost marks.",
  },
};

/** Kinds of questions found in Maharashtra State Board, CBSE and ICSE papers, with how each is usually marked. */
export const QUESTION_TYPES: Record<string, { label: string; by: MarkBy }> = {
  mcq: { label: "Multiple choice", by: "final" },
  true_false: { label: "True or false", by: "final" },
  fill_blank: { label: "Fill in the blank", by: "final" },
  one_word: { label: "Answer in one word", by: "final" },
  pair: { label: "Complete the pair / analogy", by: "final" },
  odd_one: { label: "Find the odd one out", by: "final" },
  match: { label: "Match the columns", by: "each" },
  one_sentence: { label: "Answer in one sentence", by: "points" },
  define: { label: "Define / give the meaning", by: "exact" },
  reasons: { label: "Give reasons", by: "points" },
  short: { label: "Answer in brief", by: "points" },
  word_limit: { label: "Answer in about N words", by: "points" },
  long: { label: "Long answer / explain", by: "points" },
  comprehension: { label: "Read and answer", by: "points" },
  numerical: { label: "Numerical / solve", by: "steps" },
  construction: { label: "Geometry construction", by: "steps" },
  diagram: { label: "Draw or label a diagram", by: "points" },
  map: { label: "Map work", by: "each" },
  grammar: { label: "Grammar", by: "final" },
  translation: { label: "Translation", by: "points" },
  essay: { label: "Essay, letter or writing task", by: "judgement" },
};

export const defaultMarkBy = (type: string): MarkBy => QUESTION_TYPES[type]?.by ?? "points";

const isMarkBy = (v: unknown): v is MarkBy => typeof v === "string" && v in MARK_BY;
const half = (n: number) => Math.round(n * 2) / 2;
const text = (v: unknown, max: number) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : "";
};

/**
 * Tidies one scheme item, from the AI or from a teacher's edits: known kind, whole or half marks, a convention that
 * fits the kind, and "exact" kept in step with the convention (older pages and the bot use "exact").
 */
export function cleanItem(i: Partial<SchemeItem> & Record<string, unknown>): SchemeItem {
  const type = String(i.type ?? "short") in QUESTION_TYPES ? String(i.type) : legacyType(String(i.type ?? ""));
  let markBy: MarkBy = isMarkBy(i.mark_by) ? i.mark_by : i.exact === true ? "exact" : defaultMarkBy(type);
  const max = Math.max(0, Math.min(100, half(Number(i.max) || 0)));
  const out: SchemeItem = {
    q: text(i.q, 12) || "?",
    max,
    type,
    mark_by: markBy,
    points: (Array.isArray(i.points) ? i.points : String(i.points ?? "").split(/\n/))
      .map((p) => text(p, 220)).filter(Boolean).slice(0, 10),
    exact: markBy === "exact",
  };
  const question = text(i.question, 600);
  if (question) out.question = question;
  const answer = text(i.answer, 300);
  if (answer) out.answer = answer;
  const topic = text(i.topic, 60);
  if (topic) out.topic = topic;
  if (markBy === "each") {
    const n = Math.round(Number(i.items) || 0);
    const per = half(Number(i.per_item) || 0);
    if (n > 0 && per > 0) {
      out.items = Math.min(40, n);
      out.per_item = per;
    } else if (n > 0 && max > 0) {
      out.items = Math.min(40, n);
      out.per_item = half(max / n) || 0.5;
    } else markBy = out.mark_by = "points";
  }
  const words = Math.round(Number(i.word_limit) || 0);
  if (words >= 5 && words <= 2000) out.word_limit = words;
  const group = text(i.group, 20);
  const attempt = Math.round(Number(i.attempt) || 0);
  if (group && attempt > 0) {
    out.group = group;
    out.attempt = Math.min(20, attempt);
  }
  return out;
}

function legacyType(t: string): string {
  const s = t.toLowerCase().replace(/[^a-z]+/g, "_");
  if (s in QUESTION_TYPES) return s;
  if (/fill/.test(s)) return "fill_blank";
  if (/true|false/.test(s)) return "true_false";
  if (/match/.test(s)) return "match";
  if (/one_?word/.test(s)) return "one_word";
  if (/sentence/.test(s)) return "one_sentence";
  if (/reason/.test(s)) return "reasons";
  if (/defin/.test(s)) return "define";
  if (/odd/.test(s)) return "odd_one";
  if (/letter|essay|writing|story/.test(s)) return "essay";
  return "short";
}

/** Validates a whole scheme sent by a teacher: unique labels, at most 120 questions. */
export function cleanTeacherScheme(items: unknown): SchemeItem[] {
  if (!Array.isArray(items) || !items.length) throw new Error("Add at least one question.");
  const out = items.slice(0, 120).map((x) => cleanItem((x ?? {}) as Record<string, unknown>));
  const seen = new Set<string>();
  for (const i of out) {
    const key = i.q.toLowerCase().replace(/^q\.?\s*/, "");
    if (seen.has(key)) throw new Error(`Two questions are labelled ${i.q}. Give each its own label.`);
    seen.add(key);
    if (!(i.max > 0)) throw new Error(`Give question ${i.q} its marks.`);
  }
  return out;
}

/** Marks the paper is out of, counting only the questions to be attempted in each choice group. */
export function schemeTotal(items: SchemeItem[]): number {
  let total = 0;
  const groups = new Map<string, { attempt: number; maxes: number[] }>();
  for (const i of items) {
    if (i.group && i.attempt) {
      const g = groups.get(i.group) ?? { attempt: i.attempt, maxes: [] };
      g.maxes.push(i.max);
      groups.set(i.group, g);
    } else total += i.max;
  }
  for (const g of groups.values()) {
    total += g.maxes.sort((a, b) => b - a).slice(0, g.attempt).reduce((a, b) => a + b, 0);
  }
  return total;
}

// ---------- rules for checking ----------

export interface CheckRule {
  id: string;
  group: string;
  text: string;
  on: boolean; // default
}

/** The rules teachers choose from. The text goes to the examiner as written, so it reads as an instruction. */
export const CHECK_RULES: CheckRule[] = [
  // Language
  {
    id: "spell_lang",
    group: "Spelling and language",
    on: true,
    text: "In English, Hindi, Marathi and Sanskrit answers, spelling mistakes lose marks.",
  },
  {
    id: "spell_other",
    group: "Spelling and language",
    on: true,
    text: "In other subjects, ignore spelling and grammar when the meaning is clear.",
  },
  {
    id: "grammar_lang",
    group: "Spelling and language",
    on: true,
    text: "In language answers, grammar mistakes lose marks.",
  },
  {
    id: "matra",
    group: "Spelling and language",
    on: true,
    text: "In Marathi, Hindi and Sanskrit, a wrong matra, anuswar or ukar counts as a spelling mistake.",
  },
  {
    id: "medium",
    group: "Spelling and language",
    on: false,
    text: "An answer written in a language other than the paper's medium gets no marks.",
  },
  {
    id: "own_words",
    group: "Spelling and language",
    on: true,
    text: "Accept answers in the student's own words when the idea is right (except where exact words are needed).",
  },
  // Objective questions
  {
    id: "mcq_unclear",
    group: "Objective questions",
    on: true,
    text: "MCQ: if more than one option is chosen, or the answer is overwritten so the choice is unclear, give 0.",
  },
  {
    id: "mcq_letter_or_text",
    group: "Objective questions",
    on: true,
    text: "MCQ: accept either the option letter or the option's words, as long as they match the right option.",
  },
  {
    id: "mcq_letter_and_text",
    group: "Objective questions",
    on: false,
    text: "MCQ: both the option letter and the option's words must be written for the mark.",
  },
  {
    id: "tf_letters",
    group: "Objective questions",
    on: true,
    text: "True or false: accept T or F, and ✓ or ✗, when they are clear.",
  },
  {
    id: "tf_correct",
    group: "Objective questions",
    on: false,
    text: "True or false: a false statement must be rewritten correctly to earn the mark.",
  },
  {
    id: "blank_synonym",
    group: "Objective questions",
    on: false,
    text: "Fill in the blanks and one-word answers: accept a correct synonym, not only the textbook word.",
  },
  {
    id: "blank_spelling",
    group: "Objective questions",
    on: true,
    text:
      "Fill in the blanks and one-word answers: a misspelt word that is still clearly the right word gets the mark (outside language subjects).",
  },
  {
    id: "match_each",
    group: "Objective questions",
    on: true,
    text: "Match the columns: each correct pair earns its marks, even if other pairs are wrong.",
  },
  {
    id: "match_lines",
    group: "Objective questions",
    on: true,
    text: "Match the columns: accept pairs shown by lines, by letters, or written out.",
  },
  {
    id: "odd_reason",
    group: "Objective questions",
    on: false,
    text: "Odd one out: the reason must be given for the mark.",
  },
  // Maths and numericals
  {
    id: "method_marks",
    group: "Maths and numericals",
    on: true,
    text: "Give marks for correct steps even if the final answer is wrong.",
  },
  {
    id: "carry_forward",
    group: "Maths and numericals",
    on: true,
    text: "Penalise a mistake once: later steps done correctly with the wrong value keep their marks.",
  },
  {
    id: "answer_no_working",
    group: "Maths and numericals",
    on: true,
    text: "A correct final answer with no working gets only the marks for the final answer.",
  },
  {
    id: "units",
    group: "Maths and numericals",
    on: true,
    text: "A missing or wrong unit in the final answer loses half a mark.",
  },
  {
    id: "formula_mark",
    group: "Maths and numericals",
    on: true,
    text: "Writing the correct formula earns its mark even if the rest is wrong.",
  },
  {
    id: "any_method",
    group: "Maths and numericals",
    on: true,
    text: "Accept any correct method, not only the one in the answer key.",
  },
  {
    id: "rounding",
    group: "Maths and numericals",
    on: true,
    text: "Accept answers correctly rounded to two decimal places.",
  },
  {
    id: "rough_work",
    group: "Maths and numericals",
    on: true,
    text: "Do not mark rough work, unless it is the only working shown.",
  },
  // Long answers
  {
    id: "points_any_order",
    group: "Answers in brief and long answers",
    on: true,
    text: "Points may come in any order.",
  },
  {
    id: "word_limit",
    group: "Answers in brief and long answers",
    on: false,
    text: "An answer far longer than the word limit loses half a mark.",
  },
  {
    id: "examples",
    group: "Answers in brief and long answers",
    on: true,
    text: "Example marks need a correct, relevant example.",
  },
  {
    id: "reasons_cause",
    group: "Answers in brief and long answers",
    on: true,
    text: "Give reasons: the cause must be explained, not only the fact restated.",
  },
  {
    id: "diagram_labels",
    group: "Answers in brief and long answers",
    on: true,
    text: "Diagrams need correct labels for full marks; a correct diagram without labels gets half.",
  },
  {
    id: "diagram_needed",
    group: "Answers in brief and long answers",
    on: true,
    text: "Where a diagram is asked for, an answer without it loses the diagram's marks.",
  },
  {
    id: "headings",
    group: "Answers in brief and long answers",
    on: false,
    text: "Writing tasks (letters, notices, reports) must follow the format; a missing format part loses its mark.",
  },
  // Presentation
  { id: "crossed_out", group: "Presentation", on: true, text: "Crossed-out work is not marked." },
  {
    id: "wrong_number",
    group: "Presentation",
    on: true,
    text: "Mark an answer even if its question number is missing or wrong, when it clearly answers that question.",
  },
  { id: "neatness", group: "Presentation", on: true, text: "Untidy work does not lose marks if it can be read." },
  // Marks
  { id: "half_marks", group: "Marks", on: true, text: "Use half marks." },
  { id: "round_total", group: "Marks", on: false, text: "Round the total up to the next whole mark." },
  {
    id: "choice_best",
    group: "Marks",
    on: true,
    text: 'Choice questions ("answer any 4"): if more are answered, count the best ones.',
  },
  {
    id: "benefit_of_doubt",
    group: "Marks",
    on: false,
    text: "When in doubt between two marks, give the higher one (practice tests).",
  },
];

export interface RulesChoice {
  on: string[];
  custom: string[];
}

export const DEFAULT_RULES: RulesChoice = { on: CHECK_RULES.filter((r) => r.on).map((r) => r.id), custom: [] };

export function cleanRules(v: unknown): RulesChoice {
  const o = (v ?? {}) as { on?: unknown; custom?: unknown };
  const ids = new Set(CHECK_RULES.map((r) => r.id));
  const on = Array.isArray(o.on) ? [...new Set(o.on.map(String).filter((x) => ids.has(x)))] : DEFAULT_RULES.on;
  const custom = Array.isArray(o.custom) ? o.custom.map((x) => text(x, 240)).filter(Boolean).slice(0, 20) : [];
  if (on.includes("mcq_letter_or_text") && on.includes("mcq_letter_and_text")) {
    on.splice(on.indexOf("mcq_letter_or_text"), 1);
  }
  return { on, custom };
}

/** The rules as instructions for the examiner. */
export function rulesText(r: RulesChoice | null | undefined): string[] {
  const c = r ?? DEFAULT_RULES;
  const on = new Set(c.on);
  return [...CHECK_RULES.filter((x) => on.has(x.id)).map((x) => x.text), ...c.custom];
}

export const ruleOn = (r: RulesChoice | null | undefined, id: string) => (r ?? DEFAULT_RULES).on.includes(id);

/** What the examiner is told about the marking conventions used in this scheme. */
export function conventionsText(items: SchemeItem[]): string {
  const used = [...new Set(items.map((i) => i.mark_by ?? defaultMarkBy(i.type)))];
  return [
    'Each question has "mark_by", how it is marked:',
    ...used.map((k) => `- ${k}: ${MARK_BY[k as MarkBy]?.prompt ?? ""}`),
    'Where a question gives "answer", that is the expected answer or correct option. "word_limit" is the length asked for.',
  ].join("\n");
}
