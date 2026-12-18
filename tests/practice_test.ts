// Value between tests: marking for understanding, taught topics, the 9 pm practice, repeats, mini-tests.

import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import { handleMessage } from "../supabase/functions/_shared/conversation.ts";
import { type JobDeps, runJob } from "../supabase/functions/_shared/jobs.ts";
import { cleanScheme, markCopy, MARKING_RULES } from "../supabase/functions/_shared/marking.ts";
import {
  afterAnswer,
  chooseTopic,
  looksLikeAnswers,
  nightlyParams,
  nightlyTemplateName,
  parseDay,
  pickSubjects,
  planSubjects,
  type PracticeItem,
  takeStandard,
  weekStartIST,
} from "../supabase/functions/_shared/practice.ts";
import { type InMsg, type OutMsg, SUBJECTS } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

// ---------- marking for understanding ----------

Deno.test("marking prompt judges ideas, not wording; scheme items keep topic and exact", async () => {
  let seen: AIRequest | null = null;
  const ai: AIProvider = {
    json: async <T>(req: AIRequest) => {
      seen = req;
      return { marks: [], handwriting_score: 3, weakest_topic: "", practice_questions: [] } as T;
    },
  };
  const scheme = cleanScheme([
    { q: "1", max: 2, type: "short", points: ["needs sunlight (1)", "makes food (1)"], topic: "Photosynthesis" },
    // deno-lint-ignore no-explicit-any
    { q: "2", max: 1, type: "short", points: ["definition (1)"], exact: "yes" as any },
    { q: "3", max: 1, type: "short", points: ["x"], exact: true },
  ]);
  assertEquals(scheme.map((s) => s.exact), [false, false, true]);
  assertEquals(scheme[0].topic, "Photosynthesis");
  await markCopy(ai, {
    board: "STATE",
    standard: 8,
    subject: "science",
    scheme,
    readings: [],
    agreement: [],
    memory: [],
    teacherRules: [],
  });
  const req = seen as unknown as AIRequest;
  assert(req.system.includes("mark for understanding") && req.system.includes("own words"));
  assert(!req.system.includes("strictly by the marking scheme"));
  assert(req.prompt.includes(MARKING_RULES));
  assert(MARKING_RULES.includes("Do not take marks off for wording") && MARKING_RULES.includes('"exact": true'));
  assert(MARKING_RULES.includes("any correct method") && MARKING_RULES.includes("confidence below 0.7"));
  assert(req.prompt.includes("what was missing"));
});

// ---------- pure rules ----------

Deno.test("plan subjects: Any 4 uses the chosen subjects, All and Yearly every subject of the level", () => {
  const chosen = ["history", "maths", "english", "science"];
  assertEquals(planSubjects("s_four", "school", chosen, [...SUBJECTS]), ["english", "science", "maths", "history"]);
  assertEquals(planSubjects("s_all", "school", chosen, [...SUBJECTS]), [...SUBJECTS]);
  assertEquals(planSubjects("s_yearly", "school", [], [...SUBJECTS]).length, 8);
  assertEquals(planSubjects("d_four", "degree", ["Economics", "Accounts"], ["Accounts", "Economics", "Law"]), [
    "Accounts",
    "Economics",
  ]);
});

Deno.test("rotation: next 3 subjects each day, never the same subject twice, tests first", () => {
  const rot = ["maths", "science", "english", "history"];
  const all = new Set(rot);
  let p = 0;
  const days: string[][] = [];
  for (let d = 0; d < 3; d++) {
    const r = pickSubjects(rot, p, all);
    days.push(r.subjects);
    p = r.pointer;
  }
  assertEquals(days, [["maths", "science", "english"], ["history", "maths", "science"], [
    "english",
    "history",
    "maths",
  ]]);
  // Only 2 subjects taught: 2 questions, no repeats.
  assertEquals(pickSubjects(rot, 0, new Set(["maths", "history"])).subjects, ["maths", "history"]);
  // A test in history comes first.
  assertEquals(pickSubjects(rot, 0, all, ["history"]).subjects, ["history", "maths", "science"]);
  // Nothing taught: nothing asked.
  assertEquals(pickSubjects(rot, 0, new Set()).subjects, []);
});

Deno.test("topic: weakest taught topic first, never an untaught one", () => {
  const taught = [
    { subject_key: "maths", topic: "Fractions", added_at: "2026-12-01" },
    { subject_key: "maths", topic: "Decimals", added_at: "2026-12-05" },
  ];
  const mistakes = [
    { subject_key: "maths", topic: "Algebra", lost: "x", at: "2026-12-10" }, // not taught yet: ignored
    { subject_key: "maths", topic: "Fractions: adding unlike fractions", lost: "denominators", at: "2026-12-09" },
  ];
  assertEquals(chooseTopic("maths", taught, mistakes), "Fractions");
  assertEquals(chooseTopic("maths", taught, []), "Decimals"); // newest taught
  assertEquals(chooseTopic("science", taught, mistakes), null);
});

