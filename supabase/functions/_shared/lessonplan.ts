// Lesson planner: a ready-to-use plan for the chapter the teacher chooses, tested or not.
// - The class's own results (marks lost per topic, its mistakes, questions from its own papers, groups by score) come
//   straight from checked copies, with no AI call.
// - Teaching notes for a chapter (objectives, steps, usual mistakes, questions) are written once per board, standard,
//   subject and chapter, saved, and shared by every teacher after that, so a plan costs nothing after the first.
// - With no chapter chosen, the plan re-teaches the topics where the class lost the most marks.

import type { AIProvider } from "./ai.ts";
import { dayIST } from "./billing.ts";
import { type ClassRef, type PracticeStore, sameTopic, type Scope } from "./practice.ts";
import type { Board, Teacher } from "./types.ts";

export interface QRow {
  copy_id: string;
  student_id: string;
  roll_no: string;
  name: string | null;
  paper_id: string;
  paper_title: string | null;
  at: string;
  q: string;
  topic: string | null;
  question: string | null;
  points: string[];
  max: number;
  awarded: number;
  lost: string | null;
}

export interface FocusTopic {
  topic: string;
  lost_pct: number; // share of marks lost on this topic, 0-100
  students_lost: number;
  students: number;
  objectives: string[]; // the ideas students must be able to show
  /** "class": made by this class (with how many students); "usual": a mistake students commonly make. */
  mistakes: { text: string; students: number; source?: "class" | "usual" }[];
  example: { question: string; points: string[] } | null; // worked on the board
  check: string[]; // quick questions to ask the class
  minutes: number;
}

export interface LessonPlan {
  class_name: string;
  subject: string;
  date: string;
  /** Set when the teacher chose a chapter. */
  chapter?: string;
  /** One line on what the plan is based on, e.g. "Tested: the class scored 61% on this chapter". */
  status?: string;
  /** What to revise first (earlier topics, with the class's score where known). */
  recall?: string[];
  /** How to teach the chapter, step by step. */
  steps?: string[];
  activity?: string | null;
  /** What the groups are based on: "this chapter" or e.g. "Maths so far". */
  groups_basis?: string | null;
  based_on: { copies: number; papers: number; students: number };
  focus: FocusTopic[];
  strengths: { topic: string; score_pct: number }[];
  timing: { minutes: number; activity: string }[];
  groups: { support: string[]; on_track: string[]; extension: string[] };
  homework: string[];
  test_note: string | null;
  empty_reason: string | null;
}

/** Lesson planner for a tuition teacher: Teacher Pro plus the ₹99 add-on, or a free trial. */
export function lessonAccess(teacher: Teacher, now: Date): { allowed: boolean; reason?: string } {
  if (teacher.trial_until && new Date(teacher.trial_until) > now) return { allowed: true };
  const pro = teacher.plan === "pro" && (!teacher.plan_until || new Date(teacher.plan_until) > now);
  if (!pro) return { allowed: false, reason: "need_pro" };
  if (!teacher.lesson_planner_until || new Date(teacher.lesson_planner_until) <= now) {
    return { allowed: false, reason: "need_lesson_planner" };
  }
  return { allowed: true };
}

export const PERIOD_MINUTES = 40;
const FOCUS_TOPICS = 3;

