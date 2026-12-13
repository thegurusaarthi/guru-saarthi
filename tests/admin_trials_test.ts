// Admin sign-in with email and password, and free web trials (class page).

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";

/** Expects the promise to fail, optionally with a message containing `text`. */
async function assertRejects(fn: () => Promise<unknown>, _cls?: unknown, text?: string) {
  await rejects(fn, (e: Error) => !text || e.message.includes(text));
}
import {
  addAdmin,
  AdminError,
  type AdminStore,
  type AdminUser,
  changePassword,
  ensureBootstrapAdmin,
  login,
  sessionAdmin,
  setAdminDisabled,
} from "../supabase/functions/_shared/admin_auth.ts";
import { hashPassword, passwordProblem, verifyPassword } from "../supabase/functions/_shared/passwords.ts";
import {
  classAction,
  createTrial,
  endTrial,
  extendTrial,
  parseRollList,
  type Trial,
  type TrialDeps,
  type TrialStore,
} from "../supabase/functions/_shared/trials.ts";
import { checkCopyLimit } from "../supabase/functions/_shared/conversation.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryPractice } from "./memory_practice.ts";
import type { LessonPlan } from "../supabase/functions/_shared/lessonplan.ts";

const NOW = new Date("2026-12-13T10:00:00Z");

class MemAdmins implements AdminStore {
  users = new Map<string, AdminUser>();
  sessions = new Map<string, { admin_id: string; expires_at: string }>();
  settings = new Map<string, string>();
  async byEmail(e: string) {
    return [...this.users.values()].find((u) => u.email === e.toLowerCase()) ?? null;
  }
  async byId(id: string) {
    return this.users.get(id) ?? null;
  }
  async list() {
    return [...this.users.values()];
  }
  async create(a: { email: string; name: string | null; password_hash: string; created_by: string | null }) {
    const u: AdminUser = {
      id: crypto.randomUUID(),
      email: a.email,
      name: a.name,
      password_hash: a.password_hash,
      disabled: false,
      failed_count: 0,
      locked_until: null,
      last_login_at: null,
      created_at: NOW.toISOString(),
    };
    this.users.set(u.id, u);
    return u;
  }
  async update(id: string, p: Partial<AdminUser>) {
    Object.assign(this.users.get(id)!, p);
  }
  async saveSession(h: string, admin_id: string, expires_at: string) {
    this.sessions.set(h, { admin_id, expires_at });
  }
  async findSession(h: string) {
    return this.sessions.get(h) ?? null;
  }
  async dropSession(h: string) {
    this.sessions.delete(h);
  }
  async dropSessionsOf(id: string) {
    for (const [k, v] of this.sessions) if (v.admin_id === id) this.sessions.delete(k);
  }
  async getSetting(k: string) {
    return this.settings.get(k) ?? null;
  }
  async setSetting(k: string, v: string) {
    this.settings.set(k, v);
  }
}

Deno.test("passwords: hash, verify, rules", async () => {
  const h = await hashPassword("correct horse battery", 2000);
  assert(await verifyPassword("correct horse battery", h));
  assert(!(await verifyPassword("correct horse batterz", h)));
  assert(!(await verifyPassword("x", "garbage")));
  assert(passwordProblem("short"));
  assert(passwordProblem("amit.pawar2026", "amit.pawar@gmail.com"));
  assertEquals(passwordProblem("Lagoon-Konkan-41"), null);
});

