// Shared question bank: evening practice, parents' questions and home mini-tests reuse questions across students
// at the same level, so each question is paid for once. Also: both readings of a copy put the photos first so the
// second reading can be served from Gemini's cache.

import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import { type AIProvider, type AIRequest, requestBody } from "../supabase/functions/_shared/ai.ts";
import { type JobDeps, runJob } from "../supabase/functions/_shared/jobs.ts";
import { runPipeline } from "../supabase/functions/_shared/marking.ts";
import { type PracticeItem, topicLevel } from "../supabase/functions/_shared/practice.ts";
import { composeMiniTest, mentionsName } from "../supabase/functions/_shared/practice_jobs.ts";
import type { MarkingResult, OutMsg, Student } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

class FakeAI implements AIProvider {
  calls: AIRequest[] = [];
  n = 0;
  async json<T>(req: AIRequest): Promise<T> {
    this.calls.push(req);
    if (req.purpose === "nightly_practice") {
      const asks = [...req.prompt.matchAll(/(\d+) different question\(s\) for subject_key "([^"]+)"/g)];
      return {
        practice: asks.flatMap((m) =>
          Array.from({ length: Number(m[1]) }, () => ({
            subject_key: m[2],
            question: `New ${m[2]} question ${++this.n}?`,
            key_points: ["the idea"],
          }))
        ),
        parent: req.prompt.includes("Parent's question")
          ? { question: `Parent question ${++this.n}?`, key_points: ["idea"], shows: "Shows understanding." }
          : null,
      } as T;
    }
    if (req.purpose === "paper_generate") {
      const marks = [...req.prompt.matchAll(/(\d+) question\(s\) of (\d+) marks?/g)];
      return {
        questions: Array.from({ length: 8 }, () => ({ question: `Written test question ${++this.n}`, type: "short" })),
        _marks: marks,
      } as T;
    }
    if (req.purpose === "paper_key") {
      return {
        items: Array.from({ length: 8 }, (_, i) => ({ q: `Q${i + 1}`, answer: "Answer", points: ["idea (1)"] })),
      } as T;
    }
    throw new Error(`unexpected AI call ${req.purpose}`);
  }
}

const MONDAY_9PM = new Date("2026-12-14T15:30:00Z");

async function world(now = MONDAY_9PM) {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const practice = new MemoryPractice(repo);
  practice.clock = () => now.toISOString();
  const ai = new FakeAI();
  const sent: OutMsg[] = [];
  const deps = {
    repo,
    accounts,
    media: new MemoryMedia(),
    ai,
    sender: { send: async (m: OutMsg) => void sent.push(m), sendVoice: async () => {} },
    practice,
    now: () => now,
    ops: {} as JobDeps["ops"],
  } as JobDeps;
  const tc = await repo.getOrCreateContact("919800000001", "Sunita");
  await repo.updateContact(tc.id, { role: "teacher", state: "t_ready" });
  const teacher = await repo.createTeacher(tc.id, { standards: [8] });
  const kids: { student: Student; parentId: string }[] = [];
  for (const [i, name] of ["Riya", "Omkar"].entries()) {
    const student = await repo.upsertStudent(teacher.id, String(i + 1), null, {
      display_name: name,
      board: "STATE",
      standard: 8,
    });
    const pc = await repo.getOrCreateContact(`91980000010${i}`, `Parent ${i}`);
    await repo.updateContact(pc.id, { role: "parent", state: "p_ready" });
    const parent = await repo.getOrCreateParent(pc.id);
    await repo.linkParentStudent(parent.id, student.id, { subjects: ["maths", "science", "english", "history"] });
    repo.activeSubs.add(`${parent.id}:${student.id}`);
    practice.plans.set(`${parent.id}:${student.id}`, "s_four");
    practice.targetRows.push({
      parent_id: parent.id,
      wa_id: pc.wa_id,
      report_lang: "en",
      student_id: student.id,
      plan: "s_four",
    });
    kids.push({ student, parentId: parent.id });
  }
  const scope = { teacher_id: teacher.id, standard: "8" };
  await practice.addTaught(scope, "maths", ["Fractions"], "teacher");
  await practice.addTaught(scope, "science", ["Light"], "teacher");
  await practice.addTaught(scope, "english", ["Letter writing"], "teacher");
  return { repo, accounts, practice, ai, sent, deps, teacher, tc, kids };
}