Deno.test("repeats after 2, 5 and 10 days; done after two right answers once missed", () => {
  const base: PracticeItem = {
    id: "i",
    student_id: "s",
    kind: "practice",
    subject_key: "maths",
    topic: "Fractions",
    question: "?",
    key_points: [],
    lang: "English",
    status: "open",
    step: 0,
    times_right: 0,
    times_wrong: 0,
    due_on: null,
    last_asked_on: "2026-12-14",
    last_answered_at: null,
    last_right: null,
    created_at: "",
  };
  assertEquals(afterAnswer(base, true, "2026-12-14", "t").status, "done"); // right first time
  let it = { ...base, ...afterAnswer(base, false, "2026-12-14", "t") } as PracticeItem;
  assertEquals([it.status, it.due_on], ["repeat", "2026-12-16"]);
  it = { ...it, ...afterAnswer(it, false, "2026-12-16", "t") } as PracticeItem;
  assertEquals(it.due_on, "2026-12-21");
  it = { ...it, ...afterAnswer(it, true, "2026-12-21", "t") } as PracticeItem;
  assertEquals([it.status, it.due_on], ["repeat", "2026-12-31"]);
  it = { ...it, ...afterAnswer(it, true, "2026-12-31", "t") } as PracticeItem;
  assertEquals(it.status, "done");
});

Deno.test("dates: week starts Sunday 12 am IST; test dates and answers are read", () => {
  // Saturday 11:59 pm IST is still last week; Sunday 12:00 am IST starts a new one.
  assertEquals(weekStartIST(new Date("2026-12-19T18:29:00Z")), "2026-12-13");
  assertEquals(weekStartIST(new Date("2026-12-19T18:30:00Z")), "2026-12-20");
  assertEquals(parseDay("20 dec", "2026-12-14"), "2026-12-20");
  assertEquals(parseDay("5 jan", "2026-12-14"), "2027-01-05");
  assertEquals(parseDay("20/12", "2026-12-14"), "2026-12-20");
  assertEquals(parseDay("tomorrow", "2026-12-14"), "2026-12-15");
  assertEquals(parseDay("fractions", "2026-12-14"), null);
  assertEquals(takeStandard("maths std 8 Fractions"), { std: "8", rest: "maths Fractions" });
  assert(looksLikeAnswers("1. 3/4 is bigger 2. light is faster"));
  assert(looksLikeAnswers("Answers: chlorophyll"));
  assert(!looksLikeAnswers("What is the syllabus for the unit test?"));
});

// ---------- the 9 pm message, answers and mini-tests ----------

class FakeAI implements AIProvider {
  calls: AIRequest[] = [];
  async json<T>(req: AIRequest): Promise<T> {
    this.calls.push(req);
    if (req.purpose === "nightly_practice") {
      const subjects = [...req.prompt.matchAll(/subject_key "([^"]+)"/g)].map((m) => m[1]);
      return {
        practice: subjects.map((s) => ({ subject_key: s, question: `Q about ${s}?`, key_points: [`idea in ${s}`] })),
        parent: req.prompt.includes("Parent's question")
          ? {
            question: "Why is 3/4 bigger than 2/3?",
            key_points: ["common denominator"],
            shows: "Shows fractions sense.",
          }
          : null,
      } as T;
    }
    if (req.purpose === "practice_check") {
      return {
        results: [
          { n: 1, answered: true, right: true, feedback: "Good." },
          { n: 2, answered: true, right: false, feedback: "You said what, but not why." },
        ],
      } as T;
    }
    if (req.purpose === "paper_generate") {
      return { questions: Array.from({ length: 6 }, (_, i) => ({ question: `Mini Q${i + 1}`, type: "short" })) } as T;
    }
    if (req.purpose === "paper_key") {
      return {
        items: Array.from({ length: 6 }, (_, i) => ({ q: `Q${i + 1}`, answer: "A", points: ["idea (1)"] })),
      } as T;
    }
    throw new Error(`unexpected AI call ${req.purpose}`);
  }
}

