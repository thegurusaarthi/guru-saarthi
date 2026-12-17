// 17 Dec (evening): step marks, kinds of mistakes and red-pen positions for families on a plan; marks lost to repeated
// mistakes; students sending their own copies with a test code; practice papers; the add-on at 20 tests.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { makePdf } from "../supabase/functions/_shared/archive.ts";
import { TESTS_ADDON } from "../supabase/functions/_shared/billing.ts";
import { handleMessage, submitCodeOf } from "../supabase/functions/_shared/conversation.ts";
import { mistakeSummary } from "../supabase/functions/_shared/dashboard.ts";
import { cleanSteps, cleanWhere, finaliseMarks, markCopy } from "../supabase/functions/_shared/marking.ts";
import {
  approvePractice,
  givePractice,
  practiceOf,
  practiceSpec,
  rejectPractice,
} from "../supabase/functions/_shared/practice_papers.ts";
import { pensFor } from "../supabase/functions/_shared/redpen.ts";
import type { InMsg, SchemeItem } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryPracticeBank } from "./memory_practice_bank.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

const NOW = new Date("2026-12-17T12:00:00Z");

const SCHEME: SchemeItem[] = [
  { q: "1", max: 1, type: "mcq", mark_by: "final", points: ["(b) hertz"], topic: "Sound" } as SchemeItem,
  {
    q: "2",
    max: 5,
    type: "numerical",
    mark_by: "steps",
    points: ["Q = I × t (1)", "t = 300 s (1)", "Q = 600 (2)", "Unit C (1)"],
    topic: "Current",
  } as SchemeItem,
];

Deno.test("families on a plan get step marks that add up, a kind of mistake and a presentation tip", () => {
  assertEquals(
    cleanSteps(
      [{ step: "Formula", awarded: 1, max: 1 }, { step: "Converted time", awarded: 0, max: 1 }, {
        step: "Answer",
        awarded: 2,
        max: 2,
      }, { step: "Unit", awarded: 0, max: 1 }],
      3,
      5,
    )?.length,
    4,
  );
  // Steps that don't add up to the question's marks are dropped rather than shown wrong.
  assertEquals(cleanSteps([{ step: "A", awarded: 1, max: 2 }, { step: "B", awarded: 1, max: 2 }], 3, 5), undefined);

  const raw = {
    marks: [
      { q: "1", awarded: 1, confidence: 0.95, lost: "", good: "Right option" },
      {
        q: "2",
        awarded: 3,
        confidence: 0.9,
        lost: "Did not convert minutes to seconds; no unit",
        good: "Correct formula",
        kind: "units",
        steps: [
          { step: "Wrote Q = I × t", awarded: 1, max: 1 },
          { step: "Converted 5 minutes to 300 s", awarded: 0, max: 1 },
          { step: "Worked out Q", awarded: 2, max: 2 },
          { step: "Unit coulomb", awarded: 0, max: 1 },
        ],
      },
    ],
    handwriting_score: 4,
    weakest_topic: "Current",
    practice_questions: ["q"],
    presentation_tip: "Underline the final answer with its unit.",
  };
  const ctx = {
    board: "STATE" as const,
    standard: 8,
    subject: "science" as const,
    scheme: SCHEME,
    readings: [],
    agreement: [],
    memory: [],
    teacherRules: [],
  };
  const rich = finaliseMarks(raw, { ...ctx, rich: true });
  assertEquals(rich.marks[1].steps?.map((s) => s.awarded), [1, 0, 2, 0]);
  assertEquals(rich.marks[1].kind, "units");
  assertEquals(rich.marks[0].steps, undefined); // full marks: nothing extra
  assertEquals(rich.presentation_tip, "Underline the final answer with its unit.");
  // Copies of students without a plan stay as they were (no extra cost).
  const plain = finaliseMarks(raw, ctx);
  assertEquals([plain.marks[1].steps, plain.marks[1].kind, plain.presentation_tip], [undefined, undefined, undefined]);
});

Deno.test("the richer instructions are only sent for families on a plan", async () => {
  const prompts: string[] = [];
  const ai = {
    json: <T>(req: { prompt: string }) => {
      prompts.push(req.prompt);
      return Promise.resolve({ marks: [], handwriting_score: 3, weakest_topic: "", practice_questions: [] } as T);
    },
  };
  const ctx = {
    board: null,
    standard: 8,
    subject: null,
    scheme: SCHEME,
    readings: [],
    agreement: [],
    memory: [],
    teacherRules: [],
  };
  await markCopy(ai as never, ctx);
  await markCopy(ai as never, { ...ctx, rich: true });
  assert(!prompts[0].includes("presentation_tip") && !prompts[0].includes('also return "steps"'));
  assert(prompts[1].includes('also return "steps"') && prompts[1].includes("presentation_tip"));
});

