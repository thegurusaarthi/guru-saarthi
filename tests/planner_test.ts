// 18 Dec: the Planner works on the standard the teacher chooses (a tuition teacher with Std 8 and 9 can plan for
// both), staff see only their subjects, and Today lists every standard's tests.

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

Deno.test("Planner: choose the standard; tests and chapters are kept per standard; Today shows all", async () => {
  const repo = new MemoryRepo();
  const scans = new MemoryScans(repo, () => NOW);
  const practice = new MemoryPractice(repo);
  const asked: string[] = [];
  const accounts = new MemoryAccounts(repo);
  const trials = new MemTrials(repo, scans, () => NOW);
  const users = new MemoryUsers(repo, () => NOW);
  const parents = new MemoryParents(repo, () => NOW);
  const staff = new MemoryStaff(repo);
  const d = (): AccountDeps => ({
    repo,
    accounts,
    scans,
    trials,
    users,
    parents,
    practice,
    staff,
    ip: "1.2.3.4",
    now: NOW,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
    syllabus: async (_b, std, subject) => {
      asked.push(`${std} ${subject}`);
      return std === "9" ? ["Polynomials"] : ["Ratio"];
    },
  });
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

  // Std 9 chapters come from the Std 9 syllabus; a standard the teacher doesn't teach falls back to the first.
  assertEquals((await call("syllabus", { subject: "maths", standard: 9 }) as { topics: string[] }).topics, [
    "Polynomials",
  ]);
  assertEquals((await call("syllabus", { subject: "maths", standard: 11 }) as { topics: string[] }).topics, ["Ratio"]);
  assertEquals(asked, ["9 Mathematics", "8 Mathematics"]);

  await call("test_add", { subject: "maths", date: "2026-12-28", chapters: "Polynomials", standard: 9 });
  await call("test_add", { subject: "science", date: "2026-12-22", chapters: "Light", standard: 8 });
  const t9 = await call("taught", { standard: 9 }) as { tests: { subject_key: string }[]; taught: { topic: string }[] };
  const t8 = await call("taught", { standard: 8 }) as { tests: { subject_key: string }[] };
  assertEquals([t9.tests.map((x) => x.subject_key), t8.tests.map((x) => x.subject_key)], [["maths"], ["science"]]);
  assert(t9.taught.some((x) => x.topic === "Polynomials"));

  // Today: both standards' tests, soonest first, each marked with its standard.
  const home = await call("t_home") as { tests: { subject_key: string; standard: number | null }[] };
  assertEquals(home.tests.map((x) => [x.subject_key, x.standard]), [["science", 8], ["maths", 9]]);

  // Lesson plans aren't on the free plan.
  await rejects(() => call("lesson_plan", { subject: "maths", chapter: "Polynomials", standard: 9 }), /add-on/);
});