async function runAll(w: Awaited<ReturnType<typeof world>>, kind: string) {
  for (let round = 0; round < 3; round++) {
    const jobs = w.repo.jobs.filter((j) => j.kind === kind || j.kind === "nightly_parent");
    w.repo.jobs = w.repo.jobs.filter((j) => !jobs.includes(j));
    for (const j of jobs) await runJob(j.kind, j.payload, w.deps);
  }
}

Deno.test("9 pm: the first family pays for new questions; a classmate at the same level gets them from the bank", async () => {
  const w = await world();
  await w.repo.enqueue("nightly_fanout", {});
  await runAll(w, "nightly_fanout");
  const writes = w.ai.calls.filter((c) => c.purpose === "nightly_practice");
  assertEquals(writes.length, 1); // only the first family's questions were written
  assert(!writes[0].prompt.includes("Riya") && !writes[0].prompt.includes("Omkar")); // no names go to the writer
  assert(writes[0].prompt.includes("3 different question(s)"));
  const practiceBank = w.practice.bank.filter((q) => q.kind === "practice");
  assertEquals(practiceBank.length, 9); // 3 subjects x 3 questions, kept for others
  assertEquals(w.practice.bank.filter((q) => q.kind === "parent").length, 1);
  assert(practiceBank.every((q) => q.standard === "8" && q.board === "STATE" && q.level === 2));

  const items = [...w.practice.items.values()];
  const riya = items.filter((i) => i.student_id === w.kids[0].student.id && i.kind === "practice");
  const omkar = items.filter((i) => i.student_id === w.kids[1].student.id && i.kind === "practice");
  assertEquals([riya.length, omkar.length], [3, 3]);
  assert([...riya, ...omkar].every((i) => i.bank_id)); // every question is linked to the bank
  // Classmates get different questions where the bank allows.
  for (const o of omkar) assert(!riya.some((r) => r.question === o.question));
  assertEquals(w.sent.filter((m) => m.body.includes("New maths question")).length, 2);

  // Next night: neither child gets a question they already had.
  const seen = new Set(items.map((i) => `${i.student_id}|${i.question}`));
  const tue = new Date("2026-12-15T15:30:00Z");
  w.deps.now = () => tue;
  w.practice.clock = () => tue.toISOString();
  await w.repo.enqueue("nightly_fanout", {});
  await runAll(w, "nightly_fanout");
  const later = [...w.practice.items.values()].filter((i) => !items.includes(i));
  assert(later.length > 0 && later.every((i) => !seen.has(`${i.student_id}|${i.question}`)));
});

Deno.test("a fresh mistake gets a question written for that child; the level follows the child's results", async () => {
  const w = await world();
  w.practice.mistakeRows.set(w.kids[1].student.id, [
    { subject_key: "maths", topic: "Fractions", lost: "Added the denominators", at: "2026-12-12T10:00:00Z" },
  ]);
  await w.repo.enqueue("nightly_fanout", {});
  await runAll(w, "nightly_fanout");
  const writes = w.ai.calls.filter((c) => c.purpose === "nightly_practice");
  assertEquals(writes.length, 2);
  assert(writes[1].prompt.includes('1 different question(s) for subject_key "maths"'));
  assert(writes[1].prompt.includes("Added the denominators"));

  const item = (topic: string, right: number, wrong: number) =>
    ({ topic, times_right: right, times_wrong: wrong }) as PracticeItem;
  const mistake = (topic: string) => ({ subject_key: "maths", topic, lost: "x", at: "" });
  assertEquals(topicLevel("Fractions", [mistake("Fractions"), mistake("fractions")], []), 1);
  assertEquals(topicLevel("Fractions", [], [item("Fractions", 0, 2)]), 1);
  assertEquals(topicLevel("Fractions", [], [item("Fractions", 2, 0)]), 3);
  assertEquals(topicLevel("Fractions", [mistake("Fractions")], [item("Fractions", 2, 0)]), 2);
  assert(mentionsName("Riya, why is 3/4 bigger than 2/3?", w.kids[0].student));
  assert(!mentionsName("Why is the sky blue?", w.kids[0].student));
});