Deno.test("admin sign-in: bootstrap from secrets, wrong passwords lock, sessions, other admins", async () => {
  const s = new MemAdmins();
  await ensureBootstrapAdmin(s, "Owner@Flairbary.in", "too short");
  assertEquals(s.users.size, 0); // weak password is not used
  await ensureBootstrapAdmin(s, "Owner@Flairbary.in", "Lagoon-Konkan-41");
  assertEquals(s.users.size, 1);
  await ensureBootstrapAdmin(s, "owner@flairbary.in", "Lagoon-Konkan-41"); // same secrets: no change
  assertEquals(s.users.size, 1);

  await assertRejects(() => login(s, "owner@flairbary.in", "nope", NOW), AdminError, "Wrong email or password");
  await assertRejects(() => login(s, "nobody@flairbary.in", "Lagoon-Konkan-41", NOW), AdminError, "Wrong email");
  const ok = await login(s, " OWNER@flairbary.in ", "Lagoon-Konkan-41", NOW);
  assertEquals(ok.admin.email, "owner@flairbary.in");
  assert(!("password_hash" in ok.admin));
  const me = await sessionAdmin(s, ok.session, NOW);
  await assertRejects(() => sessionAdmin(s, ok.session, new Date(NOW.getTime() + 13 * 3600e3)), AdminError);

  // Five wrong passwords lock the account for 15 minutes, even for the right password.
  for (let i = 0; i < 4; i++) await assertRejects(() => login(s, "owner@flairbary.in", "bad", NOW), AdminError);
  await assertRejects(() => login(s, "owner@flairbary.in", "bad", NOW), AdminError, "Too many");
  await assertRejects(() => login(s, "owner@flairbary.in", "Lagoon-Konkan-41", NOW), AdminError, "Try again in 15");
  const later = new Date(NOW.getTime() + 16 * 60e3);
  await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", later);

  // Another admin; the last active admin can't be turned off; own account can't be turned off.
  const other = await addAdmin(s, me, { email: "staff@flairbary.in", name: "Staff", password: "Sea-Breeze-2026" });
  await assertRejects(() => addAdmin(s, me, { email: "staff@flairbary.in", password: "Sea-Breeze-2027" }), AdminError);
  await assertRejects(() => setAdminDisabled(s, me, me.id, true), AdminError);
  await setAdminDisabled(s, me, other.id, true);
  await assertRejects(() => login(s, "staff@flairbary.in", "Sea-Breeze-2026", NOW), AdminError, "Wrong");

  // Changing the password keeps this session and ends the others.
  const second = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", later);
  await changePassword(s, me, { current: "Lagoon-Konkan-41", password: "Mangrove-Tide-77" }, ok.session, later);
  await sessionAdmin(s, ok.session, later);
  await assertRejects(() => sessionAdmin(s, second.session, later), AdminError);

  // Changing ADMIN_PASSWORD in GitHub resets the owner's password.
  await ensureBootstrapAdmin(s, "owner@flairbary.in", "New-Secret-Pass-9");
  await login(s, "owner@flairbary.in", "New-Secret-Pass-9", later);
});

class MemTrials implements TrialStore {
  rows = new Map<string, Trial>();
  links = new Map<string, { trial_id: string; expires_at: string }>();
  constructor(private repo: MemoryRepo, private scans: MemoryScans) {}
  async create(t: Parameters<TrialStore["create"]>[0]) {
    const row: Trial = { ...t, id: crypto.randomUUID(), created_at: t.starts_at, ended_at: null };
    this.rows.set(row.id, row);
    return row;
  }
  async get(id: string) {
    return this.rows.get(id) ?? null;
  }
  async list() {
    return [...this.rows.values()];
  }
  async update(id: string, p: Partial<Trial>) {
    Object.assign(this.rows.get(id)!, p);
  }
  async saveLink(h: string, trial_id: string, _c: string, expires_at: string) {
    this.links.set(h, { trial_id, expires_at });
  }
  async findLink(h: string) {
    return this.links.get(h) ?? null;
  }
  async setLinksExpiry(id: string, e: string) {
    for (const l of this.links.values()) if (l.trial_id === id) l.expires_at = e;
  }
  async dropLinks(id: string) {
    for (const [k, l] of this.links) if (l.trial_id === id) this.links.delete(k);
  }
  async students(tid: string) {
    return [...this.repo.students.values()].filter((s) => s.teacher_id === tid)
      .map((s) => ({ id: s.id, roll_no: s.roll_no, display_name: s.display_name }));
  }
  async papers(tid: string) {
    return [...this.repo.papers.values()].filter((p) => p.teacher_id === tid)
      .map((p) => ({ ...p, created_at: NOW.toISOString() }));
  }
  async copies(pid: string) {
    return [...this.repo.copies.values()].filter((c) => c.paper_id === pid).map((c) => ({
      id: c.id,
      student_id: c.student_id,
      status: c.status,
      total: c.total,
      max_total: c.max_total,
      result: c.result,
      page_paths: c.page_paths,
      created_at: c.created_at,
    }));
  }
  async sessions(tid: string) {
    return [...this.scans.sessions.values()].filter((s) => s.teacher_id === tid);
  }
  async copyCount(tid: string) {
    const ids = new Set((await this.papers(tid)).map((p) => p.id));
    return [...this.repo.copies.values()].filter((c) => c.paper_id && ids.has(c.paper_id)).length;
  }
}

