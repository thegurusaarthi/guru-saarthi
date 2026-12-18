// Admin sign-in with email and password, and free web trials (class page).

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";

/** Expects the promise to fail, optionally with a message containing `text`. */
async function assertRejects(fn: () => Promise<unknown>, _cls?: unknown, text?: string) {
  await rejects(fn, (e: Error) => !text || e.message.includes(text));
}
import {
  addAdmin,
  AdminError,
  changePassword,
  ensureBootstrapAdmin,
  login,
  loginCode,
  newRecovery,
  resetAuthenticator,
  sessionAdmin,
  setAdminDisabled,
  totpConfirm,
  totpStart,
} from "../supabase/functions/_shared/admin_auth.ts";
import { codeNow, MemAdmins, signedIn } from "./memory_admins.ts";
import { codeAt } from "../supabase/functions/_shared/totp.ts";
import { hashPassword, passwordProblem, verifyPassword } from "../supabase/functions/_shared/passwords.ts";
import {
  classAction,
  createTrial,
  endTrial,
  extendTrial,
  parseRollList,
  type TrialDeps,
} from "../supabase/functions/_shared/trials.ts";
import { checkCopyLimit } from "../supabase/functions/_shared/conversation.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemTrials } from "./memory_trials.ts";
import type { LessonPlan } from "../supabase/functions/_shared/lessonplan.ts";

const NOW = new Date("2026-12-13T10:00:00Z");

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
  // First sign-in: the authenticator must be set up before anything else.
  assert(ok.need_setup);
  await assertRejects(() => sessionAdmin(s, ok.session, NOW), AdminError);
  const tok = await signedIn(s, "owner@flairbary.in", "Lagoon-Konkan-41", NOW);
  const me = await sessionAdmin(s, tok, NOW);
  await assertRejects(() => sessionAdmin(s, tok, new Date(NOW.getTime() + 13 * 3600e3)), AdminError);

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
  const second = await signedIn(s, "owner@flairbary.in", "Lagoon-Konkan-41", later);
  await changePassword(s, me, { current: "Lagoon-Konkan-41", password: "Mangrove-Tide-77" }, tok, later);
  await sessionAdmin(s, tok, later);
  await assertRejects(() => sessionAdmin(s, second, later), AdminError);

  // Changing ADMIN_PASSWORD in GitHub resets the owner's password and authenticator.
  await ensureBootstrapAdmin(s, "owner@flairbary.in", "New-Secret-Pass-9");
  assert((await login(s, "owner@flairbary.in", "New-Secret-Pass-9", later)).need_setup);
});

Deno.test("admin sign-in: the 6-digit code, recovery codes, trusted devices, resets", async () => {
  // RFC 6238's own example: the secret "12345678901234567890" at 59 seconds gives 287082.
  assertEquals(await codeAt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1), "287082");

  const s = new MemAdmins();
  await ensureBootstrapAdmin(s, "owner@flairbary.in", "Lagoon-Konkan-41");
  const first = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", NOW);
  const owner = (await s.byEmail("owner@flairbary.in"))!;
  const { secret, uri } = await totpStart(s, owner);
  assert(uri.startsWith("otpauth://totp/") && uri.includes(secret));
  await assertRejects(() => totpConfirm(s, first.session, "000000", NOW), AdminError, "isn't right");
  const done = await totpConfirm(s, first.session, await codeNow(secret, NOW), NOW) as {
    session: string;
    recovery: string[];
  };
  assertEquals(done.recovery.length, 10);
  await sessionAdmin(s, done.session, NOW);
  await assertRejects(() => sessionAdmin(s, first.session, NOW), AdminError); // the setup session is gone

  // Next sign-in asks for the code; a code works once; a wrong one counts towards the lock.
  const t1 = new Date(NOW.getTime() + 60e3);
  const step1 = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", t1);
  assert(step1.need_code);
  await assertRejects(() => sessionAdmin(s, step1.session, t1), AdminError);
  await assertRejects(() => loginCode(s, step1.session, "123456", false, t1), AdminError, "isn't right");
  const code = await codeNow(secret, t1);
  const in1 = await loginCode(s, step1.session, code, true, t1);
  await sessionAdmin(s, in1.session, t1);
  assert(in1.device);
  const step2 = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", t1);
  await assertRejects(() => loginCode(s, step2.session, code, false, t1), AdminError); // same code again

  // A trusted device skips the code for 30 days.
  const trusted = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", t1, in1.device);
  assert(!trusted.need_code && !trusted.need_setup);
  await sessionAdmin(s, trusted.session, t1);
  const t31 = new Date(t1.getTime() + 31 * 864e5);
  assert((await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", t31, in1.device)).need_code);

  // A recovery code works once, in place of the 6-digit code.
  const step3 = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", t31);
  const rec = await loginCode(s, step3.session, done.recovery[0].toUpperCase(), false, t31);
  assertEquals(rec.admin.recovery_left, 9);
  const step4 = await login(s, "owner@flairbary.in", "Lagoon-Konkan-41", t31);
  await assertRejects(() => loginCode(s, step4.session, done.recovery[0], false, t31), AdminError);
  const fresh = await newRecovery(s, (await s.byId(owner.id))!);
  assertEquals((await s.byId(owner.id))!.recovery_hashes!.length, 10);
  assert(!fresh.recovery.includes(done.recovery[1]));

  // Another admin lost their phone: the owner clears their authenticator; they set it up again.
  const me = await sessionAdmin(s, rec.session, t31);
  const staff = await addAdmin(s, me, { email: "staff@flairbary.in", password: "Sea-Breeze-2026" });
  await signedIn(s, "staff@flairbary.in", "Sea-Breeze-2026", t31);
  assert((await s.byId(staff.id))!.totp_secret);
  await resetAuthenticator(s, me, staff.id);
  assert((await login(s, "staff@flairbary.in", "Sea-Breeze-2026", t31)).need_setup);
  await assertRejects(() => resetAuthenticator(s, me, me.id), AdminError);

  // An admin signed in before the authenticator existed is sent to set it up.
  await s.update(owner.id, { totp_secret: null });
  await assertRejects(() => sessionAdmin(s, rec.session, t31), AdminError);
});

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
  const trials = new MemTrials(repo, scans, () => NOW);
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
