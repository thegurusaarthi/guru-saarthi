import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import type { AIProvider } from "../supabase/functions/_shared/ai.ts";
import { handleMessage } from "../supabase/functions/_shared/conversation.ts";
import { buildLessonPlan, lessonForClass, type LessonPlan } from "../supabase/functions/_shared/lessonplan.ts";
import {
  type ApiError,
  lessonClasses,
  paperMakerAction,
  type PaperStore,
} from "../supabase/functions/_shared/papermaker_api.ts";
import type { InMsg, MarkingResult } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

const NOW = new Date("2026-12-14T06:00:00Z");
const noAI = { json: () => Promise.reject(new Error("lesson plans must not call the AI")) } as unknown as AIProvider;

/** A Std 8 tuition class of 10 with two checked maths papers. */
async function world() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const practice = new MemoryPractice(repo);
  const tc = await repo.getOrCreateContact("919800000001", "Sunita");
  await repo.updateContact(tc.id, { role: "teacher", state: "t_ready" });
  const teacher = await repo.createTeacher(tc.id, { standards: [8] });
  const t = repo.teachers.get(teacher.id)!;
  t.plan = "pro";
  t.plan_until = "2027-02-01T00:00:00Z";
  t.paper_maker_until = "2027-01-01T00:00:00Z";

  const p1 = await repo.createPaper(teacher.id, {
    standard: 8,
    subject: "maths",
    title: "Unit test 1",
    scheme: [
      {
        q: "1",
        max: 2,
        type: "short",
        topic: "Fractions",
        question: "Add 2/3 and 3/4.",
        points: ["Common denominator 12 (1)", "17/12 or 1 5/12 (1)"],
      },
      { q: "2", max: 2, type: "short", topic: "Fractions", question: "Subtract 1/2 from 5/6.", points: ["1/3 (2)"] },
      {
        q: "3",
        max: 2,
        type: "short",
        topic: "Decimals",
        question: "Write 0.75 as a fraction.",
        points: ["75/100 (1)", "3/4 (1)"],
      },
      {
        q: "4",
        max: 2,
        type: "short",
        topic: "fractions",
        question: "Which is bigger, 3/5 or 5/8?",
        points: ["Compare with 40ths (2)"],
      },
      {
        q: "5",
        max: 2,
        type: "short",
        topic: "Geometry",
        question: "Name an angle of 90°.",
        points: ["Right angle (2)"],
      },
    ],
  });
  const p2 = await repo.createPaper(teacher.id, {
    standard: 8,
    subject: "maths",
    title: "Unit test 2",
    scheme: [{ q: "1", max: 2, type: "short", topic: "Fractions", question: "Simplify 18/24.", points: ["3/4 (2)"] }],
  });
  const mark = (q: string, awarded: number, lost = "") => ({
    q,
    awarded,
    max: 2,
    confidence: 1,
    lost,
    good: "",
    needs_teacher: false,
  });
  for (let i = 1; i <= 10; i++) {
    const st = await repo.upsertStudent(teacher.id, String(i), { display_name: i === 1 ? "Riya" : null, standard: 8 });
    const c1 = await repo.createCopy({ paper_id: p1.id, student_id: st.id, uploaded_by: tc.id, subject: "maths" });
    await repo.updateCopy(c1.id, {
      status: "done",
      result: {
        marks: [
          mark("1", i <= 8 ? 0 : 2, i % 2 ? "Added the denominators directly." : "added the denominators directly"),
          mark("2", i <= 4 ? 1 : 2, "Did not simplify the answer"),
          mark("3", i <= 5 ? 0 : 2, "Wrote 75 over 10"),
          mark("4", i <= 6 ? 1 : 2, "Compared numerators only"),
          mark("5", 2),
        ],
      } as unknown as MarkingResult,
    });
    const c2 = await repo.createCopy({ paper_id: p2.id, student_id: st.id, uploaded_by: tc.id, subject: "maths" });
    await repo.updateCopy(c2.id, {
      status: "done",
      result: { marks: [mark("1", i <= 5 ? 1 : 2, "Divided by 2 only")] } as unknown as MarkingResult,
    });
  }
  const store = { enabledStandards: async () => [] } as unknown as PaperStore;
  const deps = { repo, accounts, store, ai: noAI, now: NOW, practice };
  return { repo, accounts, practice, teacher: t, tc, deps, store };
}

Deno.test("lesson plan: built from the class's own copies, with no AI call", async () => {
  const w = await world();
  await w.practice.addTest({ teacher_id: w.teacher.id, standard: "8" }, "maths", "2026-12-20", ["Fractions", "Ratio"]);
  const p = await lessonForClass(w.practice, { teacher_id: w.teacher.id, standard: 8 }, "maths", "Std 8", "Maths", NOW);

  assertEquals(p.based_on, { copies: 20, papers: 2, students: 10 });
  assertEquals(p.focus.map((f) => f.topic), ["Fractions", "Decimals"]); // "fractions" in Q4 is the same topic
  const fr = p.focus[0];
  assertEquals([fr.lost_pct, fr.students_lost, fr.students], [39, 8, 10]);
  assertEquals(fr.objectives, ["Common denominator 12", "17/12 or 1 5/12"]); // marks in brackets dropped
  assertEquals(fr.mistakes[0], { text: "Added the denominators directly", students: 8 }); // case and full stop ignored
  assertEquals(fr.example?.question, "Add 2/3 and 3/4."); // the question the class lost most on
  assertEquals(fr.check, ["Which is bigger, 3/5 or 5/8?", "Simplify 18/24."]);
  assert(p.focus[1].check[0].includes("own words")); // one question only: talk it through instead
  assertEquals(p.strengths, [{ topic: "Geometry", score_pct: 100 }]);

  assertEquals(p.timing.reduce((n, x) => n + x.minutes, 0), 40);
  assertEquals(p.timing.length, 5);
  assertEquals(p.groups, {
    support: ["1 Riya", "2", "3", "4"],
    on_track: ["5", "6"],
    extension: ["7", "8", "9", "10"],
  });
  // Homework: questions not already used in class, else the board question again.
  assertEquals(p.homework, ["Subtract 1/2 from 5/6.", "Answer again, in your own words: Write 0.75 as a fraction."]);
  assertEquals(p.test_note, "Test on Sun 20 Dec (Fractions, Ratio). Also revise: Ratio.");
});

