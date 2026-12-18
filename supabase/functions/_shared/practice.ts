// Value between tests (project doc "between-tests-plan.md"), for parents on a paid plan only.
// - Every day at 9 pm IST, one message per family: a question for the parent to ask the child, and the
//   student's 2-minute fix of 3 short questions from 3 different subjects that rotate day to day.
// - Missed questions come back after 2, 5 and 10 days; a question is done once answered right twice
//   (or right the first time).
// - Only topics the class has already been taught, and only the subjects the plan covers.
// - A weekly home mini-test (one per student per week; the week starts Sunday 12:00 am IST).
// - Sunday's message adds a "what improved" line; logged tests get a 5-day countdown.
// Answers are judged for understanding, not wording (same rules as copies: marking.ts MARKING_RULES).

import type { AIProvider } from "./ai.ts";
import { dayIST, PLANS } from "./billing.ts";
import { subjectName, t } from "./i18n.ts";
import type { PaperQuestion, PaperSpec } from "./papermaker.ts";
import type { QRow } from "./lessonplan.ts";
import { type Board, type Lang, type SchemeItem, type Subject, SUBJECTS } from "./types.ts";

export let QUESTIONS_PER_DAY = 3;
export const REPEAT_DAYS = [2, 5, 10];
export const COUNTDOWN_DAYS = 5;
export const MINI_TEST_MARKS = 10; // about 20 minutes of writing

// ---------- data ----------

export interface PracticeItem {
  id: string;
  student_id: string;
  kind: "practice" | "parent";
  subject_key: string;
  topic: string;
  question: string;
  key_points: string[];
  lang: string;
  status: "open" | "repeat" | "done";
  step: number;
  times_right: number;
  times_wrong: number;
  due_on: string | null;
  last_asked_on: string | null;
  last_answered_at: string | null;
  last_right: boolean | null;
  /** The shared question-bank question this came from, if any. */
  bank_id?: string | null;
  created_at: string;
}

export type NewItem =
  & Pick<
    PracticeItem,
    "student_id" | "kind" | "subject_key" | "topic" | "question" | "key_points" | "lang" | "last_asked_on"
  >
  & { bank_id?: string | null };

/** A question in the shared bank: written once by Flairbary, reused for students at the same level. */
export interface BankQuestion {
  id: string;
  board: string | null;
  standard: string;
  subject_key: string;
  topic: string;
  topic_key: string;
  lang: string;
  kind: "practice" | "parent" | "test";
  level: Level;
  question: string;
  key_points: string[];
  shows: string | null;
  marks: number | null;
  qtype: string | null;
}
export type NewBankQuestion = Omit<BankQuestion, "id">;
/** Which shelf of the bank: board, standard, subject, language and kind. */
export type BankKey = Pick<BankQuestion, "board" | "standard" | "subject_key" | "lang" | "kind">;
/** 1 needs support, 2 on track, 3 ready for more (for one topic). */
export type Level = 1 | 2 | 3;

/** A question from the student's own class test that the student lost marks on. */
export interface WrongQuestion {
  paper_id: string;
  q: string;
  topic: string | null;
  question: string;
  points: string[];
  max: number;
  awarded: number;
  qtype: string;
  at: string;
}

/** A mini-test question, with where it came from. */
export type MiniQuestion = PaperQuestion & {
  bank_id?: string | null;
  /** "practice:<item id>", "paper:<paper id>:<q>" or "bank" / "new". */
  source?: string;
};

export interface PracticeSet {
  id: string;
  parent_id: string;
  sent_on: string;
  item_ids: string[];
  body: string | null;
  delivered: boolean;
  answered_at: string | null;
  created_at: string;
}

export interface PracticeState {
  student_id: string;
  rotation: string[];
  pointer: number;
  parent_turn: number;
}

export interface Taught {
  subject_key: string;
  topic: string;
  added_at: string;
}

export interface Mistake {
  subject_key: string | null;
  topic: string | null;
  lost: string | null;
  at: string;
}

export interface UpcomingTest {
  id: string;
  subject_key: string;
  test_on: string; // YYYY-MM-DD
  chapters: string[];
}

