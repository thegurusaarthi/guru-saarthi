import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import type { AIProvider } from "../supabase/functions/_shared/ai.ts";
import { handleMessage } from "../supabase/functions/_shared/conversation.ts";
import {
  buildLessonPlan,
  cleanOutline,
  lessonForClass,
  type LessonOutline,
  type LessonPlan,
  outlineFn,
} from "../supabase/functions/_shared/lessonplan.ts";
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
const OUTLINE: LessonOutline = {
  objectives: ["Write a ratio in its simplest form", "Divide an amount in a given ratio"],
  prerequisites: ["Fractions", "Multiplication tables"],
  steps: ["Compare two quantities with a picture.", "Write the ratio and simplify it.", "Share an amount in a ratio."],
  example: { question: "Divide ₹600 in the ratio 2 : 3.", points: ["Total parts 5 (1)", "₹240 and ₹360 (1)"] },
  misconceptions: ["Writing the ratio the wrong way round", "Sharing the amount equally first", "Not simplifying"],
  check: ["What is 12 : 18 in simplest form?", "Is 2 : 3 the same as 3 : 2?", "Share 20 sweets in the ratio 1 : 4."],
  activity: "Pairs measure two objects and write the ratio of their lengths.",
  homework: ["Simplify 15 : 25.", "Divide ₹900 in the ratio 4 : 5.", "Write two equal ratios."],
};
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
  t.lesson_planner_until = "2027-01-01T00:00:00Z";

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
    const st = await repo.upsertStudent(teacher.id, String(i), null, {
      display_name: i === 1 ? "Riya" : null,
      standard: 8,
    });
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
  const store = {
    enabledStandards: async () => [],
    cachedTopics: async () => ["Fractions", "Decimals", "Ratio and proportion", "Geometry"],
    saveTopics: async () => {},
  } as unknown as PaperStore;
  const outlines: string[] = [];
  const outline = async (_b: unknown, standard: string, subject: string, chapter: string) => {
    outlines.push(`${standard}|${subject}|${chapter}`);
    return OUTLINE;
  };
  const deps = { repo, accounts, store, ai: noAI, now: NOW, practice, outline };
  return { repo, accounts, practice, teacher: t, tc, deps, store, outlines };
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
  assertEquals(fr.mistakes[0], { text: "Added the denominators directly", students: 8, source: "class" }); // case and full stop ignored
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

Deno.test("Lesson planner page: needs the add-on, and only the teacher's own classes", async () => {
  const w = await world();
  const classes = await lessonClasses(w.teacher, w.deps);
  assertEquals(classes.allowed, true);
  assertEquals(classes.classes.map((c) => [c.id, c.label]), [["s:8", "Std 8"]]);
  // Every subject can be planned, tested or not.
  assertEquals(classes.classes[0].subjects.length, 8);
  assertEquals(classes.classes[0].subjects.find((x) => x.key === "maths"), {
    key: "maths",
    label: "Mathematics",
    copies: 20,
  });
  assertEquals(classes.classes[0].subjects.find((x) => x.key === "science")?.copies, 0);
  const ch = await paperMakerAction(w.teacher.id, "lesson_chapters", { class: "s:8", subject: "maths" }, w.deps) as {
    chapters: string[];
    tested: { topic: string; score_pct: number }[];
  };
  assertEquals(ch.chapters[0], "Fractions");
  assertEquals(ch.tested.map((x) => x.topic), ["Decimals", "Fractions", "Geometry"]); // weakest first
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

  // Add-on off: no plans (Paper Maker alone does not include them). A free trial: plans included.
  w.teacher.lesson_planner_until = "2026-12-01T00:00:00Z";
  w.teacher.paper_maker_until = "2027-01-01T00:00:00Z";
  assertEquals((await lessonClasses(w.teacher, w.deps)).reason, "need_lesson_planner");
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
    store: {
      enabledStandards: async (_i: string, f?: string) =>
        f === "lesson_planner" ? [{ standard: "8", board: null }] : [],
    } as unknown as PaperStore,
  };
  assertEquals((await lessonClasses(staff, deps2)).classes.map((c) => [c.id, c.label]), [[`d:${div.id}`, "Std 8 A"]]);
});

