// 18 Dec: one tuition teacher, several batches ("Std 8", "Std 9", "Std 8 Evening"). Each batch has its own roll list
// (the same roll numbers allowed), papers, results, chapters taught, tests and parents' join link; the teacher
// switches batch; staff see only their subjects.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";
import { MemoryParents } from "./memory_parents.ts";
import { MemoryStaff } from "./memory_staff.ts";

const NOW = new Date("2026-12-18T10:00:00Z");

function setup() {
  const repo = new MemoryRepo();
  const scans = new MemoryScans(repo, () => NOW);
  const practice = new MemoryPractice(repo);
  const asked: string[] = [];
  const stores = {
    accounts: new MemoryAccounts(repo),
    trials: new MemTrials(repo, scans, () => NOW),
    users: new MemoryUsers(repo, () => NOW),
    parents: new MemoryParents(repo, () => NOW),
    staff: new MemoryStaff(repo),
  };
  const d = (): AccountDeps => ({
    repo,
    scans,
    practice,
    ...stores,
    ip: "1.2.3.4",
    now: NOW,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
    syllabus: async (_b, std, subject) => {
      asked.push(`${std} ${subject}`);
      return std === "9" ? ["Polynomials"] : ["Ratio"];
    },
  });
  return { repo, practice, d, asked };
}

type Me = {
  teacher: { batch_id: string; standard: number; batches: { id: string; name: string; join_link: string }[] };
};

Deno.test("batches: own roll lists, papers, results, Planner and join links; switching batch", async () => {
  const { repo, d, asked } = setup();
  const s = await accountAction("signup", {
    name: "Sunita Patil",
    class_name: "Patil Classes",
    phone: "98200 11111",
    email: "sunita@example.com",
    password: "chalk and board",
    board: "STATE",
    standards: [8, 9],
    agree: true,
  }, d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, d());

  // One batch per standard to start with; the teacher works on the first.
  let me = await call("me") as Me;
  assertEquals(me.teacher.batches.map((x) => x.name), ["Std 8", "Std 9"]);
  assert(me.teacher.batches[0].join_link.startsWith("https://flairbary.in/join.html?code="));
  assert(me.teacher.batches[0].join_link !== me.teacher.batches[1].join_link);
  const [std8, std9] = me.teacher.batches;

  // A second Std 8 batch; adding it switches to it.
  const evening = await call("t_batch_save", { name: "Std 8 Evening", standard: 8 }) as { id: string };
  await rejects(() => call("t_batch_save", { name: "std 8 evening", standard: 8 }), /already have a batch/);
  me = await call("me") as Me;
  assertEquals([me.teacher.batch_id, me.teacher.standard], [evening.id, 8]);

  // The same roll numbers in two batches are different students.
  await call("students_save", { text: "1 Om\n2 Isha" });
  await call("t_class_switch", { batch_id: std8.id });
  await call("students_save", { text: "1 Aarav\n2 Riya\n3 Sana" });
  const info8 = await call("info") as { students: { roll: string; name: string }[]; papers: unknown[] };
  assertEquals(info8.students.map((x) => x.name), ["Aarav", "Riya", "Sana"]);

  // Papers belong to the batch they were set for.
  const p8 = await call("paper_new", { question_pages: 1, key_pages: 0, subject: "maths" }) as { paper_id: string };
  await call("t_class_switch", { batch_id: evening.id });
  const infoEve = await call("info") as { students: { name: string }[]; papers: { id: string }[] };
  assertEquals([infoEve.students.map((x) => x.name), infoEve.papers.length], [["Om", "Isha"], 0]);
  await call("t_class_switch", { batch_id: std8.id });
  assertEquals((await call("info") as { papers: { id: string }[] }).papers.map((x) => x.id), [p8.paper_id]);

  // A marked copy in Std 8 shows on Std 8's Today only.
  const aarav = (await call("info") as { students: { id: string; roll: string }[] }).students[0];
  const copy = await repo.createCopy({
    uploaded_by: [...repo.teachers.values()][0].contact_id,
    source: "teacher",
    paper_id: p8.paper_id,
    student_id: aarav.id,
    page_paths: ["x.jpg"],
  });
  await repo.updateCopy(copy.id, { status: "done", total: 2, max_total: 10, result: { marks: [] } as never });
  type Home = { roster: number; needs_help: { roll: string }[]; trend: unknown[]; latest: unknown };
  const home8 = await call("t_home") as Home;
  assertEquals([home8.roster, home8.needs_help.map((x) => x.roll), home8.trend.length], [3, ["1"], 1]);
  await call("t_class_switch", { batch_id: evening.id });
  const homeEve = await call("t_home") as Home;
  assertEquals([homeEve.roster, homeEve.needs_help, homeEve.trend, homeEve.latest], [2, [], [], null]);
  await call("t_class_switch", { batch_id: std8.id });

  // Planner: Std 9's chapters come from the Std 9 syllabus; tests are kept per batch.
  await call("t_class_switch", { batch_id: std9.id });
  assertEquals((await call("syllabus", { subject: "maths" }) as { topics: string[] }).topics, ["Polynomials"]);
  await call("test_add", { subject: "maths", date: "2026-12-28", chapters: "Polynomials" });
  await call("t_class_switch", { batch_id: std8.id });
  await call("test_add", { subject: "science", date: "2026-12-22", chapters: "Light" });
  assertEquals((await call("taught") as { tests: { subject_key: string }[] }).tests.map((x) => x.subject_key), [
    "science",
  ]);
  const home = await call("t_home") as { tests: { subject_key: string }[] };
  assertEquals(home.tests.map((x) => x.subject_key), ["science"]);
  assertEquals(asked, ["9 Mathematics"]);

  // Switching to a batch that isn't yours is refused; a batch can be renamed or removed (not the last one).
  await rejects(() => call("t_class_switch", { batch_id: "nope" }), /Choose one of your batches/);
  await call("t_batch_save", { id: evening.id, name: "Std 8 B", standard: 8 });
  await call("t_batch_remove", { id: std9.id });
  me = await call("me") as Me;
  assertEquals(me.teacher.batches.map((x) => x.name), ["Std 8", "Std 8 B"]);
  // The class's standards follow its batches.
  assertEquals([...repo.teachers.values()][0].standards, [8]);

  // Lesson plans aren't on the free plan.
  await rejects(() => call("lesson_plan", { subject: "maths", chapter: "Ratio" }), /add-on/);
});