export interface MiniTest {
  id: string;
  student_id: string;
  parent_id: string;
  week_start: string;
  subject_key: string;
  questions: MiniQuestion[];
  scheme: SchemeItem[] | null;
  status: "making" | "sent" | "submitted" | "marked" | "failed";
  copy_id: string | null;
  created_at: string;
}

export interface NightlyTarget {
  parent_id: string;
  wa_id: string;
  report_lang: Lang;
  student_id: string;
  plan: string;
}

/** The class a taught topic or a test belongs to. */
export interface Scope {
  teacher_id?: string | null;
  /** Tuition: one batch of the class. */
  batch_id?: string | null;
  division_id?: string | null;
  institution_id?: string | null;
  student_id?: string | null;
  standard?: string | null;
}

export interface PracticeStore {
  targets(): Promise<NightlyTarget[]>;
  /** The plan code whose subject rule applies to this parent and child now (add-ons follow their main plan). */
  planOf(parentId: string, studentId: string): Promise<string | null>;
  setNightlyOff(parentId: string, off: boolean): Promise<void>;
  // taught topics and tests
  taught(studentId: string): Promise<Taught[]>;
  addTaught(
    scope: Scope,
    subjectKey: string,
    topics: string[],
    source: TaughtSource,
    sourceId?: string | null,
  ): Promise<void>;
  removeTaught(scope: Scope, subjectKey: string, topic: string): Promise<void>;
  listTaught(scope: Scope): Promise<{ subject_key: string; topic: string; source: string; created_at: string }[]>;
  mistakes(studentId: string, sinceIso: string): Promise<Mistake[]>;
  testsFor(studentId: string, from: string, to: string): Promise<UpcomingTest[]>;
  addTest(scope: Scope, subjectKey: string, testOn: string, chapters: string[]): Promise<UpcomingTest>;
  listTests(scope: Scope, from: string): Promise<UpcomingTest[]>;
  removeTest(scope: Scope, id: string): Promise<void>;
  // rotation and practice items
  getState(studentId: string): Promise<PracticeState | null>;
  saveState(s: PracticeState): Promise<void>;
  dueItems(studentId: string, today: string): Promise<PracticeItem[]>;
  answeredSince(studentId: string, sinceIso: string): Promise<PracticeItem[]>;
  createItems(items: NewItem[]): Promise<PracticeItem[]>;
  updateItem(id: string, patch: Partial<PracticeItem>): Promise<void>;
  getItems(ids: string[]): Promise<PracticeItem[]>;
  // nightly sets
  getSet(parentId: string, day: string): Promise<PracticeSet | null>;
  createSet(s: Pick<PracticeSet, "parent_id" | "sent_on" | "item_ids" | "body">): Promise<PracticeSet>;
  updateSet(id: string, patch: Partial<PracticeSet>): Promise<void>;
  /** Latest delivered, unanswered set created after `sinceIso`. */
  openSet(parentId: string, sinceIso: string): Promise<PracticeSet | null>;
  // mini-tests
  miniTest(studentId: string, weekStart: string): Promise<MiniTest | null>;
  /** null when this week's test already exists. */
  createMiniTest(
    m: Pick<MiniTest, "student_id" | "parent_id" | "week_start" | "subject_key">,
  ): Promise<MiniTest | null>;
  getMiniTest(id: string): Promise<MiniTest | null>;
  updateMiniTest(id: string, patch: Partial<MiniTest>): Promise<void>;
  // shared question bank
  bankPick(key: BankKey, topic: string, level: Level, studentId: string, limit: number): Promise<BankQuestion[]>;
  /** Saves new questions; a question already in the bank is returned as it is. */
  bankAdd(items: NewBankQuestion[]): Promise<BankQuestion[]>;
  bankUsed(ids: string[]): Promise<void>;
  bankAnswered(id: string, right: boolean): Promise<void>;
  /** The student's own class-test questions they lost marks on, not yet in a mini-test. */
  wrongQuestions(studentId: string, subject: string, sinceIso: string): Promise<WrongQuestion[]>;
  /** Practice questions the student missed and has not fixed yet. */
  repeatItems(studentId: string): Promise<PracticeItem[]>;
  // lesson planner: a class's marked questions in one subject
  classRows(c: ClassRef, subject: string, sinceIso: string): Promise<QRow[]>;
  classSubjects(c: ClassRef, sinceIso: string): Promise<{ subject: string; copies: number }[]>;
}