Deno.test("lesson plan: no copies yet, or nothing to re-teach", () => {
  const none = buildLessonPlan({ className: "Std 8", subject: "Maths", rows: [], today: "2026-12-14" });
  assert(none.empty_reason?.includes("first checked test"));
  const row = (q: string, awarded: number) => ({
    copy_id: q,
    student_id: q,
    roll_no: q,
    name: null,
    paper_id: "p",
    paper_title: "Test",
    at: "",
    q,
    topic: "Fractions",
    question: "Q",
    points: [],
    max: 2,
    awarded,
    lost: null,
  });
  const fine = buildLessonPlan({
    className: "Std 8",
    subject: "Maths",
    rows: [row("1", 2), row("2", 2)],
    today: "2026-12-14",
  });
  assert(fine.empty_reason?.includes("scored well"));
});

Deno.test("Teaching kit page: lesson plans need the kit, and only the teacher's own classes", async () => {
  const w = await world();
  const classes = await lessonClasses(w.teacher, w.deps);
  assertEquals(classes.allowed, true);
  assertEquals(classes.classes.map((c) => [c.id, c.label, c.subjects]), [
    ["s:8", "Std 8", [{ key: "maths", label: "Mathematics", copies: 20 }]],
  ]);
  const plan = await paperMakerAction(
    w.teacher.id,
    "lesson_plan",
    { class: "s:8", subject: "maths" },
    w.deps,
  ) as LessonPlan;
  assertEquals([plan.class_name, plan.subject, plan.focus[0].topic], ["Std 8", "Mathematics", "Fractions"]);
  await rejects(
    () => paperMakerAction(w.teacher.id, "lesson_plan", { class: "s:9", subject: "maths" }, w.deps),
    (e: ApiError) => e.status === 404,
  );

  // Kit off: no plans. A free trial: plans included.
  w.teacher.paper_maker_until = "2026-12-01T00:00:00Z";
  assertEquals((await lessonClasses(w.teacher, w.deps)).reason, "need_addon");
  await rejects(
    () => paperMakerAction(w.teacher.id, "lesson_plan", { class: "s:8", subject: "maths" }, w.deps),
    (e: ApiError) => e.status === 402,
  );
  w.teacher.trial_until = "2026-12-20T00:00:00Z";
  assertEquals((await lessonClasses(w.teacher, w.deps)).allowed, true);

  // School staff: divisions of standards with the kit.
  const inst = w.accounts.addInstitution("school", "Sunrise");
  const div = w.accounts.addDivision(inst.id, "8", "A");
  w.accounts.addDivision(inst.id, "9", "A");
  const c3 = await w.repo.getOrCreateContact("93T");
  const staff = await w.repo.createTeacher(c3.id, { institution_id: inst.id });
  assertEquals((await lessonClasses(staff, w.deps)).reason, "standard_not_enabled");
  const deps2 = {
    ...w.deps,
    store: { enabledStandards: async () => [{ standard: "8", board: null }] } as unknown as PaperStore,
  };
  assertEquals((await lessonClasses(staff, deps2)).classes.map((c) => [c.id, c.label]), [[`d:${div.id}`, "Std 8 A"]]);
});

Deno.test("WhatsApp: lesson maths sends the private Teaching kit link, or how to get the kit", async () => {
  const w = await world();
  const say = async (text: string) =>
    await handleMessage({ from: w.tc.wa_id, id: `m${Math.random()}`, type: "text", text } as InMsg, {
      repo: w.repo,
      media: new MemoryMedia(),
      accounts: w.accounts,
      businessNumber: "15556532287",
      practice: w.practice,
      siteUrl: "https://flairbary.in",
      apiBase: "https://abc.supabase.co/functions/v1",
      now: () => NOW,
    });
  let out = await say("lesson maths");
  const url = out[0].body.match(/https:\/\/flairbary\.in\/paper-maker\.html#\S+/)![0];
  const h = new URLSearchParams(url.split("#")[1]);
  assertEquals([h.get("view"), h.get("class"), h.get("subject")], ["lesson", "s:8", "maths"]);
  assert(/^[0-9a-f]{48}$/.test(h.get("t")!));

  w.teacher.standards = [8, 9];
  out = await say("lesson maths");
  assert(out[0].body.includes("std 8"));
  out = await say("lesson science std 9");
  assert(out[0].body.includes("class=s%3A9"));

  w.teacher.paper_maker_until = null;
  out = await say("lesson maths std 8");
  assert(out[0].body.includes("Teaching kit") && out[0].body.includes("buy paper maker"));
});