Deno.test("WhatsApp: parents join a batch by its link, or pick the batch from the class's older link", async () => {
  const { handleMessage } = await import("../supabase/functions/_shared/conversation.ts");
  const { repo } = setup();
  const accounts = new MemoryAccounts(repo);
  const media = new (await import("./memory_repo.ts")).MemoryMedia();
  const tc = await repo.getOrCreateContact("919820011111", "Sunita");
  await repo.updateContact(tc.id, { role: "teacher", state: "t_ready" });
  const teacher = await repo.createTeacher(tc.id, {
    display_name: "Patil Classes",
    standards: [8, 9],
    boards: ["STATE"],
  });
  const b8 = await repo.createBatch(teacher.id, { name: "Std 8", standard: 8, board: "STATE" });
  const b9 = await repo.createBatch(teacher.id, { name: "Std 9", standard: 9, board: "STATE" });
  let n = 0;
  const send = (from: string, m: Record<string, unknown>) =>
    handleMessage({ from, id: `m${++n}`, type: "text", ...m } as never, {
      repo,
      media,
      accounts,
      businessNumber: "1555",
      now: () => NOW,
    });
  const join = async (from: string, code: string, pickBatch?: string) => {
    await send(from, { text: `JOIN ${code}` });
    await send(from, { type: "interactive", replyId: "ui_lang:en" });
    const asked = await send(from, { type: "interactive", replyId: "consent:yes" });
    if (pickBatch) {
      assert(asked[0].body!.includes("Which batch"));
      await send(from, { type: "interactive", replyId: `batch:${pickBatch}` });
    }
    await send(from, { text: "1" }); // roll 1
    await send(from, { text: "Riya" });
    return await send(from, { type: "interactive", replyId: "board:STATE" }); // no standard question: the batch knows
  };
  // Roll 1 of Std 9 by the batch's own link; roll 1 of Std 8 by the class's older link, picking the batch.
  await join("919800000001", b9.join_code);
  await join("919800000002", teacher.consent_link_code, b8.id);
  const kids = [...repo.students.values()].filter((x) => x.roll_no === "1");
  assertEquals(kids.map((k) => [k.batch_id, k.standard]).sort(), [[b8.id, 8], [b9.id, 9]].sort());

  // The teacher switches batch on WhatsApp and gets that batch's parent link.
  const out = await send("919820011111", { text: "class std 9" });
  assert(out[0].body!.includes("Std 9") && out[0].body!.includes(b9.join_code));
  assertEquals(repo.teachers.get(teacher.id)!.current_batch_id, b9.id);
});