/** A class for lesson plans: a school or college division, or a tuition teacher's standard. */
export interface ClassRef {
  teacher_id: string;
  batch_id?: string | null;
  division_id?: string | null;
  standard?: number | null;
}

export type TaughtSource = "paper" | "papermaker" | "teacher" | "test";

// ---------- dates (IST) ----------

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday, in India time. */
export function weekdayIST(now: Date): number {
  return new Date(`${dayIST(now)}T00:00:00Z`).getUTCDay();
}

/** The Sunday that starts this week's mini-test (the week resets Sunday 12:00 am IST). */
export function weekStartIST(now: Date): string {
  return addDays(dayIST(now), -weekdayIST(now));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 864e5);
}

// ---------- subjects ----------

/** Subjects the plan covers: the 4 chosen on "Any 4", every subject of the level on "All" and Yearly. */
export function planSubjects(
  plan: string,
  track: "school" | "degree",
  chosen: string[],
  allOfLevel: string[],
): string[] {
  const p = (PLANS as Record<string, { subjects: number | "all" | null }>)[plan];
  const all = p ? p.subjects === "all" : !["three_subjects", "s_four", "d_four"].includes(plan);
  const list = all || !chosen.length ? allOfLevel : chosen;
  const order = track === "school" ? SUBJECTS as string[] : allOfLevel;
  // Keep a stable, natural order (school subject order, or the course order).
  return [...new Set(list)].sort((a, b) => rank(order, a) - rank(order, b));
}
const rank = (order: string[], k: string) => {
  const i = order.findIndex((x) => x.toLowerCase() === k.toLowerCase());
  return i < 0 ? 999 : i;
};

export function subjectLabel(lang: Lang, key: string): string {
  return (SUBJECTS as string[]).includes(key) ? subjectName(lang, key as Subject) : key;
}

/** Language the student answers a subject in: the language subjects in their own language, else English. */
export function practiceLang(key: string): "English" | "Marathi" | "Hindi" | "Sanskrit" {
  return key === "marathi" ? "Marathi" : key === "hindi" ? "Hindi" : key === "sanskrit" ? "Sanskrit" : "English";
}

/** Keeps the saved order, drops subjects no longer covered and appends new ones. */
export function syncRotation(saved: string[], subjects: string[]): string[] {
  const keep = saved.filter((s) => subjects.includes(s));
  return [...keep, ...subjects.filter((s) => !keep.includes(s))];
}

/**
 * Today's subjects: logged tests in the next 5 days first, then the next subjects of the rotation that have
 * taught topics, never the same subject twice. Fewer than 3 when fewer subjects have been taught.
 */
export function pickSubjects(
  rotation: string[],
  pointer: number,
  available: Set<string>,
  forced: string[] = [],
  n = QUESTIONS_PER_DAY,
): { subjects: string[]; pointer: number } {
  const out = [...new Set(forced.filter((s) => available.has(s)))].slice(0, n);
  let p = rotation.length ? ((pointer % rotation.length) + rotation.length) % rotation.length : 0;
  for (let i = 0; i < rotation.length && out.length < n; i++) {
    const s = rotation[p];
    p = (p + 1) % rotation.length;
    if (available.has(s) && !out.includes(s)) out.push(s);
  }
  return { subjects: out, pointer: p };
}

// ---------- topics ----------

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Does a topic from a checked copy refer to a taught topic? */
export function sameTopic(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return Boolean(x && y) && (x === y || x.includes(y) || y.includes(x));
}

/**
 * Topic for a new question in a subject: the student's weakest taught topic (most mistakes, then most
 * recent), else the taught topic practised least recently (newest taught first).
 */
