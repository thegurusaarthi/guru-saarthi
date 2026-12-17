// Website accounts: sign-up for tuition teachers, sign-in, one-time password links, and the signed-in API.

import { MemoryStaff } from "./memory_staff.ts";
import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import { classAction, createTrial } from "../supabase/functions/_shared/trials.ts";
import {
  AuthError,
  cleanUserPhone,
  newLoginLink,
  phoneOfWaId,
  userPasswordProblem,
} from "../supabase/functions/_shared/user_auth.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";
import { MemoryParents } from "./memory_parents.ts";

const NOW = new Date("2026-12-17T10:00:00Z");
const assertRejects = (fn: () => Promise<unknown>, cls?: unknown) => rejects(fn, cls as never) as Promise<void>;

function setup(now = NOW) {
  const clock = { now };
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const scans = new MemoryScans(repo, () => clock.now);
  const trials = new MemTrials(repo, scans, () => clock.now);
  const users = new MemoryUsers(repo, () => clock.now);
  const practice = new MemoryPractice(repo);
  const d = (ip = "1.2.3.4"): AccountDeps => ({
    repo,
    accounts,
    scans,
    trials,
    users,
    parents: new MemoryParents(repo, () => clock.now),
    practice,
    staff: new MemoryStaff(repo),
    ip,
    now: clock.now,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
  });
  return { repo, accounts, scans, trials, users, practice, d, clock };
}

const SIGNUP = {
  name: "Sunita Patil",
  class_name: "Patil Classes",
  phone: "98200 11111",
  email: "Sunita@Example.com",
  password: "chalk and board",
  board: "STATE",
  standards: [8, 9],
  agree: true,
};

Deno.test("account helpers: phone numbers, passwords", () => {
  assertEquals(cleanUserPhone("098200 11111"), "919820011111");
  assertEquals(cleanUserPhone("+91 98200-11111"), "919820011111");
  assert(cleanUserPhone("", false) === null);
  assert(throws(() => cleanUserPhone("12345")));
  assertEquals(phoneOfWaId("web:919820011111"), "919820011111");
  assertEquals(phoneOfWaId("web:abcdef0123456789"), null);
  assert(userPasswordProblem("short"));
  assert(userPasswordProblem("12345678"));
  assertEquals(userPasswordProblem("chalk and board"), null);
});

function throws(fn: () => unknown) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

Deno.test("teacher sign-up, sign-in by email or phone, lock after wrong passwords, sign-out", async () => {
  const { repo, users, d, clock } = setup();
  await assertRejects(() => accountAction("signup", { ...SIGNUP, agree: false }, d()), AuthError);
  await assertRejects(() => accountAction("signup", { ...SIGNUP, password: "short" }, d()), AuthError);
  const s = await accountAction("signup", SIGNUP, d()) as { token: string };
  assert(/^[0-9a-f]{48}$/.test(s.token));
  const contact = [...repo.contacts.values()][0];
  assertEquals(contact.wa_id, "web:919820011111");
  const teacher = [...repo.teachers.values()][0];
  assertEquals([teacher.plan, teacher.display_name, teacher.standards], ["free", "Patil Classes", [8, 9]]);

  const me = await accountAction("me", { s: s.token }, d()) as {
    roles: string[];
    email: string;
    teacher: { class_name: string; plan: { name: string; copies_allowed: number } };
  };
  assertEquals(me.roles, ["teacher"]);
  assertEquals(me.email, "sunita@example.com");
  assertEquals(me.teacher.class_name, "Patil Classes");
  assertEquals([me.teacher.plan.name, me.teacher.plan.copies_allowed], ["Free", 150]);

  // The same email or phone can't sign up twice; neither can a number already on Flairbary.
  await assertRejects(() => accountAction("signup", { ...SIGNUP, phone: "9820022222" }, d()), AuthError);
  await assertRejects(() => accountAction("signup", { ...SIGNUP, email: "b@example.com" }, d()), AuthError);
  await repo.getOrCreateContact("919820033333", "Someone on WhatsApp");
  await assertRejects(
    () => accountAction("signup", { ...SIGNUP, email: "c@example.com", phone: "9820033333" }, d()),
    AuthError,
  );

  // Sign in by email or by mobile number.
  const a = await accountAction("signin", { id: "SUNITA@example.com", password: "chalk and board" }, d()) as {
    token: string;
  };
  const b = await accountAction("signin", { id: "98200 11111", password: "chalk and board" }, d()) as {
    token: string;
  };
  assert(a.token !== b.token);

  // Five wrong passwords lock the account for 15 minutes, even with the right password.
  for (let i = 0; i < 5; i++) {
    await assertRejects(() => accountAction("signin", { id: "9820011111", password: "wrong one!" }, d("9.9.9.9")));
  }
  await assertRejects(() => accountAction("signin", { id: "9820011111", password: "chalk and board" }, d()));
  clock.now = new Date(NOW.getTime() + 16 * 60_000);
  await accountAction("signin", { id: "9820011111", password: "chalk and board" }, d());

  // Signing out ends that session only; "everywhere" ends all of them.
  await accountAction("signout", { s: a.token }, d());
  await assertRejects(() => accountAction("me", { s: a.token }, d()), AuthError);
  await accountAction("me", { s: b.token }, d());
  await accountAction("signout", { s: b.token, everywhere: true }, d());
  assertEquals([...users.sessions.values()].length, 0);
});