/** A checked class test for the student: Q1 (2 marks) and Q2 (3 marks) lost, Q3 (6 marks, too long), Q4 right. */
async function classTest(w: Awaited<ReturnType<typeof world>>, student: Student) {
  const paper = await w.repo.createPaper(w.teacher.id, {
    standard: 8,
    subject: "maths",
    title: "Unit test",
    scheme: [
      { q: "1", max: 2, type: "short", topic: "Fractions", question: "Add 2/3 and 3/4.", points: ["17/12 (2)"] },
      {
        q: "2",
        max: 3,
        type: "short",
        topic: "Fractions",
        question: "Simplify 18/24 and explain.",
        points: ["3/4 (2)", "divide by 6 (1)"],
      },
      { q: "3", max: 6, type: "long", topic: "Fractions", question: "A long word problem.", points: ["(6)"] },
      {
        q: "4",
        max: 2,
        type: "short",
        topic: "Fractions",
        question: "Which is bigger, 3/5 or 5/8?",
        points: ["5/8 (2)"],
      },
    ],
  });
  const copy = await w.repo.createCopy({
    paper_id: paper.id,
    student_id: student.id,
    uploaded_by: w.tc.id,
    subject: "maths",
  });
  const mark = (q: string, awarded: number, max: number) => ({
    q,
    awarded,
    max,
    confidence: 1,
    lost: "",
    good: "",
    needs_teacher: false,
  });
  await w.repo.updateCopy(copy.id, {
    status: "done",
    result: { marks: [mark("1", 0, 2), mark("2", 1, 3), mark("3", 2, 6), mark("4", 2, 2)] } as unknown as MarkingResult,
  });
  return paper;
}

Deno.test("mini-test: missed practice and the child's own lost questions first, then the bank, with no writing", async () => {
  const w = await world(new Date("2026-12-15T10:00:00Z"));
  const riya = w.kids[0].student;
  const paper = await classTest(w, riya);
  const [missed] = await w.practice.createItems([{
    student_id: riya.id,
    kind: "practice",
    subject_key: "maths",
    topic: "Fractions",
    question: "Why do we need a common denominator?",
    key_points: ["parts must be the same size"],
    lang: "English",
    last_asked_on: "2026-12-10",
  }]);
  await w.practice.updateItem(missed.id, { status: "repeat" });
  // The bank already holds test questions on Fractions (written earlier for another student).
  await w.practice.bankAdd([2, 1].map((marks, i) => ({
    board: "STATE",
    standard: "8",
    subject_key: "maths",
    topic: "Fractions",
    topic_key: "fractions",
    lang: "English",
    kind: "test" as const,
    level: 2 as const,
    question: `Bank question ${i + 1}`,
    key_points: ["idea (1)"],
    shows: null,
    marks,
    qtype: "short",
  })));

  const mt = await composeMiniTest(riya, "maths", new Date("2026-12-15T10:00:00Z"), w.deps);
  assertEquals(mt.total, 10);
  assertEquals(mt.written, 0);
  assertEquals(w.ai.calls.length, 0); // nothing written: it cost nothing to make
  assertEquals(mt.questions.map((q) => [q.marks, q.source]), [
    [2, `practice:${missed.id}`],
    [2, `paper:${paper.id}:1`],
    [3, `paper:${paper.id}:2`],
    [2, "bank"],
    [1, "bank"],
  ]);
  assert(!mt.questions.some((q) => q.question.includes("long word problem") || q.question.includes("3/5 or 5/8")));
  assertEquals(mt.scheme.map((s) => s.max), [2, 2, 3, 2, 1]);
  // The teacher's own questions never go into the shared bank.
  assert(!w.practice.bank.some((q) => q.question.includes("2/3 and 3/4") || q.question.includes("18/24")));
});