/** Topic key for the bank: lower case, punctuation and extra spaces removed. */
export function topicKey(topic: string): string {
  return topic.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** How the student is doing on one topic: 1 needs support, 2 on track, 3 ready for more. Uses marks lost in checked
 *  copies and the student's practice answers on that topic. */
export function topicLevel(topic: string, mistakes: Mistake[], answered: PracticeItem[]): Level {
  const lost = mistakes.filter((m) => m.topic && sameTopic(m.topic, topic)).length;
  const mine = answered.filter((i) => sameTopic(i.topic, topic));
  const wrong = mine.reduce((n, i) => n + i.times_wrong, 0);
  const right = mine.reduce((n, i) => n + i.times_right, 0);
  if (lost >= 2 || wrong > right) return 1;
  if (lost === 0 && right >= 2 && wrong === 0) return 3;
  return 2;
}

export function chooseTopic(
  subject: string,
  taught: Taught[],
  mistakes: Mistake[],
  practisedAt: Map<string, string> = new Map(), // lower(topic) -> last asked day
  today = "",
): string | null {
  const topics = taught.filter((t) => t.subject_key.toLowerCase() === subject.toLowerCase());
  if (!topics.length) return null;
  const score = new Map<string, { n: number; last: string }>();
  for (const m of mistakes) {
    if (!m.topic || (m.subject_key ?? "").toLowerCase() !== subject.toLowerCase()) continue;
    const hit = topics.find((t) => sameTopic(t.topic, m.topic!));
    if (!hit) continue;
    const s = score.get(hit.topic) ?? { n: 0, last: "" };
    score.set(hit.topic, { n: s.n + 1, last: m.at > s.last ? m.at : s.last });
  }
  const weak = [...score.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last));
  // Don't ask about the same weak topic every night: skip one practised in the last 2 days if others exist.
  const fresh = (topic: string) => {
    const last = practisedAt.get(topic.toLowerCase());
    return !last || !today || daysBetween(last, today) >= 2;
  };
  const w = weak.find(([topic]) => fresh(topic)) ?? weak[0];
  if (w) return w[0];
  const byRecent = [...topics].sort((a, b) => {
    const la = practisedAt.get(a.topic.toLowerCase()) ?? "";
    const lb = practisedAt.get(b.topic.toLowerCase()) ?? "";
    return la.localeCompare(lb) || b.added_at.localeCompare(a.added_at);
  });
  return byRecent[0].topic;
}

/** Chapter to revise tonight for a test `daysLeft` days away (spreads the chapters over the 5 days). */
export function countdownTopic(test: UpcomingTest, today: string, fallback: string | null): string | null {
  const left = daysBetween(today, test.test_on);
  if (!test.chapters.length) return fallback;
  return test.chapters[(COUNTDOWN_DAYS - left + test.chapters.length * 5) % test.chapters.length];
}

// ---------- spaced repeats ----------

/** What changes on a practice question after the student answers it. */
export function afterAnswer(item: PracticeItem, right: boolean, today: string, at: string): Partial<PracticeItem> {
  const base = { last_answered_at: at, last_right: right };
  if (right) {
    const times_right = item.times_right + 1;
    if (item.times_wrong === 0 || times_right >= 2) return { ...base, times_right, status: "done", due_on: null };
    return {
      ...base,
      times_right,
      status: "repeat",
      due_on: addDays(today, REPEAT_DAYS[Math.min(item.step, REPEAT_DAYS.length - 1)]),
      step: item.step + 1,
    };
  }
  return {
    ...base,
    times_wrong: item.times_wrong + 1,
    status: "repeat",
    due_on: addDays(today, REPEAT_DAYS[Math.min(item.step, REPEAT_DAYS.length - 1)]),
    step: item.step + 1,
  };
}

/** "What improved" numbers for the Sunday message, from practice answered in the last 7 days. */
export function weekNumbers(items: PracticeItem[]): {
  answered: number;
  right: number;
  repeats: number;
  fixed: number;
  weak: string | null;
} {
  const answered = items.filter((i) => i.last_answered_at);
  const repeats = answered.filter((i) => i.times_wrong > 0 && (i.step > 1 || i.last_right));
  const wrongBy = new Map<string, number>();
  for (const i of answered) if (i.last_right === false) wrongBy.set(i.topic, (wrongBy.get(i.topic) ?? 0) + 1);
  const weak = [...wrongBy.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    answered: answered.length,
    right: answered.filter((i) => i.last_right).length,
    repeats: repeats.length,
    fixed: repeats.filter((i) => i.last_right).length,
    weak,
  };
}

// ---------- reading replies and teacher commands ----------

