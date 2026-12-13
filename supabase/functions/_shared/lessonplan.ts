// Ready-to-use lesson plans from a class's own results (Teaching kit). Built with no AI call, so each plan costs ₹0:
// the focus topics, the class's own mistakes, questions from the class's own papers and the marking points come
// straight from checked copies.

import { dayIST } from "./billing.ts";
import type { ClassRef, PracticeStore, Scope } from "./practice.ts";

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
  mistakes: { text: string; students: number }[];
  example: { question: string; points: string[] } | null; // worked on the board
  check: string[]; // quick questions to ask the class
  minutes: number;
}

export interface LessonPlan {
  class_name: string;
  subject: string;
  date: string;
  based_on: { copies: number; papers: number; students: number };
  focus: FocusTopic[];
  strengths: { topic: string; score_pct: number }[];
  timing: { minutes: number; activity: string }[];
  groups: { support: string[]; on_track: string[]; extension: string[] };
  homework: string[];
  test_note: string | null;
  empty_reason: string | null;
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
        .map((m) => ({ text: m.text, students: m.students.size })),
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

/** Loads a class's marked questions and its next logged test in one subject, then builds the plan. */
export async function lessonForClass(
  store: PracticeStore,
  c: ClassRef,
  subject: string,
  className: string,
  subjectLabel: string,
  now: Date,
): Promise<LessonPlan> {
  const today = dayIST(now);
  const since = new Date(now.getTime() - LESSON_LOOKBACK_DAYS * 864e5).toISOString();
  const rows = await store.classRows(c, subject, since);
  const scope: Scope = c.division_id
    ? { division_id: c.division_id }
    : { teacher_id: c.teacher_id, standard: c.standard == null ? null : String(c.standard) };
  const tests = (await store.listTests(scope, today)).filter((x) => x.subject_key === subject);
  const next = tests.sort((a, b) => a.test_on.localeCompare(b.test_on))[0];
  return buildLessonPlan({
    className,
    subject: subjectLabel,
    rows,
    today,
    test: next ? { date: next.test_on, chapters: next.chapters ?? [] } : null,
  });
}