Deno.test("sign-ups from one network address are limited", async () => {
  const { d } = setup();
  for (let i = 0; i < 5; i++) {
    await accountAction("signup", { ...SIGNUP, email: `t${i}@example.com`, phone: `98200${10000 + i}` }, d());
  }
  await assertRejects(
    () => accountAction("signup", { ...SIGNUP, email: "t9@example.com", phone: "9820019999" }, d()),
    AuthError,
  );
  await accountAction("signup", { ...SIGNUP, email: "t9@example.com", phone: "9820019999" }, d("5.6.7.8"));
});

Deno.test("parents and school staff set a password from a one-time link", async () => {
  const { repo, accounts, users, d } = setup();
  const pc = await repo.getOrCreateContact("919820044444", "Meera Joshi");
  const parent = await repo.getOrCreateParent(pc.id);
  const { link } = await newLoginLink(users, pc.id, "admin:a1", "https://flairbary.in", NOW);
  assert(link.startsWith("https://flairbary.in/login.html#k="));
  const k = link.split("#k=")[1];

  const info = await accountAction("link_info", { k }, d()) as { name: string; phone: string; has_password: boolean };
  assertEquals([info.name, info.phone, info.has_password], ["Meera Joshi", "919820044444", false]);
  await assertRejects(() => accountAction("link_set", { k, password: "short" }, d()), AuthError);
  const s = await accountAction("link_set", { k, password: "mango season", email: "" }, d()) as { token: string };
  await assertRejects(() => accountAction("link_set", { k, password: "mango season" }, d()), AuthError); // used

  const me = await accountAction("me", { s: s.token }, d()) as { roles: string[]; whatsapp: boolean };
  assertEquals(me.roles, ["parent"]);
  assertEquals(me.whatsapp, true);
  await accountAction("signin", { id: "9820044444", password: "mango season" }, d());

  // Without a plan the parent's page is locked, but they can still sign in.
  const home = await accountAction("p_home", { s: s.token }, d()) as { locked: boolean };
  assertEquals(home.locked, true);
  assert(parent.id);
  // A parent is not a teacher.
  await assertRejects(() => accountAction("t_home", { s: s.token }, d()), AuthError);

  // A Principal opens the school's page.
  const head = await repo.getOrCreateContact("919820055555", "Principal Rao");
  const inst = accounts.addInstitution("school", "Vidya Mandir", head.id);
  accounts.addDivision(inst.id, "8", "A");
  const l2 = await newLoginLink(users, head.id, "admin:a1", "https://flairbary.in", NOW);
  const s2 = await accountAction("link_set", { k: l2.link.split("#k=")[1], password: "assembly hall" }, d()) as {
    token: string;
  };
  const ih = await accountAction("i_home", { s: s2.token }, d()) as { title: string; divisions: unknown[] };
  assertEquals(ih.title, "Vidya Mandir");
  assert(Array.isArray(ih.divisions));
  assert(inst.id);
});

