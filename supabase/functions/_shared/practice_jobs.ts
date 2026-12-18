// Background jobs for the value-between-tests features (see practice.ts).

import { dayIST } from "./billing.ts";
import { t } from "./i18n.ts";
import type { JobDeps } from "./jobs.ts";
import { answerKey, generateQuestions } from "./papermaker.ts";
import type { Copy, Paper } from "./repo.ts";
import {
  addDays,
  afterAnswer,
  type BankKey,
  type BankQuestion,
  checkAnswers,
  type ChildNight,
  chooseTopic,
  COUNTDOWN_DAYS,
  countdownDate,
  countdownTopic,
  hasContent,
  type Level,
  MINI_TEST_MARKS,
  type MiniQuestion,
  miniTestSpecFor,
  type NightlyAsk,
  nightlyParams,
  nightlyTemplateName,
  nightlyText,
  paperLanguage,
  pickSubjects,
  planSubjects,
  practiceLang,
  sameTopic,
  type Scope,
  subjectLabel,
  syncRotation,
  topicKey,
  topicLevel,
  weekdayIST,
  weekNumbers,
  weekStartIST,
  writeNightly,
} from "./practice.ts";
import { type Lang, type MarkingResult, type SchemeItem, type Student, SUBJECTS } from "./types.ts";

const nowOf = (deps: JobDeps) => (deps.now ?? (() => new Date()))();
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const childName = (s: Student) => s.display_name ?? `Roll ${s.roll_no}`;
/** The bank shelf for a student: board, standard, subject, language and kind. */
function bankKey(student: Student, subject: string, lang: string, kind: BankKey["kind"]): BankKey {
  return {
    board: student.board ?? null,
    standard: student.standard_label ?? String(student.standard ?? ""),
    subject_key: subject,
    lang,
    kind,
  };
}

