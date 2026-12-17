// 17 Dec (owner): free trials for a class, a school or college, or a parent, with every feature on; every family of
// a trial class or school (and a trial parent's children) has the Complete plan until the trial ends.

import { deepStrictEqual as assertEquals, ok as assert, rejects as assertRejects } from "node:assert";
import { endTrial, extendTrial, listTrials, startTrial, type TrialDeps } from "../supabase/functions/_shared/trials.ts";
import { addStaff, seatState } from "../supabase/functions/_shared/staff.ts";
import { checkCopyLimit } from "../supabase/functions/_shared/conversation.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryStaff } from "./memory_staff.ts";
import { MemoryUsers } from "./memory_users.ts";

const NOW = new Date("2026-12-17T12:00:00Z");

function setup() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const scans = new MemoryScans(repo, () => NOW);
  const trials = new MemTrials(repo, scans, () => NOW, accounts);
  const staff = new MemoryStaff(repo, () => NOW);
  const d: TrialDeps = {
    repo,
    trials,
    scans,
    staff,
    now: NOW,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
  };
  return { repo, accounts, trials, staff, d };
}

async function family(repo: MemoryRepo, phone: string, studentId: string) {
  const c = await repo.getOrCreateContact(phone, "Parent");
  await repo.updateContact(c.id, { role: "parent" });
  const p = await repo.getOrCreateParent(c.id);
  await repo.linkParentStudent(p.id, studentId, { subjects: [] });
  return p;
}

Deno.test("class trial: every add-on on, families covered (joiners too), staff open; ending keeps what was paid", async () => {
  const { repo, trials, staff, d } = setup();
  const made = await startTrial(
    { kind: "class", teacher_name: "Sunita Patil", class_name: "Patil Classes", phone: "9820011111", roll_list: "1-3" },
    "admin1",
    d,
  );
  assert(made.link?.startsWith("https://flairbary.in/class.html#t="));
  const teacher = [...repo.teachers.values()][0] as {
    id: string;
    plan: string;
    paper_maker_until?: string;
    lesson_planner_until?: string | null;
  };
  assertEquals([teacher.plan, teacher.paper_maker_until, teacher.lesson_planner_until], [
    "pro",
    made.trial.ends_at,
    made.trial.ends_at,
  ]);

  const [s1, s2] = [...repo.students.values()];
  const p1 = await family(repo, "919800000001", s1.id);
  // A family who links after the trial started: covered by the next cover (the database does it on insert).
  const p2 = await family(repo, "919800000002", s2.id);
  assertEquals(await trials.cover(made.trial.id), 2);
  assert(await repo.hasActiveSubscription(p1.id, s1.id));
  assert(await repo.hasActiveSubscription(p2.id, s2.id));

  // Staff added during the trial have access until it ends.
  const users = new MemoryUsers(repo);
  const added = await addStaff(
    { repo, users, store: staff, siteUrl: "x", now: NOW, seatUntil: "2026-12-24" },
    {
      owner_teacher_id: teacher.id,
    },
    teacher as never,
    { name: "Ravi", phone: "9820033333" },
  );
  assert(seatState(await staff.seatOf(added.teacher_id), NOW).active);

  const list = await listTrials(d);
  assertEquals([list[0].kind, list[0].families], ["class", 2]);

  await extendTrial(made.trial.id, 7, d);
  assertEquals(trials.subs[0].until, (await trials.get(made.trial.id))!.ends_at);

  // Teacher Pro paid until next year is kept when the trial ends; the trial's add-ons and family plans end.
  await repo.updateTeacher(teacher.id, { plan_until: "2027-12-01T00:00:00Z" } as never);
  await endTrial(made.trial.id, d);
  const after = repo.teachers.get(teacher.id) as typeof teacher & { plan_until: string };
  assertEquals([after.plan, after.plan_until, after.paper_maker_until, after.lesson_planner_until], [
    "pro",
    "2027-12-01T00:00:00Z",
    null,
    null,
  ]);
  assert(!(await repo.hasActiveSubscription(p1.id, s1.id)));
});

Deno.test("school trial: all standards, copies checked straight away with no monthly cap, families covered", async () => {
  const { repo, accounts, d } = setup();
  const pc = await repo.getOrCreateContact("919820055555", "Principal Rao");
  const inst = accounts.addInstitution("school", "Vidya Mandir", pc.id);
  const div = accounts.addDivision(inst.id, "8", "A");
  const st = await accounts.upsertDivisionStudent(div.id, "1", { standard: 8 });
  const p = await family(repo, "919800000003", st.id);
  await assertRejects(() => startTrial({ kind: "school" }, "admin1", d), /Choose the school/);
  const made = await startTrial({ kind: "school", institution_id: inst.id, days: 10 }, "admin1", d);
  assertEquals([made.link, made.trial.kind, (made.trial as { families: number }).families], [null, "school", 1]);
  assertEquals(accounts.institutions.get(inst.id)!.trial_until, made.trial.ends_at);
  assert(await repo.hasActiveSubscription(p.id, st.id));

  // A copy of a student without a plan: no monthly cap reached, and checked straight away.
  const st2 = await accounts.upsertDivisionStudent(div.id, "2", { standard: 8 });
  const tc = await repo.getOrCreateContact("919820077777", "Teacher");
  const teacher = await repo.createTeacher(tc.id, { institution_id: inst.id, current_division_id: div.id } as never);
  const copy = await repo.createCopy(
    { uploaded_by: tc.id, source: "teacher", paper_id: null, student_id: st2.id, page_paths: [] } as never,
  );
  assertEquals(await checkCopyLimit(teacher, copy.id, "2", { repo, accounts, now: () => NOW }, div.id), null);
  assertEquals(repo.copies.get(copy.id)!.priority, "instant");

  await endTrial(made.trial.id, d);
  assertEquals(accounts.institutions.get(inst.id)!.trial_until, null);
  assert(!(await repo.hasActiveSubscription(p.id, st.id)));
});

Deno.test("parent trial: the Complete plan for each of their children", async () => {
  const { repo, d } = setup();
  const tc = await repo.getOrCreateContact("919820011111", "T");
  const t = await repo.createTeacher(tc.id, {});
  const a = await repo.upsertStudent(t.id, "1", null, {});
  const b = await repo.upsertStudent(t.id, "2", null, {});
  const p = await family(repo, "919800000009", a.id);
  await repo.linkParentStudent(p.id, b.id, { subjects: [] });
  await assertRejects(() => startTrial({ kind: "parent", parent: "9811111111" }, "admin1", d), /No parent/);
  const made = await startTrial({ kind: "parent", parent: "98000 00009" }, "admin1", d);
  assertEquals((made.trial as { families: number }).families, 2);
  assert(await repo.hasActiveSubscription(p.id, b.id));
});