/** Does a parent's message look like answers to tonight's practice ("1. ... 2. ...")? */
export function looksLikeAnswers(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  if (/^(answers?|ans|उत्तर|उत्तरे|जवाब)\b/i.test(s)) return true;
  if (/^[1-3]\s*[.):\-–]/.test(s)) return true;
  return /(^|\n|\s)[2-3]\s*[.):\-–]\s*\S/.test(s) && /(^|\n|\s)1\s*[.):\-–]\s*\S/.test(s);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Reads a date like "20 dec", "20/12", "2026-12-20" or "tomorrow"; the next such date from today. */
export function parseDay(text: string, today: string): string | null {
  const s = text.trim().toLowerCase();
  if (s === "today") return today;
  if (s === "tomorrow" || s === "tmrw") return addDays(today, 1);
  let y = Number(today.slice(0, 4));
  let m: number | null = null;
  let d: number | null = null;
  let iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return fmt(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  iso = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (iso) {
    d = Number(iso[1]);
    m = Number(iso[2]);
    if (iso[3]) y = Number(iso[3].length === 2 ? `20${iso[3]}` : iso[3]);
  } else {
    const w = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*([a-z]{3})[a-z]*$/) ?? s.match(/^([a-z]{3})[a-z]*\s*(\d{1,2})$/);
    if (!w) return null;
    const [num, mon] = /\d/.test(w[1]) ? [w[1], w[2]] : [w[2], w[1]];
    d = Number(num);
    m = MONTHS.indexOf(mon) + 1;
    if (m < 1) return null;
  }
  if (!m || !d || m > 12 || d > 31) return null;
  let out = fmt(y, m, d);
  if (out && out < today && !/\d{4}|[/.-]\d{2,4}$/.test(s)) out = fmt(y + 1, m, d);
  return out;
}
function fmt(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

/** "std 8" anywhere in a command: returns the standard and the text without it. */
export function takeStandard(text: string): { std: string | null; rest: string } {
  const m = text.match(/\b(?:std|standard|class)\s*(\d{1,2})\b/i);
  if (!m) return { std: null, rest: text.trim() };
  return { std: m[1], rest: (text.slice(0, m.index) + text.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim() };
}

export function splitTopics(text: string): string[] {
  return [
    ...new Set(text.split(/[,;\n]|\band\b/i).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x.length >= 2)),
  ]
    .map((x) => x.slice(0, 60)).slice(0, 12);
}

// ---------- AI ----------

export interface NightlyAsk {
  subject_key: string;
  subject: string; // display name
  topic: string;
  language: string; // language the student answers in
  mistakes: string[]; // what the student lost marks on in this topic
  /** How many different questions to write (the extra ones go into the shared bank). Default 1. */
  count?: number;
  level?: Level;
}

export interface NightlyWritten {
  practice: { subject_key: string; question: string; key_points: string[] }[];
  parent: { question: string; key_points: string[]; shows: string } | null;
}

const LANG_NAME: Record<Lang, string> = { en: "English", mr: "Marathi", hi: "Hindi", gu: "Gujarati", ur: "Urdu" };

const LEVEL_TEXT: Record<Level, string> = {
  1: "easy: for a student who is still unsure of this topic",
  2: "medium: for a student who mostly understands this topic",
  3: "challenging: for a student who already does well in this topic",
};

/** Writes tonight's new practice questions and the parent's question in one AI call. Questions go into the shared
 *  bank for other students, so they never contain a name. */
export async function writeNightly(
  ai: AIProvider,
  input: {
    child: string; // not sent: questions are shared with other students
    level: string; // "Std 8, Maharashtra State Board" / "FY BCom"
    asks: NightlyAsk[]; // new practice questions to write (repeats are reused, not rewritten)
    parentAsk: NightlyAsk | null;
    parentLang: Lang;
  },
): Promise<NightlyWritten> {
  if (!input.asks.length && !input.parentAsk) return { practice: [], parent: null };
  const res = await ai.json<NightlyWritten>({
    role: "write",
    purpose: "nightly_practice",
    system:
      "You are a kind, experienced Indian teacher. You write very short practice questions that a student answers by typing 1 to 3 lines on a phone, and a question a parent can ask their child at home without knowing the subject. Only use the topic given: it has already been taught in class. Never use later chapters. Never put a person's name in a question: questions are reused for other students.",
    prompt: [
      `Student: ${input.level}.`,
      input.asks.length
        ? "Practice questions to write:\n" + input.asks.map((a, i) =>
          `${i + 1}. ${
            Math.max(1, a.count ?? 1)
          } different question(s) for subject_key "${a.subject_key}" (${a.subject}), topic "${a.topic}", in ${a.language}, ${
            LEVEL_TEXT[a.level ?? 2]
          }.` +
          (a.mistakes.length ? ` Earlier mistakes on this topic: ${a.mistakes.slice(0, 3).join(" | ")}` : "")
        ).join("\n") +
          '\nEach practice question checks understanding of one idea (why/how/which and why, or a small sum for maths), answerable in 1 to 3 typed lines. Give 1 to 3 "key_points": the ideas a good answer contains, not a sentence to copy.'
        : "",
      input.parentAsk
        ? `Parent's question, in ${
          LANG_NAME[input.parentLang]
        }: one question a parent asks their child tonight about "${input.parentAsk.topic}" (${input.parentAsk.subject}). Simple words, no textbook terms the parent would not know, no names. Give 2 or 3 "key_points" a good answer mentions (as ideas, any wording is fine) and "shows": one short line on what a good answer shows about the child's understanding. All in ${
          LANG_NAME[input.parentLang]
        }.`
        : "",
      'Return JSON {"practice": [{"subject_key": "...", "question": "...", "key_points": ["..."]}], "parent": {"question": "...", "key_points": ["..."], "shows": "..."} or null}.',
    ].filter(Boolean).join("\n\n"),
    temperature: 0.6,
  });
  return {
    practice: (res.practice ?? []).map((p) => ({
      subject_key: String(p.subject_key ?? ""),
      question: String(p.question ?? "").trim(),
      key_points: (p.key_points ?? []).map(String).slice(0, 3),
    })).filter((p) => p.question),
    parent: res.parent && res.parent.question
      ? {
        question: String(res.parent.question).trim(),
        key_points: (res.parent.key_points ?? []).map(String).slice(0, 3),
        shows: String(res.parent.shows ?? "").trim(),
      }
      : null,
  };
}

export interface AnswerCheck {
  n: number; // 1-based position in tonight's list
  answered: boolean;
  right: boolean;
  feedback: string;
}

/** Checks the student's typed answers for understanding (the student's own words are fine). */
export async function checkAnswers(
  ai: AIProvider,
  items: Pick<PracticeItem, "question" | "key_points" | "lang">[],
  reply: string,
): Promise<AnswerCheck[]> {
  const res = await ai.json<{ results: AnswerCheck[] }>({
    role: "mark",
    purpose: "practice_check",
    system:
      "You check a school student's short typed answers for understanding. Students write in their own words: judge the idea, not the wording. Spelling and grammar do not matter except in language subjects where the question tests them. Facts such as numbers, units, names and dates must be right. If the answer shows the key idea correctly, it is right.",
    prompt: [
      "Tonight's questions:\n" +
      items.map((q, i) =>
        `${i + 1}. ${q.question}\n   A good answer contains: ${q.key_points.join("; ") || "(judge it yourself)"}`
      ).join("\n"),
      `The student's reply (answers may be numbered, unnumbered or in another order; match each to its question):\n"""${
        reply.slice(0, 2000)
      }"""`,
      'For each question return {"n": number, "answered": true/false, "right": true/false, "feedback": one short, kind sentence in the language of the question; when not right, say what was missing or wrong, e.g. "You said what it makes, but not that it needs sunlight."}.',
      'Return JSON {"results": [...]} with one entry per question, in order.',
    ].join("\n\n"),
    temperature: 0,
  });
  return items.map((_, i) => {
    const r = (res.results ?? []).find((x) => Number(x.n) === i + 1);
    return {
      n: i + 1,
      answered: Boolean(r?.answered),
      right: Boolean(r?.answered && r?.right),
      feedback: String(r?.feedback ?? "").trim(),
    };
  });
}

/** Paper Maker spec for a ~20-minute mini-test on the student's weakest taught topics. */
export function miniTestSpec(
  subject: string,
  level: { board: Board | null; standard: string },
  topics: string[],
): PaperSpec {
  return miniTestSpecFor(subject, level, topics, MINI_TEST_MARKS);
}

/** The language a written test in this subject is in. */
export function paperLanguage(subject: string): "English" | "Marathi" | "Hindi" {
  const l = practiceLang(subject);
  return l === "Marathi" ? "Marathi" : l === "Hindi" ? "Hindi" : "English";
}

/** Spec for the part of a mini-test that has to be newly written: `marks` marks over up to 3 topics, one 4-mark
 *  question when there is room and 2-mark short questions for the rest, at each topic's level. */
export function miniTestSpecFor(
  subject: string,
  level: { board: Board | null; standard: string },
  topics: string[],
  marks: number,
  levels: Record<string, Level> = {},
): PaperSpec {
  const picked = topics.slice(0, 3);
  const language = paperLanguage(subject);
  const diff = (topic: string) => (["easy", "medium", "hard"] as const)[(levels[topic] ?? 2) - 1];
  const sections: PaperSpec["sections"] = [];
  let left = Math.max(0, Math.floor(marks));
  const long = left >= 6 ? 4 : 0;
  left -= long;
  const shorts = Math.floor(left / 2);
  const counts = new Map<string, number>();
  for (let k = 0; k < shorts; k++) {
    const topic = picked[k % picked.length];
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  for (const [topic, count] of counts) {
    sections.push({ topic, count, marks_each: 2, difficulty: diff(topic), type: "short" });
  }
  if (left % 2) {
    sections.push({ topic: picked[0], count: 1, marks_each: 1, difficulty: diff(picked[0]), type: "short" });
  }
  if (long) sections.push({ topic: picked[0], count: 1, marks_each: 4, difficulty: diff(picked[0]) });
  return {
    board: level.board,
    standard: level.standard,
    subject: (SUBJECTS as string[]).includes(subject) ? subjectName("en", subject as Subject) : subject,
    total_marks: sections.reduce((a, x) => a + x.count * x.marks_each, 0),
    language,
    title: "Home mini-test",
    sections,
  };
}

// ---------- the 9 pm message ----------

export interface ChildNight {
  child: string;
  parentAsk: { subject: string; question: string; key_points: string[]; shows: string } | null;
  practice: { subject: string; topic: string; question: string }[];
  countdown: { subject: string; date: string; topic: string } | null;
  homework: boolean;
  week: ReturnType<typeof weekNumbers> | null; // Sundays only
  miniTestReady: boolean; // Sundays only
}

/** Is there anything worth sending tonight? */
export function hasContent(c: ChildNight): boolean {
  return Boolean(c.parentAsk || c.practice.length || c.countdown || c.week?.answered || c.miniTestReady);
}

const dayName = (lang: Lang, day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(lang === "en" ? "en-IN" : `${lang}-IN`, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export function countdownDate(lang: Lang, day: string): string {
  return dayName(lang, day);
}

/** The whole 9 pm message (free-form text, used inside the 24-hour window or until templates exist). */
export function nightlyText(lang: Lang, children: ChildNight[], sunday: boolean): string {
  const parts: string[] = [];
  let n = 0; // questions are numbered across children, so one reply can answer all of them
  for (const c of children.filter(hasContent)) {
    const lines: string[] = [t(lang, "nightly_head", { child: c.child })];
    if (c.parentAsk) {
      lines.push(
        "",
        t(lang, "nightly_ask", { child: c.child, subject: c.parentAsk.subject, question: c.parentAsk.question }),
      );
      if (c.parentAsk.key_points.length) {
        lines.push(t(lang, "nightly_good", { points: c.parentAsk.key_points.join("; ") }));
      }
      if (c.parentAsk.shows) lines.push(c.parentAsk.shows);
    }
    if (c.practice.length) {
      lines.push("", t(lang, "nightly_fix_head", { child: c.child }));
      for (const p of c.practice) lines.push(`${++n}. ${p.subject} (${p.topic}): ${p.question}`);
    }
    if (c.countdown) lines.push("", t(lang, "nightly_countdown", c.countdown));
    if (c.homework) lines.push("", t(lang, "nightly_homework"));
    if (sunday && c.week && c.week.answered) {
      lines.push(
        "",
        t(lang, "nightly_week", { child: c.child, right: c.week.right, answered: c.week.answered }) +
          (c.week.repeats ? t(lang, "nightly_week_fixed", { fixed: c.week.fixed, repeats: c.week.repeats }) : "") +
          (c.week.weak ? t(lang, "nightly_week_weak", { topic: c.week.weak }) : ""),
      );
    }
    if (sunday && c.miniTestReady) lines.push(t(lang, "nightly_minitest", { child: c.child }));
    parts.push(lines.join("\n"));
  }
  if (!parts.length) return "";
  return `${parts.join("\n\n———\n\n")}\n\n${t(lang, "nightly_off_hint")}`;
}

/** Most children given a line each in the template (nightly_practice_2, _3); more than that share one line. */
export const TEMPLATE_CHILDREN_MAX = 3;

/**
 * The same content as one-line template parameters (WhatsApp template parameters can't hold line breaks).
 * One child (template nightly_practice): {{1}} child, {{2}} parent's question, {{3}} practice questions, {{4}}
 * countdown, homework and the Sunday lines. Two or three children (nightly_practice_2, _3): {{1}} children, then
 * one parent's question per child, then one practice line per child, each on its own line of the template, and last
 * the countdown and other lines. Four or more: the one-child shape, children joined with " | ".
 */
export function nightlyParams(lang: Lang, children: ChildNight[], sunday: boolean): string[] {
  const kids = children.filter(hasContent);
  const one = (s: string) => s.replace(/\s*\n+\s*/g, " · ").replace(/\s{4,}/g, "   ").trim() || "–";
  const p1 = kids.map((c) => c.child).join(", ");
  const ask = (c: ChildNight) =>
    c.parentAsk
      ? `${c.child} (${c.parentAsk.subject}): ${c.parentAsk.question}` +
        (c.parentAsk.key_points.length
          ? ` – ${t(lang, "nightly_good", { points: c.parentAsk.key_points.join("; ") })}`
          : "")
      : "";
  let n = 0;
  const fix = (c: ChildNight, named: boolean) =>
    c.practice.length
      ? (named ? `${c.child}: ` : "") + c.practice.map((p) => `${++n}. ${p.subject}: ${p.question}`).join(" ")
      : "";
  const extra: string[] = [];
  for (const c of kids) {
    if (c.countdown) extra.push(t(lang, "nightly_countdown", c.countdown));
    if (sunday && c.week?.answered) {
      extra.push(
        t(lang, "nightly_week", { child: c.child, right: c.week.right, answered: c.week.answered }) +
          (c.week.weak ? t(lang, "nightly_week_weak", { topic: c.week.weak }) : ""),
      );
    }
    if (sunday && c.miniTestReady) extra.push(t(lang, "nightly_minitest", { child: c.child }));
  }
  // No homework-help nudge here: the template must stay a plain account update (Meta's Utility category).
  const last = (extra.length ? one(extra.join(" ")) : t(lang, "nightly_no_notes")).slice(0, 900);
  if (kids.length >= 2 && kids.length <= TEMPLATE_CHILDREN_MAX) {
    // A line for each child; a child with nothing in that part says so.
    const none = (c: ChildNight) => t(lang, "nightly_none", { child: c.child });
    const asks = kids.map((c) => one(ask(c) || none(c)).slice(0, 700));
    const fixes = kids.map((c) => one(fix(c, true) || none(c)).slice(0, 700));
    return [one(p1), ...asks, ...fixes, last];
  }
  const p2 = kids.map(ask).filter(Boolean).join(" | ");
  const p3 = kids.filter((c) => c.practice.length).map((c) => fix(c, kids.length > 1)).join(" | ");
  return [one(p1).slice(0, 900), one(p2).slice(0, 900), one(p3).slice(0, 900), last];
}

/** The template for these parameters: nightly_practice, or nightly_practice_2 / _3 with a line per child. */
export function nightlyTemplateName(base: string, params: string[]): string {
  const kids = (params.length - 2) / 2;
  return kids >= 2 ? `${base}_${kids}` : base;
}

/** Changed from the Admin page (Prices, limits and switches). */
export function setQuestionsPerDay(v: number) {
  QUESTIONS_PER_DAY = v;
}