/** True when a question contains the student's first name (such a question is never shared). */
export function mentionsName(text: string, s: Student): boolean {
  const first = (s.display_name ?? "").trim().split(/\s+/)[0];
  if (!first || first.length < 3) return false;
  return new RegExp(`(^|[^\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "iu").test(text);
}

/** Bank problems must never stop tonight's message: log and carry on. */
async function bankSafe<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch (e) {
    console.error("question bank", e);
    return null;
  }
}

const BOARD: Record<string, string> = { STATE: "Maharashtra State Board", CBSE: "CBSE", ICSE: "ICSE" };

function levelOf(s: Student): string {
  if (s.track === "degree") return s.standard_label ?? "college";
  return [s.standard ? `Std ${s.standard}` : "", s.board ? BOARD[s.board] : ""].filter(Boolean).join(", ") ||
    "school";
}

type Lookup = Pick<JobDeps, "repo" | "accounts">;

/** Subjects of the student's level: the school subjects, or the course subjects of a degree class. */
async function levelSubjects(s: Student, deps: Lookup): Promise<string[]> {
  if (s.track !== "degree") return [...SUBJECTS];
  const d = s.division_id ? await deps.accounts.getDivision(s.division_id) : null;
  return d ? await deps.accounts.courseSubjects(d.institution_id, d.standard_label) : [];
}

/** The plan's subjects for this child (see practice.planSubjects). */
export async function coveredSubjects(parentId: string, s: Student, plan: string, deps: Lookup): Promise<string[]> {
  const link = (await deps.repo.getParentLinks(parentId)).find((l) => l.student.id === s.id);
  const chosen = s.track === "degree" ? link?.course_subjects ?? [] : link?.subjects ?? [];
  return planSubjects(plan, s.track === "degree" ? "degree" : "school", chosen, await levelSubjects(s, deps));
}

// ---------- 9 pm ----------

/** Cron, 9 pm IST: one job per parent on a paid plan who has not switched the message off. */
export async function jobNightlyFanout(deps: JobDeps) {
  if (!deps.practice) return;
  const now = nowOf(deps);
  const byParent = new Map<string, { wa_id: string; lang: Lang; students: { student_id: string; plan: string }[] }>();
  for (const r of await deps.practice.targets()) {
    const g = byParent.get(r.parent_id) ?? { wa_id: r.wa_id, lang: r.report_lang, students: [] };
    g.students.push({ student_id: r.student_id, plan: r.plan });
    byParent.set(r.parent_id, g);
  }
  for (const [parent_id, g] of byParent) {
    await deps.repo.enqueue("nightly_parent", { parent_id, ...g, day: dayIST(now) });
  }
}

export async function jobNightlyParent(p: Record<string, unknown>, deps: JobDeps) {
  const store = deps.practice;
  if (!store) return;
  const now = nowOf(deps);
  const today = String(p.day ?? dayIST(now));
  const parentId = String(p.parent_id);
  const wa = String(p.wa_id);
  const lang = (p.lang ?? "en") as Lang;
  const sunday = weekdayIST(now) === 0;

  // Already made today (a retry): send the saved message again if it did not go out.
  const existing = await store.getSet(parentId, today);
  if (existing?.delivered) return;
  if (existing?.body) return await deliver(existing.id, existing.body, null, wa, lang, sunday, deps);

  const children: ChildNight[] = [];
  const itemIds: string[] = [];
  for (const { student_id, plan } of (p.students ?? []) as { student_id: string; plan: string }[]) {
    const student = await deps.repo.getStudentById(student_id);
    if (!student) continue;
    const night = await planChild(parentId, student, plan, today, now, lang, sunday, deps);
    if (!night) continue;
    children.push(night.child);
    itemIds.push(...night.itemIds);
  }
  if (!children.some(hasContent)) return;
  const body = nightlyText(lang, children, sunday);
  const set = await store.createSet({ parent_id: parentId, sent_on: today, item_ids: itemIds, body });
  await deliver(set.id, body, nightlyParams(lang, children, sunday), wa, lang, sunday, deps);
}

async function deliver(
  setId: string,
  body: string,
  params: string[] | null,
  wa: string,
  lang: Lang,
  sunday: boolean,
  deps: JobDeps,
) {
  const template = sunday ? deps.templates?.nightlySunday ?? deps.templates?.nightly : deps.templates?.nightly;
  try {
    if (template && params) {
      await deps.sender.send({
        kind: "template",
        to: wa,
        name: nightlyTemplateName(template, params),
        lang: ["en", "mr", "hi"].includes(lang) ? lang : "en",
        params,
        body,
      });
    } else {
      // Free-form text only reaches parents who wrote to us in the last 24 hours (until templates are approved).
      await deps.sender.send({ kind: "text", to: wa, body });
    }
    await deps.practice!.updateSet(setId, { delivered: true });
  } catch (e) {
    // Not retried: a failed send would fail again (e.g. outside the 24-hour window without a template).
    console.error("nightly send failed", setId, e instanceof Error ? e.message : e);
  }
}

async function planChild(
  parentId: string,
  student: Student,
  plan: string,
  today: string,
  now: Date,
  lang: Lang,
  sunday: boolean,
  deps: JobDeps,
): Promise<{ child: ChildNight; itemIds: string[] } | null> {
  const store = deps.practice!;
  const subjects = await coveredSubjects(parentId, student, plan, deps);
  if (!subjects.length) return null;
  const canon = (k: string) => subjects.find((s) => eq(s, k)) ?? null;

  const taught = (await store.taught(student.id))
    .map((x) => ({ ...x, subject_key: canon(x.subject_key) ?? "" }))
    .filter((x) => x.subject_key);
  const available = new Set(taught.map((x) => x.subject_key));
  const tests = (await store.testsFor(student.id, addDays(today, 1), addDays(today, COUNTDOWN_DAYS)))
    .map((x) => ({ ...x, subject_key: canon(x.subject_key) ?? "" }))
    .filter((x) => x.subject_key);
  for (const x of tests) available.add(x.subject_key); // a test's chapters are taught by then

  const state = (await store.getState(student.id)) ??
    { student_id: student.id, rotation: subjects, pointer: 0, parent_turn: 0 };
  const rotation = syncRotation(state.rotation, subjects);
  const pick = pickSubjects(rotation, state.pointer, available, tests.slice(0, 2).map((x) => x.subject_key));

  const due = await store.dueItems(student.id, today);
  const mistakes = await store.mistakes(student.id, new Date(now.getTime() - 120 * 864e5).toISOString());
  const practisedAt = new Map<string, string>();
  for (const i of await store.answeredSince(student.id, new Date(now.getTime() - 14 * 864e5).toISOString())) {
    if (i.last_asked_on) practisedAt.set(i.topic.toLowerCase(), i.last_asked_on);
  }

  // One question per subject: a missed question that is due again, else a new one on the weakest taught topic.
  // New questions come from the shared bank (an unseen one at the student's level on that topic); only when the bank
  // has none, or the student made a fresh mistake on the topic, are new ones written, and those go into the bank too.
  const answered60 = await store.answeredSince(student.id, new Date(now.getTime() - 60 * 864e5).toISOString());
  const fresh14 = new Date(now.getTime() - 14 * 864e5).toISOString();
  type Slot = {
    subject_key: string;
    topic: string;
    repeatId?: string;
    question?: string;
    bank?: BankQuestion;
    level?: Level;
  };
  const slots: Slot[] = [];
  const asks: NightlyAsk[] = [];
  for (const subject of pick.subjects) {
    const test = tests.find((x) => x.subject_key === subject);
    const repeat = test ? undefined : due.find((i) => eq(i.subject_key, subject));
    if (repeat) {
      slots.push({ subject_key: subject, topic: repeat.topic, repeatId: repeat.id, question: repeat.question });
      continue;
    }
    const subjectTopics = taught.filter((x) => x.subject_key === subject);
    const weak = chooseTopic(subject, subjectTopics, mistakes, practisedAt, today);
    const topic = test ? countdownTopic(test, today, weak) : weak;
    if (!topic) continue;
    const level = topicLevel(topic, mistakes, answered60);
    const recent = mistakes.filter((m) =>
      m.lost && m.topic && eq(m.subject_key ?? "", subject) && sameTopic(m.topic, topic) && m.at >= fresh14
    ).map((m) => m.lost!).slice(0, 3);
    if (!recent.length) {
      const hit = (await bankSafe(() =>
        store.bankPick(bankKey(student, subject, practiceLang(subject), "practice"), topic, level, student.id, 1)
      ))?.[0];
      if (hit) {
        slots.push({ subject_key: subject, topic, bank: hit, level });
        continue;
      }
    }
    slots.push({ subject_key: subject, topic, level });
    asks.push({
      subject_key: subject,
      subject: subjectLabel("en", subject),
      topic,
      language: practiceLang(subject),
      mistakes: recent,
      // A question aimed at this student's own fresh mistake is written alone; otherwise a few at once, for others.
      count: recent.length ? 1 : 3,
      level,
    });
  }

  // The parent's question: one of today's subjects, a different one each day; from the bank when it has one.
  const parentSlot = slots.length ? slots[state.parent_turn % slots.length] : null;
  const parentBank = parentSlot
    ? (await bankSafe(() =>
      store.bankPick(bankKey(student, parentSlot.subject_key, lang, "parent"), parentSlot.topic, 2, student.id, 1)
    ))?.[0] ?? null
    : null;
  const written = await writeNightly(deps.ai, {
    child: childName(student),
    level: levelOf(student),
    asks,
    parentAsk: parentSlot && !parentBank
      ? {
        subject_key: parentSlot.subject_key,
        subject: subjectLabel(lang, parentSlot.subject_key),
        topic: parentSlot.topic,
        language: lang,
        mistakes: [],
      }
      : null,
    parentLang: lang,
  });

  // Save what was written to the bank (never a question that names the student).
  const named = (q: string) => mentionsName(q, student);
  const savedPractice = new Map<string, BankQuestion[]>();
  for (const s of slots.filter((x) => !x.repeatId && !x.bank)) {
    const mine = written.practice.filter((w) => eq(w.subject_key, s.subject_key) && !named(w.question));
    const saved = await bankSafe(() =>
      store.bankAdd(mine.map((w) => ({
        ...bankKey(student, s.subject_key, practiceLang(s.subject_key), "practice"),
        topic: s.topic,
        topic_key: topicKey(s.topic),
        level: s.level ?? 2,
        question: w.question,
        key_points: w.key_points,
        shows: null,
        marks: null,
        qtype: null,
      })))
    );
    savedPractice.set(s.subject_key, saved ?? []);
  }
  let parentQ: { question: string; key_points: string[]; shows: string; bank_id: string | null } | null = parentBank
    ? {
      question: parentBank.question,
      key_points: parentBank.key_points,
      shows: parentBank.shows ?? "",
      bank_id: parentBank.id,
    }
    : null;
  if (!parentQ && written.parent && parentSlot) {
    const saved = named(written.parent.question) ? null : (await bankSafe(() =>
      store.bankAdd([{
        ...bankKey(student, parentSlot.subject_key, lang, "parent"),
        topic: parentSlot.topic,
        topic_key: topicKey(parentSlot.topic),
        level: 2,
        question: written.parent!.question,
        key_points: written.parent!.key_points,
        shows: written.parent!.shows || null,
        marks: null,
        qtype: null,
      }])
    ))?.[0];
    parentQ = { ...written.parent, bank_id: saved?.id ?? null };
  }

  const fresh = await store.createItems([
    ...slots.filter((s) => !s.repeatId).map((s) => {
      const w = s.bank ? { question: s.bank.question, key_points: s.bank.key_points, bank_id: s.bank.id } : (() => {
        const first = written.practice.find((x) => eq(x.subject_key, s.subject_key));
        if (!first) return null;
        const saved = savedPractice.get(s.subject_key)?.find((b) => b.question === first.question);
        return { question: first.question, key_points: first.key_points, bank_id: saved?.id ?? null };
      })();
      return w
        ? {
          student_id: student.id,
          kind: "practice" as const,
          subject_key: s.subject_key,
          topic: s.topic,
          question: w.question,
          key_points: w.key_points,
          lang: practiceLang(s.subject_key),
          last_asked_on: today,
          bank_id: w.bank_id,
        }
        : null;
    }).filter((x): x is NonNullable<typeof x> => Boolean(x)),
    ...(parentQ && parentSlot
      ? [{
        student_id: student.id,
        kind: "parent" as const,
        subject_key: parentSlot.subject_key,
        topic: parentSlot.topic,
        question: parentQ.question,
        key_points: parentQ.key_points,
        lang,
        last_asked_on: today,
        bank_id: parentQ.bank_id,
      }]
      : []),
  ]);
  await bankSafe(() => store.bankUsed(fresh.map((i) => i.bank_id).filter((x): x is string => Boolean(x))));
  const practice: ChildNight["practice"] = [];
  const itemIds: string[] = [];
  for (const s of slots) {
    if (s.repeatId) {
      // Asked again tonight; it stays a repeat until answered, and waits for its subject's next turn.
      await store.updateItem(s.repeatId, { last_asked_on: today, due_on: addDays(today, 1) });
      practice.push({ subject: subjectLabel(lang, s.subject_key), topic: s.topic, question: s.question! });
      itemIds.push(s.repeatId);
      continue;
    }
    const item = fresh.find((i) => i.kind === "practice" && i.subject_key === s.subject_key);
    if (!item) continue;
    practice.push({ subject: subjectLabel(lang, s.subject_key), topic: s.topic, question: item.question });
    itemIds.push(item.id);
  }

  await store.saveState({
    student_id: student.id,
    rotation,
    pointer: pick.pointer,
    parent_turn: state.parent_turn + (parentSlot ? 1 : 0),
  });

  const test = tests[0];
  const last = (await deps.accounts.recentResults(student.id, 1))[0];
  const checkedToday = Boolean(last && dayIST(new Date(last.created_at)) === today);
  return {
    child: {
      child: childName(student),
      parentAsk: parentQ && parentSlot
        ? {
          subject: subjectLabel(lang, parentSlot.subject_key),
          question: parentQ.question,
          key_points: parentQ.key_points,
          shows: parentQ.shows,
        }
        : null,
      practice,
      countdown: test
        ? {
          subject: subjectLabel(lang, test.subject_key),
          date: countdownDate(lang, test.test_on),
          topic: countdownTopic(test, today, slots.find((s) => s.subject_key === test.subject_key)?.topic ?? null) ??
            test.subject_key,
        }
        : null,
      homework: !checkedToday && (practice.length > 0 || Boolean(parentQ)),
      week: sunday
        ? weekNumbers(await store.answeredSince(student.id, new Date(now.getTime() - 7 * 864e5).toISOString()))
        : null,
      miniTestReady: sunday && available.size > 0 && !(await store.miniTest(student.id, weekStartIST(now))),
    },
    itemIds,
  };
}

// ---------- the student's typed answers ----------

export async function jobPracticeCheck(p: Record<string, unknown>, deps: JobDeps) {
  const store = deps.practice;
  if (!store) return;
  const now = nowOf(deps);
  const set = await store.getSet(String(p.parent_id), String(p.sent_on));
  if (!set || set.answered_at) return;
  const contact = await deps.repo.getContact(String(p.contact_id));
  if (!contact) return;
  const parent = await deps.repo.getOrCreateParent(contact.id);
  const lang = parent.report_lang;
  const items = await store.getItems(set.item_ids);
  if (!items.length) return;
  const results = await checkAnswers(deps.ai, items, String(p.text ?? ""));
  if (!results.some((r) => r.answered)) {
    await deps.sender.send({ kind: "text", to: contact.wa_id, body: t(lang, "practice_nothing") });
    return;
  }
  const today = dayIST(now);
  const lines: string[] = [];
  let lastStudent = "";
  for (const [i, item] of items.entries()) {
    const r = results[i];
    if (item.student_id !== lastStudent) {
      const s = await deps.repo.getStudentById(item.student_id);
      lines.push((lines.length ? "\n" : "") + t(lang, "practice_checked", { child: s ? childName(s) : "" }));
      lastStudent = item.student_id;
    }
    if (!r.answered) {
      lines.push(`${i + 1}. – ${t(lang, "practice_skipped")}`);
      continue;
    }
    const patch = afterAnswer(item, r.right, today, now.toISOString());
    await store.updateItem(item.id, patch);
    if (item.bank_id) await bankSafe(() => store.bankAnswered(item.bank_id!, r.right));
    const again = patch.status === "repeat" && patch.due_on
      ? ` ${t(lang, "practice_again", { days: Math.round((Date.parse(patch.due_on) - Date.parse(today)) / 864e5) })}`
      : "";
    lines.push(`${i + 1}. ${r.right ? "✓" : "✗"} ${r.feedback}${again}`);
  }
  await store.updateSet(set.id, { answered_at: now.toISOString() });
  await deps.sender.send({ kind: "text", to: contact.wa_id, body: lines.join("\n") });
}

// ---------- weekly mini-test ----------

export async function jobMiniTestMake(p: Record<string, unknown>, deps: JobDeps) {
  const store = deps.practice;
  if (!store) return;
  const mt = await store.getMiniTest(String(p.mini_test_id));
  const contact = await deps.repo.getContact(String(p.contact_id));
  if (!mt || !contact || mt.status !== "making") return;
  const student = await deps.repo.getStudentById(mt.student_id);
  const parent = await deps.repo.getOrCreateParent(contact.id);
  const lang = parent.report_lang;
  if (!student) return;
  try {
    const now = nowOf(deps);
    const { questions, scheme, total } = await composeMiniTest(student, mt.subject_key, now, deps);
    await store.updateMiniTest(mt.id, { questions, scheme, status: "sent" });
    const subject = subjectLabel(lang, mt.subject_key);
    await deps.sender.send({
      kind: "text",
      to: contact.wa_id,
      body: t(lang, "mini_ready", {
        child: childName(student),
        subject,
        marks: total,
        questions: questions.map((q) => `${q.id} (${q.marks}): ${q.question}`).join("\n\n"),
      }),
    });
    // Photos the parent sends next become the mini-test copy.
    const fresh = await deps.repo.getContact(contact.id);
    await deps.repo.updateContact(contact.id, {
      state_data: { ...(fresh?.state_data ?? {}), mini: { id: mt.id } },
    });
  } catch (e) {
    console.error("mini test", mt.id, e);
    await store.updateMiniTest(mt.id, { status: "failed" });
    await deps.sender.send({ kind: "text", to: contact.wa_id, body: t(lang, "mini_failed") });
  }
}

/** A 10-mark home mini-test that costs as little as possible to write:
 *  1. practice questions the student missed and has not fixed yet (2 marks each, at most 2);
 *  2. questions from the student's own class tests they lost marks on (that teacher's questions, only ever reused
 *     for that teacher's own students), newest first, each used once;
 *  3. unseen questions from the shared bank on the weakest taught topics, at the student's level;
 *  4. only then, new questions for the marks still left, which are saved to the bank for other students. */
export async function composeMiniTest(
  student: Student,
  subject: string,
  now: Date,
  deps: JobDeps,
): Promise<{ questions: MiniQuestion[]; scheme: SchemeItem[]; total: number; written: number }> {
  const store = deps.practice!;
  const target = MINI_TEST_MARKS;
  const questions: MiniQuestion[] = [];
  const scheme: SchemeItem[] = [];
  const seenText = new Set<string>();
  let total = 0;
  const add = (q: Omit<MiniQuestion, "id" | "difficulty"> & { points: string[] }) => {
    const text = q.question.trim();
    if (!text || seenText.has(text.toLowerCase()) || total + q.marks > target) return false;
    seenText.add(text.toLowerCase());
    const id = `Q${questions.length + 1}`;
    const { points, ...rest } = q;
    questions.push({ ...rest, id, question: text, difficulty: "medium" });
    scheme.push({ q: id, max: q.marks, type: q.type, question: text, topic: q.topic, points });
    total += q.marks;
    return true;
  };

  // 1. Missed practice questions.
  let fromPractice = 0;
  for (const it of await store.repeatItems(student.id)) {
    if (fromPractice >= 2 || !eq(it.subject_key, subject)) continue;
    if (
      add({
        topic: it.topic,
        type: "short",
        marks: 2,
        question: it.question,
        points: it.key_points,
        bank_id: it.bank_id ?? null,
        source: `practice:${it.id}`,
      })
    ) fromPractice++;
  }

  // 2. The student's own class-test questions they lost marks on.
  const since = new Date(now.getTime() - 120 * 864e5).toISOString();
  for (const w of await store.wrongQuestions(student.id, subject, since)) {
    if (total >= target) break;
    if (w.max > 5) continue; // long answers do not fit a 20-minute test
    add({
      topic: w.topic ?? "",
      type: w.qtype,
      marks: w.max,
      question: w.question,
      points: w.points,
      source: `paper:${w.paper_id}:${w.q}`,
    });
  }

  // Weakest taught topics and the student's level on each.
  const taught = (await store.taught(student.id)).filter((x) => eq(x.subject_key, subject));
  const mistakes = await store.mistakes(student.id, since);
  const answered = await store.answeredSince(student.id, new Date(now.getTime() - 60 * 864e5).toISOString());
  const topics: string[] = [];
  let pool = taught;
  while (topics.length < 3 && pool.length) {
    const next = chooseTopic(subject, pool, mistakes);
    if (!next) break;
    topics.push(next);
    pool = pool.filter((x) => x.topic !== next);
  }
  const levels: Record<string, Level> = {};
  for (const tp of topics) levels[tp] = topicLevel(tp, mistakes, answered);
  const key = bankKey(student, subject, paperLanguage(subject), "test");

  // 3. Unseen bank questions, taking the topics in turn until nothing more fits.
  const picks = new Map<string, BankQuestion[]>();
  for (const tp of topics) {
    picks.set(
      tp,
      await bankSafe(() => store.bankPick(key, tp, levels[tp], student.id, 8)) ?? [],
    );
  }
  for (let added = true; added && total < target;) {
    added = false;
    for (const tp of topics) {
      if (total >= target) break;
      const list = picks.get(tp)!;
      const i = list.findIndex((q) =>
        (q.marks ?? 0) > 0 && total + (q.marks ?? 0) <= target && !seenText.has(q.question.trim().toLowerCase())
      );
      if (i < 0) continue;
      const [fit] = list.splice(i, 1);
      added = add({
        topic: fit.topic,
        type: fit.qtype ?? "short",
        marks: fit.marks!,
        question: fit.question,
        points: fit.key_points,
        bank_id: fit.id,
        source: "bank",
      }) || added;
    }
  }

  // 4. Write new questions only for the marks still left, and keep them in the bank.
  let written = 0;
  if (total < target && topics.length) {
    const spec = miniTestSpecFor(
      subject,
      {
        board: student.board,
        standard: student.standard_label ?? String(student.standard ?? ""),
      },
      topics,
      target - total,
      levels,
    );
    const fresh = await generateQuestions(deps.ai, spec, []);
    const keyed = await answerKey(deps.ai, spec, fresh);
    const saved = await bankSafe(() =>
      store.bankAdd(fresh.map((q) => ({
        ...key,
        topic: q.topic,
        topic_key: topicKey(q.topic),
        level: levels[q.topic] ?? 2,
        question: q.question,
        key_points: keyed.find((k) => k.q === q.id)?.points ?? [],
        shows: null,
        marks: q.marks,
        qtype: q.type,
      })))
    ) ?? [];
    for (const q of fresh) {
      const points = keyed.find((k) => k.q === q.id)?.points ?? [];
      const bank = saved.find((b) => b.question.trim().toLowerCase() === q.question.trim().toLowerCase());
      if (
        add({
          topic: q.topic,
          type: q.type,
          marks: q.marks,
          question: q.question,
          points,
          bank_id: bank?.id ?? null,
          source: "new",
        })
      ) {
        written++;
      }
    }
  }
  if (!questions.length) throw new Error("no taught topics");
  await bankSafe(() => store.bankUsed(questions.map((q) => q.bank_id).filter((x): x is string => Boolean(x))));
  return { questions, scheme, total, written };
}

// ---------- taught topics from checked copies ----------

/** After a copy is checked, its paper's topics count as taught for that class. */
export async function recordCopyTopics(copy: Copy, paper: Paper | null, scheme: SchemeItem[], deps: JobDeps) {
  if (!deps.practice || copy.mini_test_id) return;
  const subjectKey = paper?.subject_name ?? paper?.subject ?? copy.subject_name ?? copy.subject ?? null;
  if (!subjectKey) return;
  const topics = [...new Set(scheme.map((i) => i.topic?.trim()).filter((x): x is string => Boolean(x)))];
  if (!topics.length && paper?.title) topics.push(paper.title);
  if (!topics.length) return;
  let scope: Scope;
  if (paper?.division_id) scope = { division_id: paper.division_id };
  else if (paper?.teacher_id) {
    scope = {
      teacher_id: paper.teacher_id,
      batch_id: paper.batch_id ?? null,
      standard: paper.standard ? String(paper.standard) : null,
    };
  } // a parent's own paper: what the child has been taught
  else if (copy.student_id) scope = { student_id: copy.student_id };
  else return;
  try {
    await deps.practice.addTaught(scope, subjectKey, topics, "paper", paper?.id ?? copy.id);
  } catch (e) {
    console.error("taught topics", copy.id, e);
  }
}

/** Bank questions in a marked mini-test count as answered (right when at least half the marks were earned), so the
 *  bank learns which questions are too hard, too easy or broken. */
export async function recordMiniTestAnswers(miniTestId: string, result: MarkingResult, deps: JobDeps) {
  const mt = await deps.practice?.getMiniTest(miniTestId);
  if (!mt || !deps.practice) return;
  for (const q of mt.questions) {
    if (!q.bank_id) continue;
    const m = result.marks.find((x) => x.q === q.id);
    if (m) await bankSafe(() => deps.practice!.bankAnswered(q.bank_id!, m.max > 0 && m.awarded / m.max >= 0.5));
  }
}

/** Mini-test copies are checked against the mini-test's own answer key. */
export async function miniTestScheme(copy: Copy, deps: JobDeps): Promise<SchemeItem[] | null> {
  if (!copy.mini_test_id || !deps.practice) return null;
  const mt = await deps.practice.getMiniTest(copy.mini_test_id);
  return mt?.scheme ?? null;
}