async function world(now: Date) {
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
  // A tuition teacher (Std 8), a student and a parent on "Any 4".
  const tc = await repo.getOrCreateContact("919800000001", "Sunita");
  await repo.updateContact(tc.id, { role: "teacher", state: "t_ready" });
  const teacher = await repo.createTeacher(tc.id, { standards: [8] });
  const student = await repo.upsertStudent(teacher.id, "12", null, {
    display_name: "Riya",
    board: "STATE",
    standard: 8,
  });
  const pc = await repo.getOrCreateContact("919800000002", "Asha");
  await repo.updateContact(pc.id, { role: "parent", state: "p_ready" });
  const parent = await repo.getOrCreateParent(pc.id);
  await repo.linkParentStudent(parent.id, student.id, { subjects: ["maths", "science", "english", "history"] });
  repo.activeSubs.add(`${parent.id}:${student.id}`);
  practice.plans.set(`${parent.id}:${student.id}`, "s_four");
  practice.targetRows = [{
    parent_id: parent.id,
    wa_id: pc.wa_id,
    report_lang: "en",
    student_id: student.id,
    plan: "s_four",
  }];
  let n = 0;
  const say = async (from: string, m: Partial<InMsg>) =>
    await handleMessage({ from, id: `m${++n}`, type: "text", ...m } as InMsg, {
      repo,
      media: deps.media,
      accounts,
      businessNumber: "15556532287",
      practice,
      now: () => now,
    });
  return { repo, accounts, practice, ai, sent, deps, teacher, tc, student, parent, pc, say };
}

async function runQueued(w: Awaited<ReturnType<typeof world>>, kind: string) {
  const jobs = w.repo.jobs.filter((j) => j.kind === kind);
  w.repo.jobs = w.repo.jobs.filter((j) => !jobs.includes(j));
  for (const j of jobs) await runJob(j.kind, j.payload, w.deps);
  return jobs.length;
}

Deno.test("teacher logs taught chapters, a test and exact wording on WhatsApp", async () => {
  const w = await world(new Date("2026-12-14T06:00:00Z"));
  let out = await w.say(w.tc.wa_id, { text: "taught maths Fractions, Decimals" });
  assert(out[0].body.includes("Fractions, Decimals") && out[0].body.includes("Std 8"));
  out = await w.say(w.tc.wa_id, { text: "taught" });
  assert(out[0].body.includes("Maths: Fractions, Decimals"));
  out = await w.say(w.tc.wa_id, { text: "test science 18 dec Light, Sound" });
  assert(out[0].body.includes("Light, Sound"));
  assertEquals(w.practice.tests[0].test_on, "2026-12-18");
  // The test's chapters now count as taught for Riya.
  assertEquals((await w.practice.taught(w.student.id)).map((x) => x.topic).sort(), [
    "Decimals",
    "Fractions",
    "Light",
    "Sound",
  ]);
  out = await w.say(w.tc.wa_id, { text: "taught physics" });
  assert(out[0].body.includes("taught maths Fractions"));
  const paper = await w.repo.createPaper(w.teacher.id, {
    standard: 8,
    subject: "maths",
    batch_id: w.repo.teachers.get(w.teacher.id)!.current_batch_id,
  });
  await w.repo.updatePaper(paper.id, { scheme: [{ q: "Q2", max: 2, type: "short", points: [] }] });
  out = await w.say(w.tc.wa_id, { text: "exact 2" });
  assert(out[0].body.includes("ON"));
  assertEquals((await w.repo.getPaper(paper.id))!.scheme![0].exact, true);
});