const clean = (s: string) => s.replace(/\s*\((?:\d+(?:\.5)?|½)\s*(?:marks?)?\)\s*$/i, "").trim();
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sentence = (s: string) => {
  const t = s.trim().replace(/[.\s]+$/, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "2026-12-19" -> "Sat 19 Dec". */
export function shortDate(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return isNaN(d.getTime()) ? day : `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
const pct = (lost: number, max: number) => (max > 0 ? Math.round((lost / max) * 100) : 0);
const who = (r: { roll_no: string; name: string | null }) => (r.name ? `${r.roll_no} ${r.name}` : r.roll_no);

/** Builds the plan for one class and subject from its marked questions (newest first). */
export function buildLessonPlan(input: {
  className: string;
  subject: string;
  rows: QRow[];
  today: string;
  test?: { date: string; chapters: string[] } | null;
  minutes?: number;
}): LessonPlan {
  const minutes = input.minutes ?? PERIOD_MINUTES;
  const base: LessonPlan = {
    class_name: input.className,
    subject: input.subject,
    date: input.today,
    based_on: { copies: 0, papers: 0, students: 0 },
    focus: [],
    strengths: [],
    timing: [],
    groups: { support: [], on_track: [], extension: [] },
    homework: [],
    test_note: null,
    empty_reason: null,
  };
  const rows = input.rows.filter((r) => r.max > 0);
  if (!rows.length) {
    return {
      ...base,
      empty_reason: "No checked copies in this subject yet. Plans start after the first checked test.",
    };
  }
  const topicOf = (r: QRow) => r.topic?.trim() || r.paper_title?.trim() || `Question ${r.q}`;
  base.based_on = {
    copies: new Set(rows.map((r) => r.copy_id)).size,
    papers: new Set(rows.map((r) => r.paper_id)).size,
    students: new Set(rows.map((r) => r.student_id)).size,
  };

  // Per topic: marks lost, who lost them, and per question within the topic.
  interface T {
    topic: string;
    max: number;
    awarded: number;
    lostBy: Set<string>;
    students: Set<string>;
    questions: Map<string, { question: string; points: string[]; max: number; awarded: number; papers: Set<string> }>;
    mistakes: Map<string, { text: string; students: Set<string> }>;
  }
  const topics = new Map<string, T>();
  for (const r of rows) {
    const name = topicOf(r);
    const k = key(name);
    const t = topics.get(k) ?? {
      topic: name,
      max: 0,
      awarded: 0,
      lostBy: new Set(),
      students: new Set(),
      questions: new Map(),
      mistakes: new Map(),
    };
    t.max += r.max;
    t.awarded += Math.min(r.awarded, r.max);
    t.students.add(r.student_id);
    if (r.awarded < r.max) t.lostBy.add(r.student_id);
    if (r.question) {
      const qk = key(r.question);
      const q = t.questions.get(qk) ??
        {
          question: r.question.trim(),
          points: r.points.map(clean).filter(Boolean),
          max: 0,
          awarded: 0,
          papers: new Set(),
        };
      q.max += r.max;
      q.awarded += Math.min(r.awarded, r.max);
      q.papers.add(r.paper_id);
      t.questions.set(qk, q);
    }
    if (r.lost && r.awarded < r.max) {
      const mk = key(r.lost).split(" ").slice(0, 8).join(" ");
      const m = t.mistakes.get(mk) ?? { text: sentence(r.lost), students: new Set() };
      m.students.add(r.student_id);
      t.mistakes.set(mk, m);
    }
    topics.set(k, t);
  }

  const ranked = [...topics.values()]
    .map((t) => ({ t, lost: pct(t.max - t.awarded, t.max) }))
    .sort((a, b) => b.lost * b.t.lostBy.size - a.lost * a.t.lostBy.size);
  const focusRaw = ranked.filter((x) => x.lost >= 25 && x.t.lostBy.size >= 1).slice(0, FOCUS_TOPICS);
  base.strengths = ranked.filter((x) => x.lost <= 20 && x.t.students.size >= 2)
    .map((x) => ({ topic: x.t.topic, score_pct: 100 - x.lost })).slice(0, 4);

  if (!focusRaw.length) {
    return {
      ...base,
      empty_reason:
        "The class scored well on every topic checked so far: no topic needs re-teaching. Use the time to move on.",
    };
  }

  // Re-teaching time is shared by how much was lost (at most 18 minutes a topic); the rest of the period is warm-up,
  // practice in groups and the exit check.
  const teach = Math.min(Math.max(15, minutes - 15), 18 * focusRaw.length);
  const weight = focusRaw.reduce((n, x) => n + x.lost * x.t.lostBy.size, 0) || 1;
  const usedQuestions = new Set<string>();
  base.focus = focusRaw.map((x) => {
    const qs = [...x.t.questions.values()].sort((a, b) =>
      pct(b.max - b.awarded, b.max) - pct(a.max - a.awarded, a.max)
    );
    const worst = qs[0] ?? null;
    if (worst) usedQuestions.add(key(worst.question));
    const check = qs.slice(1, 3).map((q) => q.question);
    for (const c of check) usedQuestions.add(key(c));
    const mins = Math.max(5, Math.round((teach * x.lost * x.t.lostBy.size) / weight));
    return {
      topic: x.t.topic,
      lost_pct: x.lost,
      students_lost: x.t.lostBy.size,
      students: x.t.students.size,
      objectives: (worst?.points.length ? worst.points : [`explain ${x.t.topic} in their own words`]).slice(0, 4),
      mistakes: [...x.t.mistakes.values()].sort((a, b) => b.students.size - a.students.size).slice(0, 3)
        .map((m) => ({ text: m.text, students: m.students.size, source: "class" as const })),
      example: worst ? { question: worst.question, points: worst.points } : null,
      check: check.length
        ? check
        : [`Ask two students to explain ${x.t.topic} in their own words; the class adds what is missing.`],
      minutes: mins,
    };
  });
  // Keep the re-teaching minutes adding up to the time available.
  const sum = base.focus.reduce((n, f) => n + f.minutes, 0);
  if (sum !== teach) base.focus[0].minutes += teach - sum;

  base.timing = [
    {
      minutes: 5,
      activity: base.strengths.length
        ? `Warm-up: quick oral recall on ${base.strengths[0].topic}`
        : "Warm-up: quick oral recall of the last lesson",
    },
    ...base.focus.map((f, i) => ({ minutes: f.minutes, activity: `Re-teach ${i + 1}: ${f.topic}` })),
    { minutes: Math.max(5, minutes - 10 - teach), activity: "Practice in groups (see Groups)" },
    { minutes: 5, activity: "Exit check: one question per focus topic, answered in the student's own words" },
  ];

  // Groups by each student's score on the focus topics.
  const focusKeys = new Set(base.focus.map((f) => key(f.topic)));
  const per = new Map<string, { label: string; max: number; awarded: number }>();
  for (const r of rows) {
    if (!focusKeys.has(key(topicOf(r)))) continue;
    const s = per.get(r.student_id) ?? { label: who(r), max: 0, awarded: 0 };
    s.max += r.max;
    s.awarded += Math.min(r.awarded, r.max);
    per.set(r.student_id, s);
  }
  const byRoll = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  for (const s of per.values()) {
    const score = s.max ? (s.awarded / s.max) * 100 : 0;
    (score < 40 ? base.groups.support : score <= 75 ? base.groups.on_track : base.groups.extension).push(s.label);
  }
  base.groups.support.sort(byRoll);
  base.groups.on_track.sort(byRoll);
  base.groups.extension.sort(byRoll);

  // Homework: questions from the class's own papers on the focus topics that were not used in class.
  for (const f of base.focus) {
    const t = topics.get(key(f.topic))!;
    const spare = [...t.questions.values()].find((q) => !usedQuestions.has(key(q.question)));
    if (spare) {
      usedQuestions.add(key(spare.question));
      base.homework.push(spare.question);
    } else if (f.example) {
      base.homework.push(`Answer again, in your own words: ${f.example.question}`);
    }
  }
  base.homework = base.homework.slice(0, 3);

  if (input.test) {
    const left = input.test.chapters.filter((c) => !base.focus.some((f) => key(f.topic) === key(c)));
    base.test_note =
      `Test on ${shortDate(input.test.date)}${
        input.test.chapters.length ? ` (${input.test.chapters.join(", ")})` : ""
      }.` +
      (left.length ? ` Also revise: ${left.join(", ")}.` : "");
  }
  return base;
}

/** Checked copies from this many days back feed a plan (a term's worth). */
export const LESSON_LOOKBACK_DAYS = 120;

export interface LessonOptions {
  /** The chapter the teacher will teach; empty = re-teach the topics where the class lost the most marks. */
  chapter?: string | null;
  /** Teaching notes for the chapter (written once per chapter and shared). */
  outline?: LessonOutline | null;
  minutes?: number;
}

/** Loads a class's marked questions and its next logged test in one subject, then builds the plan. */
export async function lessonForClass(
  store: PracticeStore,
  c: ClassRef,
  subject: string,
  className: string,
  subjectLabel: string,
  now: Date,
  opts: LessonOptions = {},
): Promise<LessonPlan> {
  const today = dayIST(now);
  const since = new Date(now.getTime() - LESSON_LOOKBACK_DAYS * 864e5).toISOString();
  const rows = await store.classRows(c, subject, since);
  const scope: Scope = c.division_id
    ? { division_id: c.division_id }
    : { teacher_id: c.teacher_id, standard: c.standard == null ? null : String(c.standard) };
  const tests = (await store.listTests(scope, today)).filter((x) => x.subject_key === subject);
  const next = tests.sort((a, b) => a.test_on.localeCompare(b.test_on))[0];
  const test = next ? { date: next.test_on, chapters: next.chapters ?? [] } : null;
  const minutes = clampMinutes(opts.minutes);
  const chapter = opts.chapter?.trim();
  if (chapter) {
    return buildChapterPlan({
      className,
      subject: subjectLabel,
      chapter,
      rows,
      today,
      test,
      minutes,
      outline: opts.outline ?? null,
    });
  }
  return buildLessonPlan({ className, subject: subjectLabel, rows, today, test, minutes });
}

export function clampMinutes(m: unknown): number {
  const n = Math.round(Number(m));
  return Number.isFinite(n) && n >= 25 && n <= 60 ? n : PERIOD_MINUTES;
}

/** Topics of a subject the class has been tested on, with its score, for the chapter picker. */
export async function testedTopics(
  store: PracticeStore,
  c: ClassRef,
  subject: string,
  now: Date,
): Promise<{ topic: string; score_pct: number; copies: number }[]> {
  const since = new Date(now.getTime() - LESSON_LOOKBACK_DAYS * 864e5).toISOString();
  const rows = (await store.classRows(c, subject, since)).filter((r) => r.max > 0);
  const by = new Map<string, { topic: string; max: number; awarded: number; copies: Set<string> }>();
  for (const r of rows) {
    const name = topicName(r);
    const t = by.get(key(name)) ?? { topic: name, max: 0, awarded: 0, copies: new Set<string>() };
    t.max += r.max;
    t.awarded += Math.min(r.awarded, r.max);
    t.copies.add(r.copy_id);
    by.set(key(name), t);
  }
  return [...by.values()].map((t) => ({
    topic: t.topic,
    score_pct: t.max ? Math.round((t.awarded / t.max) * 100) : 0,
    copies: t.copies.size,
  })).sort((a, b) => a.score_pct - b.score_pct);
}

/** Two short sentences say the same thing when most of the longer words of one appear in the other. */
export function similar(a: string, b: string): boolean {
  if (sameTopic(a, b)) return true;
  const stem = (w: string) => w.replace(/(ing|ed|ly|es|s)$/, "");
  const words = (x: string) =>
    new Set(key(x).split(" ").filter((w) => w.length >= 4).map(stem).filter((w) => w.length >= 3));
  const x = words(a);
  const y = words(b);
  const small = x.size <= y.size ? x : y;
  const big = small === x ? y : x;
  if (!small.size) return false;
  let hit = 0;
  for (const w of small) if (big.has(w) || [...big].some((v) => v.startsWith(w) || w.startsWith(v))) hit++;
  return hit / small.size >= 0.5;
}

const topicName = (r: QRow) => r.topic?.trim() || r.paper_title?.trim() || `Question ${r.q}`;

// ---------- a chapter the teacher chose ----------

/** Teaching notes for one chapter, written once and shared by every teacher who plans it. */
export interface LessonOutline {
  objectives: string[];
  prerequisites: string[];
  steps: string[];
  example: { question: string; points: string[] } | null;
  misconceptions: string[];
  check: string[];
  activity: string;
  homework: string[];
}

export type OutlineFn = (
  board: Board | null,
  standard: string,
  subject: string,
  chapter: string,
) => Promise<LessonOutline | null>;

export interface OutlineCache {
  cachedOutline(board: Board | null, standard: string, subject: string, chapter: string): Promise<LessonOutline | null>;
  saveOutline(board: Board | null, standard: string, subject: string, chapter: string, o: LessonOutline): Promise<void>;
}

const strs = (v: unknown, n: number, len = 220) =>
  (Array.isArray(v) ? v : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, len)).filter(Boolean)
    .slice(0, n);

/** Keeps only well-formed, short fields. Exported for tests. */
export function cleanOutline(raw: unknown): LessonOutline {
  const r = (raw ?? {}) as Record<string, unknown>;
  const ex = (r.example ?? null) as { question?: unknown; points?: unknown } | null;
  const q = ex ? String(ex.question ?? "").trim().slice(0, 600) : "";
  return {
    objectives: strs(r.objectives, 4),
    prerequisites: strs(r.prerequisites, 3, 60),
    steps: strs(r.steps, 6, 300),
    example: q ? { question: q, points: strs(ex!.points, 5) } : null,
    misconceptions: strs(r.misconceptions, 4),
    check: strs(r.check, 4, 300),
    activity: String(r.activity ?? "").replace(/\s+/g, " ").trim().slice(0, 400),
    homework: strs(r.homework, 3, 300),
  };
}

const LANGUAGE_SUBJECTS = /^(english|hindi|marathi|sanskrit|urdu|gujarati)$/i;

export async function writeOutline(
  ai: AIProvider,
  board: Board | null,
  standard: string,
  subject: string,
  chapter: string,
): Promise<LessonOutline> {
  const boardName = board === "STATE" || !board ? "Maharashtra State Board" : board;
  const std = /^\d+$/.test(standard) ? `Std ${standard}` : standard;
  const lang = LANGUAGE_SUBJECTS.test(subject)
    ? ` Write the example, questions and homework in ${subject}; everything else in simple English.`
    : " Write in simple English.";
  const raw = await ai.json<unknown>({
    role: "write",
    purpose: "lesson_outline",
    system:
      `You are an experienced ${boardName} teacher of ${std} ${subject}. You write short, practical notes another teacher can use straight away in one class period. Stay within the ${boardName} ${std} syllabus. Be accurate: a teacher will teach from these notes.${lang}`,
    prompt: `Chapter or topic: "${chapter}".
Return JSON {
 "objectives": [3 or 4 things a student should be able to do by the end, each starting with a verb, at most 15 words],
 "prerequisites": [2 or 3 earlier topics or skills students need first, short names],
 "steps": [4 or 5 teaching steps in order, one sentence each, concrete: what to say, show or draw],
 "example": {"question": "one board example at the level of this chapter", "points": ["the steps or ideas a good answer shows, with marks like (1)"]},
 "misconceptions": [3 mistakes students usually make in this chapter],
 "check": [3 short questions to ask the class during the period],
 "activity": "one 8 to 10 minute activity for pairs or groups that needs only the board and notebooks",
 "homework": [3 short homework questions]
}`,
    temperature: 0.2,
  });
  return cleanOutline(raw);
}

/** Cached outline, or write it once and save it. Never throws: a plan without notes is still useful. */
export function outlineFn(ai: AIProvider, cache: OutlineCache): OutlineFn {
  return async (board, standard, subject, chapter) => {
    const ch = chapter.trim().slice(0, 80);
    if (!ch) return null;
    try {
      const hit = await cache.cachedOutline(board, standard, subject, ch);
      if (hit) return hit;
      const o = await writeOutline(ai, board, standard, subject, ch);
      if (o.objectives.length || o.steps.length) await cache.saveOutline(board, standard, subject, ch, o);
      return o;
    } catch (e) {
      console.error("lesson outline", e);
      return null;
    }
  };
}

/** A plan for the chapter the teacher chose. Uses the class's results on that chapter when it has been tested,
 *  the class's scores on earlier topics for the warm-up and groups, and the shared notes for teaching it. */
export function buildChapterPlan(input: {
  className: string;
  subject: string;
  chapter: string;
  rows: QRow[];
  today: string;
  test?: { date: string; chapters: string[] } | null;
  minutes?: number;
  outline: LessonOutline | null;
}): LessonPlan {
  const minutes = input.minutes ?? PERIOD_MINUTES;
  const o = input.outline;
  const chapter = input.chapter.trim();
  const rows = input.rows.filter((r) => r.max > 0);
  const onChapter = (r: QRow) =>
    sameTopic(topicName(r), chapter) || (!!r.paper_title && sameTopic(r.paper_title, chapter));
  const chRows = rows.filter(onChapter);
  const tested = chRows.length > 0;

  // Scores per topic for the whole subject (warm-up and strengths).
  const byTopic = new Map<
    string,
    { topic: string; max: number; awarded: number; low: Set<string>; all: Set<string> }
  >();
  const perStudent = new Map<string, Map<string, { max: number; awarded: number }>>();
  for (const r of rows) {
    const name = topicName(r);
    const t = byTopic.get(key(name)) ?? { topic: name, max: 0, awarded: 0, low: new Set(), all: new Set() };
    t.max += r.max;
    t.awarded += Math.min(r.awarded, r.max);
    t.all.add(r.student_id);
    byTopic.set(key(name), t);
    const st = perStudent.get(r.student_id) ?? new Map();
    const v = st.get(key(name)) ?? { max: 0, awarded: 0 };
    v.max += r.max;
    v.awarded += Math.min(r.awarded, r.max);
    st.set(key(name), v);
    perStudent.set(r.student_id, st);
  }
  for (const [sid, m] of perStudent) {
    for (const [k, v] of m) if (v.max && v.awarded / v.max < 0.4) byTopic.get(k)!.low.add(sid);
  }
  const score = (t: { max: number; awarded: number }) => (t.max ? Math.round((t.awarded / t.max) * 100) : 0);

  // Warm-up: the earlier topics this chapter needs, with the class's score where it has one.
  const recall: string[] = [];
  for (const pre of o?.prerequisites ?? []) {
    if (sameTopic(pre, chapter)) continue;
    const hit = [...byTopic.values()].find((t) => sameTopic(t.topic, pre) && !sameTopic(t.topic, chapter));
    recall.push(
      hit ? `${pre}: the class scored ${score(hit)}%${hit.low.size ? `, ${hit.low.size} below 40%` : ""}` : pre,
    );
  }
  if (!recall.length) {
    const weak = [...byTopic.values()].filter((t) => !sameTopic(t.topic, chapter) && score(t) < 60)
      .sort((a, b) => score(a) - score(b)).slice(0, 2);
    for (const t of weak) recall.push(`${t.topic}: the class scored ${score(t)}%`);
  }

  // The chapter's own results, if it has been tested.
  const qs = new Map<string, { question: string; points: string[]; max: number; awarded: number }>();
  const mistakes = new Map<string, { text: string; students: Set<string> }>();
  const lostBy = new Set<string>();
  const chStudents = new Set<string>();
  let chMax = 0;
  let chAwarded = 0;
  for (const r of chRows) {
    chMax += r.max;
    chAwarded += Math.min(r.awarded, r.max);
    chStudents.add(r.student_id);
    if (r.awarded < r.max) lostBy.add(r.student_id);
    if (r.question) {
      const q = qs.get(key(r.question)) ??
        { question: r.question.trim(), points: r.points.map(clean).filter(Boolean), max: 0, awarded: 0 };
      q.max += r.max;
      q.awarded += Math.min(r.awarded, r.max);
      qs.set(key(r.question), q);
    }
    if (r.lost && r.awarded < r.max) {
      const mk = key(r.lost).split(" ").slice(0, 8).join(" ");
      const m = mistakes.get(mk) ?? { text: sentence(r.lost), students: new Set() };
      m.students.add(r.student_id);
      mistakes.set(mk, m);
    }
  }
  const own = [...qs.values()].sort((a, b) => pct(b.max - b.awarded, b.max) - pct(a.max - a.awarded, a.max));
  const worst = own[0] ?? null;
  const used = new Set<string>();
  if (worst) used.add(key(worst.question));

  // Goals come from the chapter notes; the class's marking points show up under the board example instead.
  const objectives: string[] = [];
  for (const x of o?.objectives.length ? o.objectives : worst?.points ?? []) {
    if (objectives.length < 5 && !objectives.some((y) => key(y) === key(x))) objectives.push(x);
  }
  if (!objectives.length) objectives.push(`Explain ${chapter} in their own words, with an example`);

  const classMistakes = [...mistakes.values()].sort((a, b) => b.students.size - a.students.size).slice(0, 3)
    .map((m) => ({ text: m.text, students: m.students.size, source: "class" as const }));
  const usual = (o?.misconceptions ?? []).filter((x) => !classMistakes.some((m) => similar(m.text, x)))
    .slice(0, Math.max(1, 4 - classMistakes.length)).map((text) => ({ text, students: 0, source: "usual" as const }));

  const check: string[] = [];
  for (const q of own.slice(1)) {
    if (check.length < 2) {
      check.push(q.question);
      used.add(key(q.question));
    }
  }
  for (const x of o?.check ?? []) if (check.length < 3 && !check.some((y) => key(y) === key(x))) check.push(x);
  if (!check.length) {
    check.push(`Ask two students to explain ${chapter} in their own words; the class adds what is missing.`);
  }

  const homework: string[] = [];
  for (const q of own) {
    if (homework.length < 2 && !used.has(key(q.question))) {
      homework.push(q.question);
      used.add(key(q.question));
    }
  }
  for (const x of o?.homework ?? []) {
    if (homework.length < 3 && !homework.some((y) => key(y) === key(x))) homework.push(x);
  }

  // Groups: by this chapter's results, else by the subject so far.
  const groups = { support: [] as string[], on_track: [] as string[], extension: [] as string[] };
  const basisRows = tested ? chRows : rows;
  const per = new Map<string, { label: string; max: number; awarded: number }>();
  for (const r of basisRows) {
    const g = per.get(r.student_id) ?? { label: who(r), max: 0, awarded: 0 };
    g.max += r.max;
    g.awarded += Math.min(r.awarded, r.max);
    per.set(r.student_id, g);
  }
  for (const g of per.values()) {
    const sc = g.max ? (g.awarded / g.max) * 100 : 0;
    (sc < 40 ? groups.support : sc <= 75 ? groups.on_track : groups.extension).push(g.label);
  }
  const byRoll = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  groups.support.sort(byRoll);
  groups.on_track.sort(byRoll);
  groups.extension.sort(byRoll);

  // A 40-minute period: warm-up, teach, work through the board example, practise, exit check.
  const teach = Math.max(10, Math.round(minutes * 0.35));
  const practise = Math.max(5, minutes - 5 - teach - 5 - 5);
  const timing = [
    {
      minutes: 5,
      activity: recall.length
        ? `Warm-up: quick oral recall of ${recall.map((x) => x.split(":")[0]).join(", ")}`
        : "Warm-up: quick oral recall of the last lesson",
    },
    { minutes: teach, activity: `Teach: ${chapter} (steps below)` },
    { minutes: 5, activity: "Work through the board example together" },
    {
      minutes: practise,
      activity: o?.activity ? "Activity in pairs or groups (below)" : "Practice in groups (see Groups)",
    },
    { minutes: 5, activity: "Exit check: two questions from “Ask the class”, answered in the student's own words" },
  ];

  const inTest = input.test && input.test.chapters.some((c) => sameTopic(c, chapter));
  const test_note = input.test
    ? inTest
      ? `${chapter} is in the test on ${shortDate(input.test.date)}.`
      : `Next test on ${shortDate(input.test.date)}${
        input.test.chapters.length ? ` (${input.test.chapters.join(", ")})` : ""
      }.`
    : null;

  const chScore = chMax ? Math.round((chAwarded / chMax) * 100) : 0;
  const copies = new Set(chRows.map((r) => r.copy_id)).size;
  const status = tested
    ? `Tested: the class scored ${chScore}% on ${chapter} (${copies} checked ${copies === 1 ? "copy" : "copies"}).`
    : rows.length
    ? `Not tested yet. The warm-up and groups use the class's ${input.subject} results so far.`
    : `Not tested yet, and no checked copies in ${input.subject} yet: the plan uses the chapter's teaching notes.`;

  return {
    class_name: input.className,
    subject: input.subject,
    date: input.today,
    chapter,
    status,
    recall,
    steps: o?.steps.length ? o.steps : [
      `Start from what the class already knows and link it to ${chapter}.`,
      "Explain the main idea with one simple example on the board.",
      "Work through the board example step by step, asking the class for each step.",
      "Let students try a similar question in pairs, then discuss the answers.",
    ],
    activity: o?.activity || null,
    groups_basis: tested ? "this chapter" : rows.length ? `${input.subject} so far` : null,
    based_on: {
      copies: new Set((tested ? chRows : rows).map((r) => r.copy_id)).size,
      papers: new Set((tested ? chRows : rows).map((r) => r.paper_id)).size,
      students: new Set((tested ? chRows : rows).map((r) => r.student_id)).size,
    },
    focus: [{
      topic: chapter,
      lost_pct: tested ? 100 - chScore : 0,
      students_lost: lostBy.size,
      students: chStudents.size,
      objectives,
      mistakes: [...classMistakes, ...usual],
      example: worst ? { question: worst.question, points: worst.points } : o?.example ?? null,
      check,
      minutes: teach,
    }],
    strengths: [],
    timing,
    groups,
    homework,
    test_note,
    empty_reason: null,
  };
}