Deno.test("mini-test: when the child has nothing left of their own, new questions are written once and reused", async () => {
  const day = new Date("2026-12-15T10:00:00Z");
  const w = await world(day);
  const [riya, omkar] = w.kids.map((k) => k.student);
  const first = await composeMiniTest(riya, "maths", day, w.deps);
  assertEquals([first.total, first.written], [10, 4]);
  assertEquals(w.ai.calls.map((c) => c.purpose), ["paper_generate", "paper_key"]);
  const tests = w.practice.bank.filter((q) => q.kind === "test");
  assertEquals(tests.length, 4);
  assert(tests.every((q) => q.marks && q.key_points.length && q.topic === "Fractions"));
  await w.practice.createMiniTest({
    student_id: riya.id,
    parent_id: w.kids[0].parentId,
    week_start: "2026-12-13",
    subject_key: "maths",
  });
  const mine = [...w.practice.minis.values()][0];
  await w.practice.updateMiniTest(mine.id, { questions: first.questions, scheme: first.scheme, status: "sent" });

  // A classmate at the same level: the same questions come from the bank, nothing is written.
  const second = await composeMiniTest(omkar, "maths", day, w.deps);
  assertEquals([second.total, second.written], [10, 0]);
  assertEquals(w.ai.calls.length, 2);
  assertEquals(second.questions.map((q) => q.source), ["bank", "bank", "bank", "bank"]);

  // Riya, a week later, never gets those questions again: new ones are written for her (and kept).
  const again = await composeMiniTest(riya, "maths", new Date("2026-12-22T10:00:00Z"), w.deps);
  assert(again.questions.every((q) => !first.questions.some((f) => f.question === q.question)));
  assertEquals(again.written, 4);
  assertEquals(w.practice.bank.filter((q) => q.kind === "test").length, 8);

  // Marked answers teach the bank which questions work; one nobody gets right is retired after 20 answers.
  const q = w.practice.bank[0];
  for (let i = 0; i < 20; i++) await w.practice.bankAnswered(q.id, false);
  assert(w.practice.bank[0].retired);
});

Deno.test("every copy is still read twice, photos first and one reading after the other, so the photos are cached", async () => {
  const order: string[] = [];
  const reqs: AIRequest[] = [];
  const ai: AIProvider = {
    json: async <T>(req: AIRequest) => {
      reqs.push(req);
      order.push(`start ${req.purpose}:${req.temperature}`);
      await new Promise((r) => setTimeout(r, 5));
      order.push(`end ${req.purpose}:${req.temperature}`);
      if (req.purpose === "photo_check") {
        return { pages: [{ readable: true, issues: [] }, { readable: true, issues: [] }] } as T;
      }
      if (req.purpose === "read") return { answers: [{ q: "1", text: "17/12", illegible: false }] } as T;
      return {
        marks: [{ q: "1", awarded: 2, max: 2, confidence: 0.95, lost: "", good: "Right." }],
        summary: "",
        weak_topics: [],
        practice_questions: [],
      } as T;
    },
  };
  const pages = [{ bytes: new Uint8Array([1, 2]), mime: "image/jpeg" }, {
    bytes: new Uint8Array([3]),
    mime: "image/jpeg",
  }];
  await runPipeline(ai, {
    board: "STATE",
    standard: 8,
    subject: "maths",
    scheme: [{ q: "1", max: 2, type: "short", points: ["17/12 (2)"] }],
    handwritingNotes: [],
    teacherRules: [],
    findMemory: async () => [],
    pages,
  });
  const reads = reqs.filter((r) => r.purpose === "read");
  assertEquals(reads.length, 2); // two readings, as before
  assert(reads.every((r) => r.imagesFirst) && reads[0].system === reads[1].system);
  assert(order.indexOf("end read:0") < order.indexOf("start read:0.2")); // B starts after A ends
  const body = requestBody(reads[0], (img) => ({ inline_data: { mime_type: img.mime, size: img.bytes.length } })) as {
    contents: { parts: unknown[] }[];
  };
  assertEquals(body.contents[0].parts.length, 3);
  assert("inline_data" in (body.contents[0].parts[0] as object) && "text" in (body.contents[0].parts[2] as object));
});