Deno.test("roll lists: lines, names, ranges", () => {
  assertEquals(parseRollList("1-3\n2 Riya Patil\n12, Aarav\n\n7\tSana Khan"), [
    { roll: "1", name: null },
    { roll: "2", name: "Riya Patil" },
    { roll: "3", name: null },
    { roll: "12", name: "Aarav" },
    { roll: "7", name: "Sana Khan" },
  ]);
});

Deno.test("trial: admin creates it, teacher uses the class page, copies are checked at once, trial ends", async () => {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const scans = new MemoryScans(repo, () => NOW);
  const trials = new MemTrials(repo, scans);
  const d: TrialDeps = { repo, trials, scans, now: NOW, siteUrl: "https://flairbary.in", apiBase: "https://api" };

  await assertRejects(() => createTrial({ class_name: "Std 8" }, "admin1", d), AdminError);
  const made = await createTrial(
    {
      teacher_name: "Sunita Patil",
      class_name: "Patil Classes Std 8",
      phone: "98200 11111",
      board: "STATE",
      standard: "8",
      roll_list: "1-3\n4 Riya",
    },
    "admin1",
    d,
  );
  assertEquals(made.trial.days_left, 7);
  assertEquals(made.trial.students, 4);
  assert(made.link.startsWith("https://flairbary.in/class.html#t="));
  const token = made.link.split("#t=")[1];
  const contact = [...repo.contacts.values()][0];
  assertEquals(contact.wa_id, "web:919820011111"); // never messaged on WhatsApp
  const teacher = [...repo.teachers.values()][0];
  assertEquals(teacher.plan, "pro");

  const info = await classAction(token, "info", {}, d) as {
    students: { roll: string }[];
    trial: { class_name: string };
  };
  assertEquals(info.students.map((s) => s.roll), ["1", "2", "3", "4"]);
  await assertRejects(() => classAction("0".repeat(48), "info", {}, d));

  // Question paper upload, scheme drafting job.
  const p = await classAction(token, "paper_new", { question_pages: 2, key_pages: 1, subject: "science" }, d) as {
    paper_id: string;
    question_urls: string[];
    key_urls: string[];
  };
  assertEquals([p.question_urls.length, p.key_urls.length], [2, 1]);
  await classAction(token, "paper_ready", { paper_id: p.paper_id }, d);
  assertEquals(repo.jobs.at(-1)?.kind, "draft_scheme");
  await assertRejects(() => classAction(token, "scheme_save", { paper_id: p.paper_id }, d)); // not ready yet
  await repo.updatePaper(p.paper_id, {
    scheme: [{ q: "1", max: 2, type: "short", points: ["a"] }, { q: "2", max: 3, type: "short", points: ["b"] }],
  });
  const saved = await classAction(token, "scheme_save", { paper_id: p.paper_id, max: { "2": 4 } }, d) as {
    total: number;
  };
  assertEquals(saved.total, 6);

  // Scan link for the paper.
  const scan = await classAction(token, "scan_start", { paper_id: p.paper_id }, d) as { link: string };
  assert(scan.link.startsWith("https://flairbary.in/scan.html#t=") && scan.link.includes("&api=https%3A%2F%2Fapi"));

  // A copy of a student without a plan is checked straight away during the trial.
  const student = (await trials.students(teacher.id)).find((s) => s.roll_no === "4")!;
  const copy = await repo.createCopy({
    uploaded_by: contact.id,
    source: "teacher",
    paper_id: p.paper_id,
    student_id: student.id,
    page_paths: ["a.jpg"],
  });
  const blocked = await checkCopyLimit((await repo.getTeacher(teacher.id))!, copy.id, "4", {
    repo,
    accounts,
    now: () => NOW,
  });
  assertEquals(blocked, null);
  assertEquals((await repo.getCopy(copy.id))!.priority, "instant");

  // Marked with one flagged answer; the teacher fixes it on the class page.
  await repo.updateCopy(copy.id, {
    status: "needs_teacher",
    total: 3,
    max_total: 6,
    result: {
      marks: [
        { q: "1", awarded: 2, max: 2, confidence: 0.9, lost: "", good: "ok", needs_teacher: false },
        {
          q: "2",
          awarded: 1,
          max: 4,
          confidence: 0.4,
          lost: "units",
          good: "",
          needs_teacher: true,
          reason_for_flag: "unclear",
        },
      ],
      total: 3,
      max_total: 6,
      needs_teacher: true,
      handwriting_score: 4,
      weakest_topic: "Units",
      practice_questions: [],
    },
  });
  const res = await classAction(token, "results", { paper_id: p.paper_id }, d) as {
    rows: { roll: string; to_confirm: boolean }[];
    missing: string[];
  };
  assertEquals(res.rows.map((r) => [r.roll, r.to_confirm]), [["4", true]]);
  assertEquals(res.missing, ["1", "2", "3"]);
  const fixed = await classAction(
    token,
    "copy_fix",
    { copy_id: copy.id, q: "2", mark: 3, reason: "units given" },
    d,
  ) as {
    total: number;
    to_confirm: boolean;
  };
  assertEquals([fixed.total, fixed.to_confirm], [5, false]);
  assertEquals((await repo.getCopy(copy.id))!.status, "done");
  assertEquals(repo.corrections.length, 1);

  // Lesson plan from the class's checked copies (free during the trial; no AI call).
  const dp = {
    ...d,
    practice: new MemoryPractice(repo),
    syllabus: async () => ["Light", "Sound"],
    outline: async () => null, // notes could not be written: the plan is still made
  };
  const subs = await classAction(token, "lesson_subjects", {}, dp) as { subjects: { key: string; copies: number }[] };
  assertEquals(subs.subjects.length, 8);
  assertEquals(subs.subjects.find((x) => x.key === "science")?.copies, 1);
  const chs = await classAction(token, "lesson_chapters", { subject: "science" }, dp) as { chapters: string[] };
  assertEquals(chs.chapters, ["Light", "Sound"]);
  const lc = await classAction(token, "lesson_plan", { subject: "science", chapter: "Light" }, dp) as LessonPlan;
  assertEquals([lc.chapter, lc.class_name, lc.steps!.length > 0], ["Light", "Patil Classes Std 8", true]);
  const lp = await classAction(token, "lesson_plan", { subject: "science" }, dp) as LessonPlan;
  assertEquals([lp.class_name, lp.subject, lp.focus.map((f) => [f.topic, f.lost_pct])], [
    "Patil Classes Std 8",
    "Science",
    [["Question 2", 25]],
  ]);

  // Another trial's link can't open this teacher's copy.
  const other = await createTrial({ teacher_name: "B", class_name: "B" }, "admin1", d);
  await assertRejects(() => classAction(other.link.split("#t=")[1], "copy_ok", { copy_id: copy.id }, d));

  // Extend, then end: the link stops working and the teacher is back on the free plan.
  const ext = await extendTrial(made.trial.id, 7, d);
  assertEquals(ext.days_left, 14);
  await endTrial(made.trial.id, d);
  await assertRejects(() => classAction(token, "info", {}, d));
  assertEquals((await repo.getTeacher(teacher.id))!.plan, "free");
  // After the end date the link stops even without an admin ending it.
  const later = { ...d, now: new Date(NOW.getTime() + 8 * 864e5) };
  await assertRejects(() => classAction(other.link.split("#t=")[1], "info", {}, later));
});