Deno.test("9 pm message: one per family, taught topics only, repeats, answers checked, practice off", async () => {
  const now = new Date("2026-12-14T15:30:00Z"); // Monday 9 pm IST
  const w = await world(now);
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "8" }, "maths", ["Fractions"], "teacher");
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "8" }, "history", ["Mughals"], "paper");
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "8" }, "hindi", ["Kabir"], "paper"); // not in plan
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "9" }, "science", ["Atoms"], "paper"); // Std 9
  await runJob("nightly_fanout", {}, w.deps);
  assertEquals(await runQueued(w, "nightly_parent"), 1);
  assertEquals(w.sent.length, 1);
  const msg = w.sent[0].body;
  assert(msg.includes("Ask Riya tonight") && msg.includes("Why is 3/4 bigger"));
  assert(
    msg.includes("1. Maths (Fractions): Q about maths?") && msg.includes("2. History (Mughals): Q about history?"),
  );
  assert(!msg.includes("Hindi") && !msg.includes("Atoms")); // outside the plan / not taught in Std 8
  assert(msg.includes("Stuck on homework") && msg.includes("practice off"));
  const set = [...w.practice.sets.values()][0];
  assert(set.delivered && set.item_ids.length === 2);

  // Running again the same evening sends nothing new.
  await runJob("nightly_parent", { parent_id: w.parent.id, wa_id: w.pc.wa_id, lang: "en", students: [] }, w.deps);
  assertEquals(w.sent.length, 1);

  // Riya replies: Q1 right, Q2 wrong -> Q2 comes back in 2 days.
  let out = await w.say(w.pc.wa_id, { text: "1. 3/4 because 9/12 > 8/12\n2. Akbar" });
  assertEquals(out, []);
  await runQueued(w, "practice_check");
  const reply = w.sent.at(-1)!.body;
  assert(reply.includes("1. ✓ Good.") && reply.includes("2. ✗ You said what, but not why. (it comes back in 2 days)"));
  const items = await w.practice.getItems(set.item_ids);
  assertEquals(items.map((i) => i.status), ["done", "repeat"]);
  assertEquals(items[1].due_on, "2026-12-16");

  // A question that is not an answer still goes to the study helper.
  out = await w.say(w.pc.wa_id, { text: "What should Riya study this week?" });
  assert(w.repo.jobs.some((j) => j.kind === "assistant_reply"));

  // Two days later the missed history question is asked again on history's turn.
  const later = new Date("2026-12-16T15:30:00Z");
  w.deps.now = () => later;
  w.practice.clock = () => later.toISOString();
  w.practice.states.set(w.student.id, {
    student_id: w.student.id,
    rotation: ["english", "science", "maths", "history"],
    pointer: 3,
    parent_turn: 1,
  });
  await runJob("nightly_fanout", {}, w.deps);
  await runQueued(w, "nightly_parent");
  assert(w.sent.at(-1)!.body.includes("History (Mughals): Q about history?"));
  assertEquals(w.ai.calls.filter((c) => c.purpose === "nightly_practice").at(-1)!.prompt.includes('"history"'), false);

  // Practice off: no more messages.
  out = await w.say(w.pc.wa_id, { text: "practice off" });
  assert(out[0].body.includes("No more 9 pm"));
  assertEquals((await w.practice.targets()).length, 0);
});

Deno.test("Sunday message adds what improved and the mini-test; countdown before a logged test", async () => {
  const sunday = new Date("2026-12-20T15:30:00Z"); // Sunday 9 pm IST
  const w = await world(sunday);
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "8" }, "maths", ["Fractions"], "teacher");
  await w.practice.addTest({ teacher_id: w.teacher.id, standard: "8" }, "science", "2026-12-23", ["Light", "Sound"]);
  const [item] = await w.practice.createItems([{
    student_id: w.student.id,
    kind: "practice",
    subject_key: "maths",
    topic: "Fractions",
    question: "Old?",
    key_points: [],
    lang: "English",
    last_asked_on: "2026-12-17",
  }]);
  await w.practice.updateItem(item.id, {
    last_answered_at: "2026-12-18T10:00:00Z",
    last_right: true,
    times_wrong: 1,
    step: 2,
    status: "repeat",
    due_on: "2026-12-30",
  });
  await runJob("nightly_fanout", {}, w.deps);
  await runQueued(w, "nightly_parent");
  const msg = w.sent[0].body;
  assert(msg.includes("Science test on") && msg.includes("revise"));
  assert(msg.includes("This week Riya got 1 of 1 practice answers right, and fixed 1 of 1 repeated mistakes"));
  assert(msg.includes("This week's mini-test for Riya is ready"));
  // The test subject comes first tonight.
  assert(/1\. Science \((Light|Sound)\)/.test(msg));

  // Template form: four one-line parameters.
  const params = nightlyParams("en", [{
    child: "Riya",
    parentAsk: { subject: "Maths", question: "Why?\nReally", key_points: ["a"], shows: "" },
    practice: [{ subject: "Maths", topic: "F", question: "Q1" }],
    countdown: null,
    homework: true,
    week: null,
    miniTestReady: false,
  }], false);
  assertEquals(params.length, 4);
  assert(params.every((p) => !p.includes("\n")));
  assertEquals(nightlyTemplateName("nightly_practice", params), "nightly_practice");
  // The homework nudge stays out of the template (it would make Meta call it Marketing).
  assertEquals(params[3], "Nothing else today.");

  // Two or three children: a line each (nightly_practice_2 / _3); a child with nothing there says so.
  const kid = (child: string, ask: boolean) => ({
    child,
    parentAsk: ask ? { subject: "Maths", question: `Q for ${child}`, key_points: [], shows: "" } : null,
    practice: [{ subject: "Science", topic: "L", question: `P for ${child}` }],
    countdown: null,
    homework: false,
    week: null,
    miniTestReady: false,
  });
  const two = nightlyParams("en", [kid("Riya", true), kid("Aarav", false)], false);
  assertEquals(two, [
    "Riya, Aarav",
    "Riya (Maths): Q for Riya",
    "Aarav: nothing new tonight.",
    "Riya: 1. Science: P for Riya",
    "Aarav: 2. Science: P for Aarav",
    "Nothing else today.",
  ]);
  assertEquals(nightlyTemplateName("nightly_practice", two), "nightly_practice_2");
  const three = nightlyParams("mr", [kid("Riya", true), kid("Aarav", true), kid("Sia", true)], false);
  assertEquals([three.length, nightlyTemplateName("nightly_practice", three)], [8, "nightly_practice_3"]);
  // Five children share the one-line shape.
  const five = nightlyParams("en", ["A", "B", "C", "D", "E"].map((c) => kid(c, true)), false);
  assertEquals([five.length, nightlyTemplateName("nightly_practice", five)], [4, "nightly_practice"]);
  assert(five[1].includes(" | "));
});