Deno.test("WhatsApp: lesson maths Ratio sends the private link, or how to get the lesson planner", async () => {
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
  let out = await say("lesson maths Ratio and proportion");
  const url = out[0].body.match(/https:\/\/flairbary\.in\/paper-maker\.html#\S+/)![0];
  const h = new URLSearchParams(url.split("#")[1]);
  assertEquals([h.get("view"), h.get("class"), h.get("subject"), h.get("chapter")], [
    "lesson",
    "s:8",
    "maths",
    "Ratio and proportion",
  ]);
  assert(/^[0-9a-f]{48}$/.test(h.get("t")!));

  w.teacher.standards = [8, 9];
  out = await say("lesson maths");
  assert(out[0].body.includes("std 8"));
  out = await say("lesson science std 9");
  assert(out[0].body.includes("class=s%3A9"));

  w.teacher.lesson_planner_until = null;
  out = await say("lesson maths std 8");
  assert(out[0].body.includes("lesson planner") && out[0].body.includes("buy lesson planner"));
  out = await say("buy lesson planner");
  assertEquals(w.repo.jobs.at(-1)?.payload.plan, "lesson_planner");
});

Deno.test("lesson plan for a chapter the teacher chose: tested, and not tested yet", async () => {
  const w = await world();
  await w.practice.addTest({ teacher_id: w.teacher.id, standard: "8" }, "maths", "2026-12-20", [
    "Ratio and proportion",
  ]);

  // Tested chapter: the class's own results lead; the shared notes fill in.
  const p = await paperMakerAction(
    w.teacher.id,
    "lesson_plan",
    { class: "s:8", subject: "maths", chapter: "Fractions", minutes: 35 },
    w.deps,
  ) as LessonPlan;
  assertEquals(p.chapter, "Fractions");
  assert(p.status!.startsWith("Tested: the class scored 61% on Fractions (20 checked copies)"));
  const f = p.focus[0];
  assertEquals(f.objectives, OUTLINE.objectives); // goals from the chapter notes
  assertEquals(f.example?.points, ["Common denominator 12", "17/12 or 1 5/12"]); // the class's own marking points
  assertEquals(f.mistakes[0], { text: "Added the denominators directly", students: 8, source: "class" });
  assert(f.mistakes.some((m) => m.source === "usual"));
  assertEquals(f.example?.question, "Add 2/3 and 3/4."); // the class's own question first
  assertEquals(p.timing.reduce((n, x) => n + x.minutes, 0), 35);
  assertEquals(p.groups_basis, "this chapter");
  assertEquals(p.test_note, "Next test on Sun 20 Dec (Ratio and proportion).");

  // Not tested yet: notes for teaching it, the warm-up and groups from the class's other results.
  const q = await paperMakerAction(
    w.teacher.id,
    "lesson_plan",
    { class: "s:8", subject: "maths", chapter: "Ratio and proportion" },
    w.deps,
  ) as LessonPlan;
  assert(q.status!.startsWith("Not tested yet"));
  assertEquals(q.recall, ["Fractions: the class scored 61%, 4 below 40%", "Multiplication tables"]);
  assertEquals(q.steps, OUTLINE.steps);
  assertEquals(q.focus[0].objectives, OUTLINE.objectives);
  assertEquals(q.focus[0].example?.question, "Divide ₹600 in the ratio 2 : 3.");
  assert(q.focus[0].mistakes.every((m) => m.source === "usual"));
  assertEquals(q.groups_basis, "Mathematics so far");
  assertEquals(q.groups.support.length + q.groups.on_track.length + q.groups.extension.length, 10);
  assertEquals(q.homework, OUTLINE.homework);
  assertEquals(q.test_note, "Ratio and proportion is in the test on Sun 20 Dec.");
  assertEquals(q.timing.reduce((n, x) => n + x.minutes, 0), 40);
  assertEquals(w.outlines, ["8|Mathematics|Fractions", "8|Mathematics|Ratio and proportion"]);

  // No chapter: re-teach the weakest topics, as before.
  const r = await lessonForClass(w.practice, { teacher_id: w.teacher.id, standard: 8 }, "maths", "Std 8", "Maths", NOW);
  assertEquals(r.chapter, undefined);
  assertEquals(r.focus[0].topic, "Fractions");
});

Deno.test("chapter notes are written once and shared; bad output is cleaned", async () => {
  let calls = 0;
  const ai = {
    json: async () => {
      calls++;
      return {
        ...OUTLINE,
        objectives: [...OUTLINE.objectives, "x".repeat(500), "", "a", "b"],
        example: { question: "" },
      };
    },
  } as unknown as AIProvider;
  const saved = new Map<string, LessonOutline>();
  const cache = {
    cachedOutline: async (_b: unknown, st: string, su: string, ch: string) => saved.get(`${st}|${su}|${ch}`) ?? null,
    saveOutline: async (_b: unknown, st: string, su: string, ch: string, o: LessonOutline) =>
      void saved.set(`${st}|${su}|${ch}`, o),
  };
  const get = outlineFn(ai, cache);
  const a = await get("STATE", "8", "Mathematics", "Ratio");
  const b = await get("STATE", "8", "Mathematics", "Ratio");
  assertEquals(calls, 1);
  assertEquals(a, b);
  assertEquals(a!.objectives.length, 4);
  assert(a!.objectives[2].length <= 220);
  assertEquals(a!.example, null);
  assertEquals(await get("STATE", "8", "Mathematics", "  "), null);
  const failing = outlineFn({ json: () => Promise.reject(new Error("down")) } as unknown as AIProvider, cache);
  assertEquals(await failing("STATE", "8", "Science", "Light"), null); // the plan is still made, without notes
  assertEquals(cleanOutline(null).steps, []);
});

Deno.test("usual mistakes that repeat the class's own are dropped", async () => {
  const { similar } = await import("../supabase/functions/_shared/lessonplan.ts");
  assert(similar("Split ₹600 equally first", "Sharing the amount equally first"));
  assert(similar("Added the denominators directly", "Adding denominators straight across"));
  assert(!similar("Writing the ratio the wrong way round", "Sharing the amount equally first"));
});