Deno.test("red-pen marks come from the answer positions; the kept PDF has them drawn in", async () => {
  assertEquals(cleanWhere({ page: 1, box: [100, 50, 300, 900] }, 2), { page: 1, box: [100, 50, 300, 900] });
  assertEquals(cleanWhere({ page: 3, box: [100, 50, 300, 900] }, 2), null); // no such page
  assertEquals(cleanWhere({ page: 1, box: [100, 50] }, 2), null);
  const reading = [
    {
      q: "Q1",
      text: "(b)",
      illegible: false,
      where: { page: 1, box: [80, 60, 140, 600] as [number, number, number, number] },
    },
    {
      q: "2",
      text: "Q = 2 × 5 = 10",
      illegible: false,
      where: { page: 2, box: [100, 60, 420, 900] as [number, number, number, number] },
    },
  ];
  const result = {
    marks: [
      { q: "1", awarded: 1, max: 1, confidence: 1, lost: "", good: "", needs_teacher: false },
      {
        q: "2",
        awarded: 3,
        max: 5,
        confidence: 0.9,
        lost: "Did not convert minutes to seconds",
        good: "",
        needs_teacher: false,
        kind: "units" as const,
      },
    ],
    total: 4,
    max_total: 6,
    needs_teacher: false,
    handwriting_score: 4,
    weakest_topic: "",
    practice_questions: [],
  };
  const pens = pensFor(reading, result);
  assertEquals(pens.map((p) => [p.q, p.page, p.ok, p.note]), [["1", 1, true, ""], [
    "2",
    2,
    false,
    "Did not convert minutes to seconds",
  ]]);
  // A tiny real JPEG (1×1) twice: the PDF is made with the marks drawn on page 2.
  const jpeg = Uint8Array.from(
    atob(
      "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z",
    ),
    (c) => c.charCodeAt(0),
  );
  const pdf = await makePdf([{ bytes: jpeg, mime: "image/jpeg" }, { bytes: jpeg, mime: "image/jpeg" }], pens);
  assertEquals((await PDFDocument.load(pdf)).getPageCount(), 2);
});

Deno.test("marks lost to repeated mistakes, last 30 days", () => {
  const day = (n: number) => new Date(NOW.getTime() - n * 864e5).toISOString();
  const s = mistakeSummary([
    { created_at: day(2), kinds: [{ kind: "units", lost: 1 }, { kind: "units", lost: 1 }, { kind: "steps", lost: 2 }] },
    { created_at: day(9), kinds: [{ kind: "units", lost: 2 }] },
    { created_at: day(40), kinds: [{ kind: "concept", lost: 5 }] }, // too old
  ], NOW);
  assertEquals(s, [{ kind: "units", marks: 4, tests: 2 }, { kind: "steps", marks: 2, tests: 1 }]);
});

Deno.test("students send their own copies of a class test with the teacher's code", async () => {
  assertEquals(submitCodeOf("test 482913"), "482913");
  assertEquals(submitCodeOf("चाचणी 482913"), "482913");
  assertEquals(submitCodeOf("maths"), null);

  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const media = new MemoryMedia();
  const tc = await repo.getOrCreateContact("919800000001", "Teacher");
  const teacher = await repo.createTeacher(tc.id, { display_name: "Patil Classes", standards: [8], plan: "free" });
  const st = await repo.upsertStudent(teacher.id, "12", { display_name: "Riya", standard: 8 });
  const pc = await repo.getOrCreateContact("919800000002", "Meera");
  await repo.updateContact(pc.id, { role: "parent", state: "p_ready", ui_lang: "en" });
  const parent = await repo.getOrCreateParent(pc.id);
  await repo.linkParentStudent(parent.id, st.id, { subjects: ["science"], consent_at: NOW.toISOString() });
  const paper = await repo.createPaper(teacher.id, { subject: "science", scheme: SCHEME, title: "Unit test 3" });
  await repo.updatePaper(paper.id, {
    submit_code: "482913",
    submit_until: new Date(NOW.getTime() + 864e5).toISOString(),
  });

  let n = 0;
  const send = (m: Partial<InMsg>) =>
    handleMessage({ from: "919800000002", id: `m${++n}`, type: "text", ...m } as InMsg, {
      repo,
      media,
      accounts,
      businessNumber: "1555",
      now: () => NOW,
    });
  let out = await send({ type: "image", mediaId: "a1", text: "test 482913" });
  assert(out[0].body!.includes("first page of Riya's copy"));
  out = await send({ type: "image", mediaId: "a2" });
  assertEquals(out, []); // no reply for the next pages
  out = await send({ text: "done" });
  assert(out[0].body!.includes("2 page(s) of Riya's copy"));
  const copy = [...repo.copies.values()].find((c) => c.paper_id === paper.id)!;
  assertEquals([copy.source, copy.status, copy.page_paths.length, copy.student_id], ["student", "queued", 2, st.id]);
  assert(repo.jobs.some((j) => j.kind === "mark_copy" && j.payload.copy_id === copy.id));
  // It counts in the class's checks for the month.
  assertEquals(copy.quota_scope, `teacher:${teacher.id}`);
  // Sending again is refused; a wrong or closed code is explained.
  out = await send({ type: "image", mediaId: "a3", text: "test 482913" });
  assert(out[0].body!.includes("already been sent"));
  out = await send({ type: "image", mediaId: "a4", text: "test 111111" });
  assert(out[0].body!.includes("isn't open"));
});