Deno.test("weekly mini-test: one a week, made from taught topics, photos become the mini-test copy", async () => {
  const now = new Date("2026-12-15T10:00:00Z"); // Tuesday
  const w = await world(now);
  let out = await w.say(w.pc.wa_id, { text: "mini test" });
  assert(out[0].body.includes("nothing taught yet"));
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "8" }, "maths", ["Fractions"], "teacher");
  await w.practice.addTaught({ teacher_id: w.teacher.id, standard: "8" }, "science", ["Light"], "teacher");
  out = await w.say(w.pc.wa_id, { text: "mini test" });
  assertEquals(out[0].kind, "list");
  out = await w.say(w.pc.wa_id, { type: "interactive", replyId: "mini:maths" });
  assert(out[0].body.includes("Maths mini-test"));
  await runQueued(w, "mini_test_make");
  const mt = [...w.practice.minis.values()][0];
  assertEquals([mt.status, mt.week_start, mt.scheme?.length], ["sent", "2026-12-13", 4]);
  assert(w.sent.at(-1)!.body.includes("Riya's mini-test: Maths, 10 marks") && w.sent.at(-1)!.body.includes("Mini Q1"));
  assert(w.ai.calls.some((c) => c.purpose === "paper_generate" && c.prompt.includes("Fractions")));

  // A second request in the same week.
  out = await w.say(w.pc.wa_id, { text: "mini test" });
  assert(out[0].body.includes("This week's mini-test is used. A new one opens on Sunday."));

  // Photos of the answers become a copy marked against the mini-test's key.
  out = await w.say(w.pc.wa_id, { type: "image", mediaId: "img1" });
  const copy = [...w.repo.copies.values()].find((c) => c.mini_test_id === mt.id)!;
  assert(copy && copy.subject === "maths" && out[0].body.includes("12"));
  assertEquals(w.practice.minis.get(mt.id)!.status, "submitted");
  await w.say(w.pc.wa_id, { text: "done" });
  assert(w.repo.jobs.some((j) => j.kind === "mark_copy" && j.payload.copy_id === copy.id));
});

Deno.test("a checked copy's topics count as taught for its class; mini-test copies don't", async () => {
  const { recordCopyTopics } = await import("../supabase/functions/_shared/practice_jobs.ts");
  const w = await world(new Date("2026-12-14T06:00:00Z"));
  const paper = await w.repo.createPaper(w.teacher.id, { standard: 8, subject: "science", title: "Unit test 2" });
  const scheme = [
    { q: "1", max: 2, type: "short", points: [], topic: "Light" },
    { q: "2", max: 2, type: "short", points: [], topic: "Light" },
    { q: "3", max: 2, type: "short", points: [] },
  ];
  const copy = await w.repo.createCopy({ uploaded_by: w.tc.id, paper_id: paper.id, student_id: w.student.id });
  await recordCopyTopics(copy, paper, scheme, w.deps);
  assertEquals((await w.practice.taught(w.student.id)).map((x) => x.topic), ["Light"]);
  // Without topics, the paper's title stands in.
  const p2 = await w.repo.createPaper(w.teacher.id, { standard: 8, subject: "maths", title: "Fractions test" });
  await recordCopyTopics(copy, p2, [{ q: "1", max: 1, type: "short", points: [] }], w.deps);
  assert((await w.practice.taught(w.student.id)).some((x) => x.topic === "Fractions test"));
  const before = w.practice.taughtRows.length;
  await recordCopyTopics({ ...copy, mini_test_id: "mini-1" }, null, scheme, w.deps);
  assertEquals(w.practice.taughtRows.length, before);
});