Deno.test("a signed-in teacher uses the class tools, sees the home screen and one student", async () => {
  const { repo, d } = setup();
  const s = await accountAction("signup", SIGNUP, d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, d());

  const empty = await call("t_home") as { steps: { roll_list: number; papers: number }; latest: unknown };
  assertEquals([empty.steps.roll_list, empty.steps.papers, empty.latest], [0, 0, null]);

  await call("students_save", { text: "1 Aarav\n2 Riya\n3 Sana\n4 Om" });
  const p = await call("paper_new", { question_pages: 1, key_pages: 0, subject: "maths" }) as { paper_id: string };
  await repo.updatePaper(p.paper_id, {
    scheme: [
      { q: "1", max: 4, type: "short", points: ["a"], topic: "Ratio" },
      { q: "2", max: 6, type: "long", points: ["b"], topic: "Percentages" },
    ],
  });
  await call("scheme_save", { paper_id: p.paper_id });
  const info = await call("info") as { class: { class_name: string }; students: { id: string; roll: string }[] };
  assertEquals(info.class.class_name, "Patil Classes");
  const teacher = [...repo.teachers.values()][0];
  const scores: [string, number, number][] = [["1", 4, 6], ["2", 2, 1], ["3", 3, 2], ["4", 1, 1]];
  for (const [roll, a, b] of scores) {
    const st = info.students.find((x) => x.roll === roll)!;
    const c = await repo.createCopy({
      uploaded_by: teacher.contact_id,
      source: "teacher",
      paper_id: p.paper_id,
      student_id: st.id,
      page_paths: ["x.jpg"],
    });
    await repo.updateCopy(c.id, {
      status: "done",
      total: a + b,
      max_total: 10,
      result: {
        marks: [
          { q: "1", awarded: a, max: 4, confidence: 0.9, lost: "", good: "", needs_teacher: false },
          { q: "2", awarded: b, max: 6, confidence: 0.9, lost: "", good: "", needs_teacher: roll === "4" },
        ],
        total: a + b,
        max_total: 10,
        weakest_topic: "Percentages",
        needs_teacher: roll === "4",
      } as never,
    });
  }
  const home = await call("t_home") as {
    steps: { roll_list: number; scheme_approved: boolean; scanned: boolean };
    latest: { average_pct: number; dots: { roll: string; pct: number }[] };
    topics: { topic: string; score_pct: number }[];
    to_confirm: number;
    class: { plan: { name: string } };
  };
  assertEquals([home.steps.roll_list, home.steps.scheme_approved, home.steps.scanned], [4, true, true]);
  assertEquals(home.latest.dots.map((x) => x.roll), ["4", "2", "3", "1"]); // lowest first
  assertEquals(home.latest.average_pct, 50);
  assertEquals(home.topics[0].topic, "Percentages"); // most marks lost
  assertEquals(home.topics.find((t) => t.topic === "Ratio")!.score_pct, 63);
  assertEquals(home.to_confirm, 1);
  // Students below 35% and the weekly average come from this class's own marked copies.
  const more = home as unknown as {
    roster: number;
    needs_help: { roll: string; pct: number; id: string }[];
    trend: { average_pct: number; copies: number }[];
    students: { roll: string; latest_pct: number }[];
  };
  assertEquals(more.roster, 4);
  assertEquals(more.needs_help.map((x) => [x.roll, x.pct]), [["2", 30], ["4", 20]]);
  assert(more.needs_help.every((x) => x.id));
  assertEquals(more.trend.map((w) => [w.average_pct, w.copies]), [[50, 4]]);
  assertEquals(more.students.map((x) => x.latest_pct), [100, 30, 50, 20]);

  // Fixing the copy that waits: its report goes once. Later fixes make one corrected report, 15 minutes on.
  const res = await call("results", { paper_id: p.paper_id }) as { rows: { id: string; roll: string }[] };
  const c4 = res.rows.find((x) => x.roll === "4")!.id;
  const reports = () => repo.jobs.filter((j) => j.kind === "send_report" && j.payload.copy_id === c4);
  const before = reports().length;
  assertEquals((await call("copy_fix", { copy_id: c4, q: "2", mark: 2 }) as { to_confirm: boolean }).to_confirm, false);
  assertEquals(reports().length, before + 1);
  await call("copy_fix", { copy_id: c4, q: "2", mark: 3, reason: "method right" });
  await call("copy_fix", { copy_id: c4, q: "1", mark: 2 });
  assertEquals(reports().map((j) => j.delay ?? 0).slice(before), [0, 900]);
  await call("copy_ok", { copy_id: c4 }); // already accepted: nothing more is sent
  assertEquals(reports().length, before + 2);

  // A paper with copies stays; one added by mistake (no copies) can be removed.
  await rejects(() => call("paper_remove", { paper_id: p.paper_id }), /has copies/);
  const extra = await call("paper_new", { question_pages: 1, key_pages: 0, subject: "maths" }) as { paper_id: string };
  await call("paper_remove", { paper_id: extra.paper_id });
  assert(!repo.papers.has(extra.paper_id));

  // Roll numbers added by mistake can be removed; a student with copies stays.
  await call("students_save", { text: "5-6" });
  const roll = (await call("info") as { students: { id: string; roll: string }[] }).students;
  const ids = roll.filter((x) => ["1", "5", "6"].includes(x.roll)).map((x) => x.id);
  assertEquals(await call("students_remove", { ids: [...ids, "someone-else"] }), { removed: ["5", "6"], kept: ["1"] });
  assertEquals((await call("info") as { students: { roll: string }[] }).students.map((x) => x.roll), [
    "1",
    "2",
    "3",
    "4",
  ]);

  // The class logo: Teacher Pro or a free trial; only paths of this teacher's own uploads are saved.
  assertEquals((await call("t_logo") as { allowed: boolean }).allowed, false);
  await rejects(() => call("t_logo_upload"), /Teacher Pro/);
  await repo.updateTeacher(teacher.id, { trial_until: "2099-01-01T00:00:00Z" });
  const up = await call("t_logo_upload") as { path: string; url: string };
  assert(up.path.startsWith(`logos/${teacher.id}/web-`) && up.url);
  await rejects(() => call("t_logo_save", { path: "logos/someone-else/web-1.jpg" }), /Upload the logo again/);
  await call("t_logo_save", { path: up.path });
  assertEquals(repo.teachers.get(teacher.id)!.logo_path, up.path);
  assert((await call("t_logo") as { url: string | null }).url);
  await call("t_logo_remove");
  assertEquals(repo.teachers.get(teacher.id)!.logo_path, null);
  await repo.updateTeacher(teacher.id, { trial_until: null });

  const one = await call("t_student", { student_id: info.students.find((x) => x.roll === "1")!.id }) as {
    student: { name: string };
    results: { pct: number; marks: unknown[] }[];
  };
  assertEquals(one.student.name, "Aarav");
  assertEquals(one.results[0].pct, 100);
  assertEquals(one.results[0].marks.length, 2);

  // Another teacher can't open this class's papers or students.
  const other = await accountAction(
    "signup",
    { ...SIGNUP, email: "x@example.com", phone: "9820077777" },
    d("8.8.8.8"),
  ) as { token: string };
  await assertRejects(() => accountAction("results", { s: other.token, paper_id: p.paper_id }, d()), AuthError);
  await assertRejects(
    () => accountAction("t_student", { s: other.token, student_id: info.students[0].id }, d()),
    AuthError,
  );

  // The lesson planner is an add-on: a free teacher can't make plans (each one may write chapter notes).
  await assertRejects(() => call("lesson_plan", { subject: "maths", chapter: "Ratio" }), AuthError);
  await repo.updateTeacher(teacher.id, { lesson_planner_until: new Date(NOW.getTime() + 864e5).toISOString() });
  const plan = await call("lesson_plan", { subject: "maths", chapter: "" }) as { subject?: string };
  assert(plan);

  // Class settings.
  await call("t_class_save", { class_name: "Patil Classes, Chembur", board: "CBSE", standards: [10] });
  const me = await call("me") as {
    teacher: { class_name: string; board: string; standard: number; batches: { name: string }[] };
  };
  // A new standard gets its own batch; the teacher stays on the batch they were working on (Std 8).
  assertEquals([me.teacher.class_name, me.teacher.board, me.teacher.standard], ["Patil Classes, Chembur", "CBSE", 8]);
  assertEquals(me.teacher.batches.map((x) => x.name), ["Std 8", "Std 9", "Std 10"]);
});