Deno.test("practice papers wait for an admin, then go to every family who asked; never repeated for a child", async () => {
  const bank = new MemoryPracticeBank(() => NOW);
  let made = 0;
  const make = async () => {
    made++;
    return {
      questions: [
        { id: "Q1", topic: "Light", difficulty: "easy" as const, type: "mcq", marks: 1, question: `Question ${made}` },
        {
          id: "Q2",
          topic: "Light",
          difficulty: "medium" as const,
          type: "short",
          marks: 2,
          question: "Why is the sky blue?",
        },
      ],
      scheme: [
        { q: "Q1", max: 1, type: "mcq", points: ["(a)"], topic: "Light" } as SchemeItem,
        { q: "Q2", max: 2, type: "short", points: ["Scattering"], topic: "Light" } as SchemeItem,
      ],
    };
  };
  const papers: { id: string; parent: string; patch?: Record<string, unknown> }[] = [];
  const d = {
    bank,
    make,
    now: NOW,
    createPaper: async (parent: string) => {
      papers.push({ id: `paper${papers.length + 1}`, parent });
      return { id: papers.at(-1)!.id };
    },
    updatePaper: async (id: string, patch: Record<string, unknown>) => {
      papers.find((p) => p.id === id)!.patch = patch;
    },
  };
  const riya = { id: "s1", board: "STATE" as const, standard: 8 };
  const aarav = { id: "s2", board: "STATE" as const, standard: 8 };
  // A new paper is written once and waits: nobody gets it yet.
  const a = await givePractice(riya, "p1", { subject: "science", chapter: "Light" }, d);
  const b = await givePractice(aarav, "p2", { subject: "science", chapter: "Light" }, d);
  assertEquals([a.ready, b.ready, made, papers.length], [false, false, 1, 0]);
  // Asking again for the same paper while it's being checked is refused politely.
  await rejects(() => givePractice(riya, "p1", { subject: "science", chapter: "Light" }, d), /being checked/);
  // The admin fixes a point and a mark, then approves: both families get their own copy with the fixed key.
  const id = bank.papers[0].id;
  const out = await approvePractice(
    id,
    [{ q: "Q2", max: 3, points: ["Scattering of light", "Blue scatters most"] }],
    "admin1",
    d,
  );
  assertEquals(out.given, 2);
  assertEquals(papers.map((p) => p.parent), ["p1", "p2"]);
  const scheme = papers[0].patch!.scheme as SchemeItem[];
  assertEquals([scheme[1].max, scheme[1].points, bank.papers[0].total], [3, [
    "Scattering of light",
    "Blue scatters most",
  ], 4]);
  assertEquals(papers[0].patch!.scheme_approved, true);
  const view = await practiceOf("s1", new Set(), { bank, now: NOW });
  assertEquals([view.ready.length, view.waiting.length, view.ready[0].total], [1, 0, 4]);
  // A third family gets the approved paper straight away; Riya, who had it, gets a new one written (waiting).
  const c = await givePractice({ id: "s3", board: "STATE", standard: 8 }, "p3", {
    subject: "science",
    chapter: "Light",
  }, d);
  assertEquals([c.ready, made], [true, 1]);
  const again = await givePractice(riya, "p1", { subject: "science", chapter: "Light" }, d);
  assertEquals([again.ready, made], [false, 2]);
  // Rejected: the family is told to ask again.
  await rejectPractice(bank.papers[1].id, "admin1", d);
  assertEquals((await practiceOf("s1", new Set(), { bank, now: NOW })).failed.length, 1);
  // 3 asks a day (Riya has asked twice).
  await givePractice(riya, "p1", { subject: "maths", chapter: "Ratio" }, d);
  await rejects(
    () => givePractice(riya, "p1", { subject: "english", chapter: "Letter" }, d),
    /3 practice papers a day/,
  );
  const spec = practiceSpec("STATE", 8, "science", "Light", "Marathi");
  assertEquals([spec.total_marks, spec.language, spec.sections.reduce((t, s) => t + s.count * s.marks_each, 0)], [
    20,
    "Marathi",
    20,
  ]);
});

Deno.test("the add-on gives 20 more tests a month for ₹49", () => {
  assertEquals([TESTS_ADDON.tests, TESTS_ADDON.paise], [20, 4900]);
});