Deno.test("a trial teacher makes their own sign-in from the class page", async () => {
  const { repo, trials, scans, users, d } = setup();
  const td = {
    repo,
    trials,
    scans,
    now: NOW,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
    loginLink: (cid: string) => newLoginLink(users, cid, "trial", "https://flairbary.in", NOW),
  };
  const made = await createTrial({ teacher_name: "Ravi", class_name: "Ravi Classes", phone: "9820066666" }, "a", td);
  const token = made.link.split("#t=")[1];
  const r = await classAction(token, "login_link", {}, td) as { link: string };
  const s = await accountAction("link_set", { k: r.link.split("#k=")[1], password: "blackboard 42" }, d()) as {
    token: string;
  };
  const me = await accountAction("me", { s: s.token }, d()) as { roles: string[]; teacher: { plan: { name: string } } };
  assertEquals(me.roles, ["teacher"]);
  assertEquals(me.teacher.plan.name, "Free trial");
});

Deno.test("WhatsApp: 'login' sends a link to set the website password", async () => {
  const { repo, users } = setup();
  const { handleMessage } = await import("../supabase/functions/_shared/conversation.ts");
  const { MemoryAccounts } = await import("./memory_accounts.ts");
  const c = await repo.getOrCreateContact("919820088888", "Asha");
  await repo.updateContact(c.id, { role: "parent" });
  const deps = {
    repo,
    media: { save: () => Promise.resolve(""), read: () => Promise.reject() } as never,
    businessNumber: "919999999999",
    accounts: new MemoryAccounts(repo),
    now: () => NOW,
    loginLink: (cid: string) => newLoginLink(users, cid, "whatsapp", "https://flairbary.in", NOW),
  };
  const out = await handleMessage({ from: "919820088888", text: "Login", id: "m1", type: "text" } as never, deps);
  const body = JSON.stringify(out);
  assert(body.includes("https://flairbary.in/login.html#k="), body);
  assertEquals([...users.links.values()][0].by, "whatsapp");
  // Someone new (no role yet) gets the normal welcome instead.
  const out2 = await handleMessage({ from: "919820099999", text: "login", id: "m2", type: "text" } as never, deps);
  assert(!JSON.stringify(out2).includes("login.html"));
});
