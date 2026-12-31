// Account API for website/login.html and website/app.html: POST {s: session token, action, ...}.
// Signing in and up needs no session. Everything else works for the signed-in person only, and only on their own
// class, children or school. Opening a page never calls the AI; the lesson planner's chapter notes and a new
// paper's marking scheme are the only AI work, exactly as on the trial class page.

import { OFF, on } from "./live_values.ts";
import { type Pulse, waitForChange } from "./live.ts";
import { filesWithLinks } from "./paper_files.ts";
import { BLOCKED_TEXT, type ProfileDeleter } from "./profile_delete.ts";
import { verifyPassword } from "./passwords.ts";
import type { MakePractice, PracticeBank } from "./practice_papers.ts";
import { cleanBatch, ensureBatches, MAX_BATCHES } from "./batches.ts";
import type { Accounts } from "./accounts.ts";
import { dayIST, DIVISION_CAP, divisionAllowance, monthStartIST, teacherAllowance, teacherIsPro } from "./billing.ts";
import { institutionDashboard, parentDashboard, weeklyTrend } from "./dashboard.ts";
import type { Teacher } from "./types.ts";
import { type Board, BOARDS } from "./types.ts";
import { classActionFor, type ClassCtx, ClassError, classScopeOf, clsOf, type TrialDeps } from "./trials.ts";
import { classParents } from "./class_parents.ts";
import {
  addChild,
  addonRequest,
  copyDetail,
  linkRequest,
  ownSide,
  type ParentStore,
  planRequest,
  practicePaper,
  saveChild,
  signUpParent,
  uploadNew,
  uploadReady,
} from "./parent_api.ts";
import {
  AuthError,
  changeEmail,
  changePassword,
  confirmEmail,
  firstTimeEmail,
  firstTimeStart,
  forgotPassword,
  linkInfo,
  newLoginLink,
  sendConfirm,
  type SendMail,
  sessionOfUser,
  setPasswordFromLink,
  signIn,
  signOut,
  signUpTeacher,
  type UserStore,
} from "./user_auth.ts";
import {
  addStaff,
  chooseSubjects,
  isStaff,
  removeClassStaff,
  requestAccess,
  seatState,
  type StaffStore,
  staffView,
  subjectAllowed,
  subjectsTicket,
} from "./staff.ts";

export interface AccountDeps extends TrialDeps {
  users: UserStore;
  accounts: Accounts;
  parents: ParentStore;
  staff: StaffStore;
  /** Practice papers: the shared bank and Paper Maker for new ones. */
  bank?: PracticeBank;
  makePractice?: MakePractice;
  /** Sends one email (Brevo); undefined while email isn't set up. */
  sendMail?: SendMail;
  /** Network address of the person (for rate limits); empty when unknown. */
  ip: string;
  fileLink?: (fileId: string, name: string) => Promise<string>;
  /** What admins published for the website (read by the Cloudflare worker). */
  siteLive?: () => Promise<unknown>;
  /** Deleting the person's own profile (Settings → Delete your profile). */
  profiles?: ProfileDeleter;
  /** Paper Maker: can this teacher make papers now, and why not (papermaker_api.ts). */
  paperMaker?: (teacherId: string) => Promise<{ allowed: boolean; reason?: string; used: number; limit: number }>;
  /** The short link to a copy's pen-checked PDF (teachers' copy view, parents' results). */
  /** The short link to a kept pen-checked copy (no new copy is made). */
  copyLink?: (copyId: string) => Promise<string>;
  checkedLink?: (copyId: string) => Promise<string | null>;
}

/** What an admin's view-only session may do: read, never change (switching class changes the teacher's own view). */
const VIEW_ONLY_ACTIONS = new Set([
  "me",
  "signout",
  "pulse",
  "copy_view",
  "paper_files",
  "p_paper_files",
  "p_home",
  "p_copy",
  "i_home",
  "i_staff",
  "t_home",
  "t_student",
  "t_logo",
  "t_staff",
  "info",
  "results",
  "copy_pages",
  "taught",
  "syllabus",
  "lesson_subjects",
  "lesson_chapters",
  "question_kinds",
  "rules",
  "parents",
  "i_parents",
]);

/** Class-page actions a signed-in teacher can use (the same as the trial class page). */
const CLASS_ACTIONS = new Set([
  "info",
  "copy_view",
  "paper_files",
  "key_add",
  "key_save",
  "students_save",
  "parents",
  "students_remove",
  "paper_new",
  "paper_ready",
  "paper_remove",
  "scheme_save",
  "scan_start",
  "review_link",
  "results",
  "copy_pages",
  "copy_fix",
  "send_reports",
  "copy_ok",
  "taught",
  "syllabus",
  "taught_set",
  "test_add",
  "test_remove",
  "lesson_subjects",
  "lesson_chapters",
  "lesson_plan",
  "question_kinds",
  "scheme_edit",
  "remark",
  "rules",
  "rules_save",
]);

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const live = (until: string | null | undefined, now: Date) => Boolean(until && new Date(until) > now);

function str(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
}

export async function accountAction(action: string, b: Record<string, unknown>, d: AccountDeps) {
  // ---------- no session needed ----------
  switch (action) {
    case "signin":
      return await signIn(d.users, b, d.ip, d.now);
    case "signup":
      if (!on("signup_teacher")) throw new AuthError(403, OFF);
      return await signUpTeacher(d.users, d.repo, b, d.ip, d.now, mail(d));
    case "signup_parent":
      if (!on("signup_parent")) throw new AuthError(403, OFF);
      return await signUpParent(b, pd(d));
    case "link_info":
      return await linkInfo(d.users, d.repo, String(b.k ?? ""), d.now);
    case "link_set":
      return await setPasswordFromLink(d.users, d.repo, String(b.k ?? ""), b, d.now);
    // Already on Flairbary (WhatsApp, or added by a school or class) and on the website for the first time.
    case "first_time":
      return await firstTimeStart(d.users, b, d.ip, d.now, Boolean(d.sendMail));
    case "first_time_email":
      return await firstTimeEmail(d.users, b, d.ip, d.now, d.sendMail, d.siteUrl);
    case "forgot":
      return await forgotPassword(d.users, b, d.ip, d.now, d.sendMail, d.siteUrl);
    case "confirm_email":
      return await confirmEmail(d.users, String(b.c ?? ""), d.now);
    // The website's published edits, look, banner and words (public: it's what every visitor sees anyway).
    case "site_live":
      return d.siteLive ? await d.siteLive() : { v: "0", pages: {} };
  }

  const token = String(b.s ?? "");
  const { contact_id: contactId, view_only: viewOnly } = await sessionOfUser(d.users, token, d.now);
  // An admin looking at this account (Admin page → Open as a user): reading only.
  if (viewOnly && !VIEW_ONLY_ACTIONS.has(action)) {
    throw new AuthError(403, "View only: you're looking at this account as an admin, so nothing can be changed.");
  }

  switch (action) {
    case "me":
      return await me(contactId, d);
    // Live dashboards: has anything on the page changed? (live.ts)
    case "pulse":
      return await pulseFor(contactId, b, d);
    case "signout":
      await signOut(d.users, token, b.everywhere === true, contactId);
      return { ok: true };
    case "password_change":
      return await changePassword(d.users, contactId, b);
    case "email_change":
      return await changeEmail(d.users, contactId, b.email, { send: d.sendMail, siteUrl: d.siteUrl, now: d.now });
    case "email_confirm_send": {
      if (!d.sendMail) throw new AuthError(503, "Email isn't working yet. Please try again later.");
      const sent = await sendConfirm(d.users, contactId, d.sendMail, d.siteUrl, d.now);
      if (!sent) {
        throw new AuthError(429, "We've sent one recently, or the email is already confirmed. Check your inbox.");
      }
      return { ok: true };
    }
    // Deleting your own profile: first what it removes, then (password and the word DELETE) for good.
    case "delete_preview": {
      if (!d.profiles) throw new AuthError(503, "Please write to help@flairbary.in to delete your profile.");
      const r = await d.profiles.preview(contactId);
      return { ...r, blocked_text: r.blocked ? BLOCKED_TEXT[r.blocked] : null };
    }
    case "delete_profile": {
      if (!d.profiles) throw new AuthError(503, "Please write to help@flairbary.in to delete your profile.");
      if (String(b.confirm ?? "").trim().toUpperCase() !== "DELETE") {
        throw new AuthError(400, "Type DELETE to confirm.");
      }
      const login = await d.users.loginOf(contactId);
      if (!login || !(await verifyPassword(String(b.password ?? ""), login.password_hash))) {
        throw new AuthError(400, "Your password is not right.");
      }
      const r = await d.profiles.run(contactId);
      if (!r.deleted) throw new AuthError(409, r.blocked ? BLOCKED_TEXT[r.blocked] : "It couldn't be deleted.");
      return { deleted: true };
    }
    // Paper Maker from the website app: access, and a fresh private link to the paper editor (7 days).
    case "paper_maker_open": {
      const teacher = await d.repo.getTeacherByContact(contactId);
      if (!teacher) throw new AuthError(403, "Paper Maker is for teachers.");
      if (!on("paper_maker") || !d.paperMaker) return { allowed: false, reason: "off", used: 0, limit: 0 };
      const a = await d.paperMaker(teacher.id);
      const who = teacher.institution_id ? "school" : teacher.class_owner_id ? "staff" : "owner";
      // At the monthly limit they can still open it to see and print their papers.
      if (!a.allowed && a.reason !== "limit") return { ...a, who };
      const token = await d.accounts.createDashboardToken(
        "teacher",
        teacher.id,
        contactId,
        new Date(d.now.getTime() + 7 * 864e5).toISOString(),
      );
      return {
        ...a,
        who,
        url: `${d.siteUrl}/paper-maker.html#t=${token}&api=${encodeURIComponent(d.apiBase)}&from=app`,
      };
    }
    case "name_change": {
      const name = str(b.name, 60);
      if (!name) throw new AuthError(400, "Enter your name.");
      await d.repo.updateContact(contactId, { name });
      return { name };
    }
    case "p_home":
      return await parentHome(contactId, d);
    case "p_child_add":
      return await addChild(contactId, b, pd(d));
    case "p_child_save":
      return await saveChild(contactId, b, pd(d));
    case "p_upload_new":
      if (!on("parent_tests")) throw new AuthError(403, OFF);
      return await uploadNew(contactId, b, pd(d));
    case "p_upload_ready":
      return await uploadReady(contactId, b, pd(d));
    case "p_copy":
      return await copyDetail(contactId, b, pd(d));
    // A question paper the parent sent ("Check a test"), with its answer key: to look at on the website.
    case "p_paper_files": {
      const parent = await d.repo.getParentByContact(contactId);
      const id = String(b.paper_id ?? "");
      const paper = parent && /^[\w-]{1,64}$/.test(id) ? await d.repo.getPaper(id) : null;
      if (!parent || !paper || paper.parent_id !== parent.id) throw new AuthError(404, "No such paper.");
      const all = [...paper.question_image_paths, ...paper.key_image_paths];
      const urls = all.length ? await d.scans.viewUrls(all, 1800) : [];
      const n = paper.question_image_paths.length;
      return {
        question: filesWithLinks(paper.question_image_paths, urls.slice(0, n)),
        key: filesWithLinks(paper.key_image_paths, urls.slice(n)),
      };
    }
    case "p_link_request":
      return await linkRequest(contactId, b, pd(d));
    case "p_plan_request":
      return await planRequest(contactId, b, pd(d));
    case "p_addon_request":
      return await addonRequest(contactId, b, pd(d));
    case "p_practice":
      if (!on("practice_papers")) throw new AuthError(403, OFF);
      return await practicePaper(contactId, b, pd(d));
    case "i_home":
      return await institutionHome(contactId, d);
    case "i_parents":
      return await institutionParents(contactId, String(b.division_id ?? ""), d);
    case "i_staff":
    case "i_staff_add":
    case "i_staff_request": {
      const inst = await d.accounts.getInstitutionByAdmin(contactId);
      if (!inst) throw new AuthError(403, "This part of Flairbary is for Principals and Heads of Department.");
      const owner = { institution_id: inst.id };
      if (action === "i_staff_add") {
        // On a free trial, a new staff member's access is open until the trial ends.
        const trialDay = inst.trial_until && new Date(inst.trial_until) > d.now
          ? dayIST(new Date(inst.trial_until))
          : null;
        return await addStaff({ ...staffDeps(d), seatUntil: trialDay }, owner, null, b);
      }
      if (action === "i_staff_request") return await requestAccess(d.staff, contactId, owner, b.teacher_ids, d.now);
      return await staffView(d.staff, owner, d.now);
    }
  }

  // ---------- teachers ----------
  const teacher = await d.repo.getTeacherByContact(contactId);
  if (!teacher) throw new AuthError(403, "This part of Flairbary is for teachers.");
  const ctx = await teacherCtx(teacher, contactId, d);
  const staffSt = ctx.view.staff as ReturnType<typeof seatState> | null;
  // Staff of a school, college or class: their own access and subjects.
  switch (action) {
    case "staff_subjects":
      return await chooseSubjects(d.staff, teacher, b.subjects, d.now);
    case "staff_ticket":
      return await subjectsTicket(d.staff, contactId, teacher, b, d.now);
  }
  if (staffSt && !staffSt.active) {
    if (action === "t_home") return { class: ctx.view, staff_gate: true };
    throw new AuthError(402, "Your access isn't active yet. Your school or class switches it on (₹49 a year).", {
      code: "staff_access",
    });
  }
  switch (action) {
    case "t_home":
      return await teacherHome(teacher, ctx, d);
    case "t_student":
      return await teacherStudent(ctx, String(b.student_id ?? ""), d);
    case "t_class_save":
      if (teacher.class_owner_id) throw new AuthError(403, "Only the class owner can change the class details.");
      return await saveClass(teacher, b, d);
    // Switching the class the teacher works on: a tuition batch or a school division (staff too).
    case "t_class_switch":
      return await switchClass(teacher, b, d);
    case "t_batch_save":
    case "t_batch_remove":
      if (teacher.class_owner_id || teacher.institution_id) {
        throw new AuthError(403, "Only the class owner adds or changes batches.");
      }
      return action === "t_batch_save" ? await saveBatch(teacher, b, d) : await removeBatch(teacher, b, d);
    // The class's logo on parents' reports (Teacher Pro and free trials; the class owner only).
    case "t_logo":
    case "t_logo_upload":
    case "t_logo_save":
    case "t_logo_remove":
      return await classLogo(action, teacher, b, d);
    // A tuition class's own staff (the owner only).
    case "t_staff":
    case "t_staff_add":
    case "t_staff_remove":
    case "t_staff_request": {
      if (isStaff(teacher)) throw new AuthError(403, "Only the class owner manages staff.");
      const owner = { owner_teacher_id: teacher.id };
      if (action === "t_staff_add") {
        const trialDay = live(teacher.trial_until, d.now) ? dayIST(new Date(teacher.trial_until!)) : null;
        return await addStaff({ ...staffDeps(d), seatUntil: trialDay }, owner, teacher, b);
      }
      if (action === "t_staff_remove") return await removeClassStaff(d.staff, teacher.id, b.teacher_id);
      if (action === "t_staff_request") return await requestAccess(d.staff, contactId, owner, b.teacher_ids, d.now);
      return await staffView(d.staff, owner, d.now);
    }
  }
  if (CLASS_ACTIONS.has(action)) {
    const plan = ctx.view.plan as { lesson_planner: boolean };
    if (action === "lesson_plan" && !plan.lesson_planner) {
      throw new AuthError(402, "The lesson planner is an add-on for Teacher Pro. Ask us to switch it on.");
    }
    try {
      return await classActionFor(ctx, action, b, d);
    } catch (e) {
      if (e instanceof ClassError) throw new AuthError(e.status, e.message);
      throw e;
    }
  }
  throw new AuthError(400, "unknown action");
}

/**
 * Live dashboards (live.ts): waits up to `wait` seconds for anything on the person's page to change from the
 * fingerprint `since`, then answers with the new one. A teacher's class is the one they're working on (their batch
 * or division, the class owner's for a tuition class's staff); a parent's page covers all their children.
 */
async function pulseFor(contactId: string, b: Record<string, unknown>, d: AccountDeps): Promise<Pulse> {
  const since = String(b.since ?? "").slice(0, 200);
  const wait = Number(b.wait) || 0;
  if (b.role === "parent") {
    const parent = await d.repo.getParentByContact(contactId);
    if (!parent) return { stamp: "" };
    return await waitForChange(() => d.parents.pulse(parent.id), since, wait);
  }
  if (b.role === "teacher") {
    const teacher = await d.repo.getTeacherByContact(contactId);
    if (!teacher) return { stamp: "" };
    const school = Boolean(teacher.institution_id);
    const division = school ? teacher.current_division_id ?? null : null;
    const batch = school ? null : teacher.current_batch_id ?? null;
    return await waitForChange(
      () => d.trials.classPulse(teacher.class_owner_id ?? teacher.id, division, batch),
      since,
      wait,
    );
  }
  return { stamp: "" };
}

const pd = (d: AccountDeps) => ({
  repo: d.repo,
  accounts: d.accounts,
  users: d.users,
  parents: d.parents,
  scans: d.scans,
  now: d.now,
  ip: d.ip,
  mail: mail(d),
  bank: d.bank,
  makePractice: d.makePractice,
  fileLink: d.fileLink,
  copyLink: d.copyLink,
});

const mail = (d: AccountDeps) => ({ send: d.sendMail, siteUrl: d.siteUrl });
const staffDeps = (d: AccountDeps) => ({
  repo: d.repo,
  users: d.users,
  store: d.staff,
  siteUrl: d.siteUrl,
  now: d.now,
});

// ---------- who is signed in ----------

async function me(contactId: string, d: AccountDeps) {
  const [contact, login, teacher, parent, institution] = await Promise.all([
    d.repo.getContact(contactId),
    d.users.loginOf(contactId),
    d.repo.getTeacherByContact(contactId),
    d.repo.getParentByContact(contactId),
    d.accounts.getInstitutionByAdmin(contactId),
  ]);
  if (!contact) throw new AuthError(401, "signin");
  const roles: string[] = [];
  if (teacher) roles.push("teacher");
  if (parent) roles.push("parent");
  if (institution) roles.push("institution");
  let teacherInfo = null;
  if (teacher) {
    const ctx = await teacherCtx(teacher, contactId, d);
    teacherInfo = { id: teacher.id, ...ctx.view };
  }
  return {
    name: contact.name,
    email: login?.email ?? null,
    email_confirmed: Boolean(login?.email_confirmed_at),
    email_on: Boolean(d.sendMail),
    phone: login?.phone ?? null,
    whatsapp: !contact.wa_id.startsWith("web:"),
    roles,
    teacher: teacherInfo,
    parent: parent ? { id: parent.id, has_plan: await d.accounts.parentHasPlan(parent.id) } : null,
    institution: institution ? { id: institution.id, name: institution.name, kind: institution.kind } : null,
  };
}

// ---------- teachers ----------

async function planOf(teacher: Teacher, d: AccountDeps) {
  const now = d.now;
  if (teacher.class_owner_id) {
    const owner = await d.repo.getTeacher(teacher.class_owner_id);
    if (owner) return await planOf(owner, d);
  }
  const trial = live(teacher.trial_until, now);
  if (teacher.institution_id) {
    const inst = await d.accounts.getInstitution(teacher.institution_id);
    const div = teacher.current_division_id;
    const paying = div ? (await d.accounts.divisionPaying(div)).paying : 0;
    const instTrial = live(inst?.trial_until ?? null, now);
    const allowed = instTrial
      ? DIVISION_CAP[inst?.kind ?? "school"]
      : divisionAllowance(inst?.kind ?? "school", paying);
    const used = div ? await d.accounts.countQuotaCopies(`division:${div}`, monthStartIST(now)) : 0;
    return {
      name: instTrial ? `${inst?.name ?? "School"} · free trial` : inst?.name ?? "School plan",
      kind: "institution",
      until: instTrial ? inst!.trial_until! : null,
      copies_used: used,
      copies_allowed: allowed,
      instant: instTrial,
      paper_maker: true,
      lesson_planner: true,
    };
  }
  const pro = teacherIsPro(teacher.plan, teacher.plan_until ?? null, now);
  return {
    name: trial ? "Free trial" : pro ? "Teacher Pro" : "Free",
    kind: trial ? "trial" : pro ? "pro" : "free",
    until: trial ? teacher.trial_until : pro ? teacher.plan_until ?? null : null,
    copies_used: await d.accounts.countQuotaCopies(`teacher:${teacher.id}`, monthStartIST(now)),
    copies_allowed: teacherAllowance(teacher.plan, teacher.plan_until ?? null, now),
    instant: trial,
    paper_maker: trial || live(teacher.paper_maker_until, now),
    lesson_planner: trial || live(teacher.lesson_planner_until, now),
  };
}

async function classLogo(action: string, teacher: Teacher, b: Record<string, unknown>, d: AccountDeps) {
  if (isStaff(teacher)) {
    throw new AuthError(
      403,
      teacher.institution_id ? "Your school's logo is set by the office." : "Only the class owner sets the logo.",
    );
  }
  const allowed = teacherIsPro(teacher.plan, teacher.plan_until ?? null, d.now) || live(teacher.trial_until, d.now);
  const prefix = `logos/${teacher.id}/web-`;
  switch (action) {
    case "t_logo": {
      const url = teacher.logo_path ? (await d.scans.viewUrls([teacher.logo_path], 600))[0] ?? null : null;
      return { allowed, url };
    }
    case "t_logo_upload": {
      if (!allowed) throw new AuthError(402, "Your own logo on reports is part of Teacher Pro.");
      const path = `${prefix}${d.now.getTime()}.jpg`;
      return { path, url: (await d.scans.uploadUrls([path]))[0] };
    }
    case "t_logo_save": {
      const path = String(b.path ?? "");
      if (!allowed) throw new AuthError(402, "Your own logo on reports is part of Teacher Pro.");
      if (!path.startsWith(prefix) || !/^\d+\.jpg$/.test(path.slice(prefix.length))) {
        throw new AuthError(400, "Upload the logo again.");
      }
      await d.repo.updateTeacher(teacher.id, { logo_path: path });
      return { ok: true };
    }
    default:
      await d.repo.updateTeacher(teacher.id, { logo_path: null });
      return { ok: true };
  }
}

export async function teacherCtx(teacher: Teacher, contactId: string, d: AccountDeps): Promise<ClassCtx> {
  const contact = await d.repo.getContact(contactId);
  // Staff of a tuition class work on the class owner's roll list and papers.
  const owner = teacher.class_owner_id ? await d.repo.getTeacher(teacher.class_owner_id) : null;
  if (teacher.class_owner_id && !owner) throw new AuthError(403, "The class you worked for is no longer on Flairbary.");
  const base = owner ?? teacher;
  let className = base.display_name ?? (contact?.name ? `${contact.name}'s class` : "Your class");
  let standard = base.standards.length ? base.standards[0] : null;
  let board = base.boards[0] ?? null;
  let divisionId: string | null = null;
  // Tuition: the batch the teacher is working on decides the standard, roll list and papers.
  const { batches, current } = await ensureBatches(d.repo, teacher);
  if (current) {
    standard = current.standard;
    board = current.board ?? board;
  }
  let institution: { id: string; name: string } | null = null;
  let divisions: { id: string; label: string }[] = [];
  if (teacher.institution_id) {
    const inst = await d.accounts.getInstitution(teacher.institution_id);
    if (inst) {
      institution = { id: inst.id, name: inst.name };
      divisions = (await d.accounts.listDivisions(inst.id)).map((x) => ({
        id: x.id,
        label: `${x.standard_label} ${x.name}`.trim(),
      })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      const div = divisions.find((x) => x.id === teacher.current_division_id) ?? null;
      if (div) {
        divisionId = div.id;
        className = div.label;
        const n = parseInt(div.label, 10);
        standard = Number.isInteger(n) && n >= 5 && n <= 12 ? n : null;
      }
    }
  }
  // School, college and class staff: access paid per year, 2 subjects.
  let staff = null;
  if (isStaff(teacher)) {
    const seat = await d.staff.seatOf(teacher.id);
    const tickets = await d.staff.openTickets({ teacher_id: teacher.id, kind: "subjects" });
    staff = {
      ...seatState(seat, d.now),
      kind: teacher.institution_id ? "institution" : "class",
      owner_label: institution?.name ?? owner?.display_name ?? null,
      open_ticket: tickets.length > 0,
      subjects_per_staff: 2,
      price_rupees: 49,
    };
  }
  return {
    teacher_id: base.id,
    contact_id: contactId,
    class_name: current && batches.length > 1 ? `${className} · ${current.name}` : className,
    board,
    standard,
    division_id: divisionId,
    batch_id: current?.id ?? null,
    subjects: staff ? staff.subjects : null,
    view: {
      class_name: className,
      teacher_name: contact?.name ?? null,
      board,
      standard,
      standards: base.standards,
      batches: batches.map((x) => ({
        id: x.id,
        name: x.name,
        standard: x.standard,
        join_link: `${d.siteUrl}/join.html?code=${encodeURIComponent(x.join_code)}`,
      })),
      batch_id: current?.id ?? null,
      batch_name: current?.name ?? null,
      town: base.town ?? null,
      institution,
      divisions,
      division_id: divisionId,
      plan: await planOf(teacher, d),
      staff,
      class_owner: !isStaff(teacher),
    },
  };
}

async function switchClass(teacher: Teacher, b: Record<string, unknown>, d: AccountDeps) {
  if (teacher.institution_id) {
    const div = String(b.division_id ?? "");
    const ok = (await d.accounts.listDivisions(teacher.institution_id)).some((x) => x.id === div);
    if (!ok) throw new AuthError(400, "Choose one of your school's divisions.");
    await d.repo.updateTeacher(teacher.id, { current_division_id: div });
    return { ok: true };
  }
  const { batches } = await ensureBatches(d.repo, teacher);
  const batch = batches.find((x) => x.id === String(b.batch_id ?? ""));
  if (!batch) throw new AuthError(400, "Choose one of your batches.");
  await d.repo.updateTeacher(teacher.id, { current_batch_id: batch.id });
  return { ok: true };
}

/** Adds or renames a batch; the class's standards follow its batches. */
async function saveBatch(teacher: Teacher, b: Record<string, unknown>, d: AccountDeps) {
  const { batches } = await ensureBatches(d.repo, teacher);
  const { name, standard } = cleanBatch(b);
  if (!name) throw new AuthError(400, "Give the batch a name, for example “Std 8 Morning”.");
  const clash = batches.find((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== b.id);
  if (clash) throw new AuthError(409, "You already have a batch with this name.");
  let id = String(b.id ?? "");
  if (id) {
    if (!batches.some((x) => x.id === id)) throw new AuthError(404, "No such batch.");
    await d.repo.updateBatch(id, { name, standard });
  } else {
    if (batches.length >= MAX_BATCHES) throw new AuthError(400, `A class can have up to ${MAX_BATCHES} batches.`);
    const made = await d.repo.createBatch(teacher.id, { name, standard, board: teacher.boards[0] ?? null });
    id = made.id;
    // Start working on the new batch straight away.
    await d.repo.updateTeacher(teacher.id, { current_batch_id: id });
  }
  await syncStandards(teacher.id, d);
  return { id };
}

/** The class's standards are those of its batches (Paper Maker and the website use them). */
async function syncStandards(teacherId: string, d: AccountDeps) {
  const stds = [
    ...new Set((await d.repo.listBatches(teacherId)).map((x) => x.standard).filter((n): n is number => !!n)),
  ]
    .sort((x, y) => x - y);
  if (stds.length) await d.repo.updateTeacher(teacherId, { standards: stds });
}

/** Removes a batch from the list (its students, papers and results are kept). */
async function removeBatch(teacher: Teacher, b: Record<string, unknown>, d: AccountDeps) {
  const { batches } = await ensureBatches(d.repo, teacher);
  const batch = batches.find((x) => x.id === String(b.id ?? ""));
  if (!batch) throw new AuthError(404, "No such batch.");
  if (batches.length === 1) throw new AuthError(400, "A class needs at least one batch.");
  await d.repo.updateBatch(batch.id, { archived_at: d.now.toISOString() });
  if (teacher.current_batch_id === batch.id) {
    await d.repo.updateTeacher(teacher.id, { current_batch_id: batches.find((x) => x.id !== batch.id)!.id });
  }
  await syncStandards(teacher.id, d);
  return { ok: true };
}

async function saveClass(teacher: Teacher, b: Record<string, unknown>, d: AccountDeps) {
  const patch: Partial<Teacher> = {};
  if (teacher.institution_id) {
    const div = String(b.division_id ?? "");
    const ok = (await d.accounts.listDivisions(teacher.institution_id)).some((x) => x.id === div);
    if (!ok) throw new AuthError(400, "Choose one of your school's divisions.");
    patch.current_division_id = div;
  } else {
    const name = str(b.class_name, 60);
    if (!name) throw new AuthError(400, "Enter the class name.");
    patch.display_name = name;
    patch.town = str(b.town, 60);
  }
  if (b.board !== undefined) {
    patch.boards = BOARDS.includes(String(b.board) as Board) ? [String(b.board) as Board] : [];
  }
  if (Array.isArray(b.standards)) {
    patch.standards = [...new Set(b.standards.map(Number).filter((n) => Number.isInteger(n) && n >= 5 && n <= 12))]
      .sort((x, y) => x - y).slice(0, 8);
  }
  await d.repo.updateTeacher(teacher.id, patch);
  if (!teacher.institution_id) {
    // Tuition: one board for the whole class; a standard with no batch yet gets one.
    const { batches } = await ensureBatches(d.repo, { ...teacher, ...patch });
    if (patch.boards) { for (const x of batches) await d.repo.updateBatch(x.id, { board: patch.boards[0] ?? null }); }
    for (const n of patch.standards ?? []) {
      if (!batches.some((x) => x.standard === n) && batches.length < MAX_BATCHES) {
        await d.repo.createBatch(teacher.id, {
          name: `Std ${n}`,
          standard: n,
          board: (patch.boards ?? teacher.boards)[0] ?? null,
        });
      }
    }
  }
  return { ok: true };
}

const CHECKING = new Set(["received", "queued", "reading", "marking", "batch_wait"]);

/** Everything the teacher's home screen needs, in one call. */
async function teacherHome(_teacher: Teacher, ctx: ClassCtx, d: AccountDeps) {
  // Everything on Today comes from the class being viewed (its batch or division) and its own papers.
  const [students, allPapers] = await Promise.all([
    d.trials.students(ctx.teacher_id, ctx.division_id, ctx.batch_id),
    d.trials.papers(ctx.teacher_id, 30, clsOf(ctx)),
  ]);
  const papers = allPapers.filter((p) => subjectAllowed(ctx.subjects, p.subject, p.subject_name ?? null));
  const who = new Map(students.map((s) => [s.id, s]));
  const since = d.now.getTime() - 120 * 864e5;
  const recent = papers.filter((p) => new Date(p.created_at).getTime() >= since);
  const topicLoss = new Map<string, { got: number; max: number; questions: Set<string> }>();
  let toConfirm = 0;
  let checking = 0;
  // Copies with answers waiting for the teacher's check, newest test first: each opens on its own page.
  const toCheck: {
    copy_id: string;
    paper_id: string;
    roll: string;
    name: string | null;
    subject: string | null;
    date: string;
    questions: string[];
  }[] = [];
  let latest: Record<string, unknown> | null = null;
  const paperRows = [];
  // Every marked copy of the class's students: for the weekly average and each student's trend.
  const stats: { student_id: string; created_at: string; total: number; max_total: number }[] = [];
  for (const p of recent) {
    const copies = (await d.trials.copies(p.id)).filter((c) => c.status !== "cancelled");
    toConfirm += copies.filter((c) => c.result?.needs_teacher).length;
    checking += copies.filter((c) => CHECKING.has(c.status)).length;
    for (const c of copies.filter((x) => x.result?.needs_teacher)) {
      const s = c.student_id ? who.get(c.student_id) : undefined;
      toCheck.push({
        copy_id: c.id,
        paper_id: p.id,
        roll: s?.roll_no ?? "?",
        name: s?.display_name ?? null,
        subject: p.subject_name ?? p.subject,
        date: p.created_at,
        questions: (c.result?.marks ?? []).filter((m) => m.needs_teacher).map((m) => m.q),
      });
    }
    const marked = copies.filter((c) => c.total !== null && c.max_total);
    for (const c of marked) {
      if (c.student_id && who.has(c.student_id)) {
        stats.push({ student_id: c.student_id, created_at: c.created_at, total: c.total!, max_total: c.max_total! });
      }
    }
    const topicOf = new Map((p.scheme ?? []).map((s) => [s.q.toLowerCase().replace(/^q/, ""), s.topic ?? null]));
    for (const c of marked) {
      for (const m of c.result?.marks ?? []) {
        const topic = topicOf.get(m.q.toLowerCase().replace(/^q/, "")) ?? null;
        if (!topic) continue;
        const e = topicLoss.get(topic) ?? { got: 0, max: 0, questions: new Set<string>() };
        e.got += m.awarded;
        e.max += m.max;
        e.questions.add(`${p.id}:${m.q}`);
        topicLoss.set(topic, e);
      }
    }
    const avg = marked.length
      ? Math.round(marked.reduce((n, c) => n + pct(c.total!, c.max_total!), 0) / marked.length)
      : null;
    paperRows.push({
      id: p.id,
      subject: p.subject_name ?? p.subject,
      created_at: p.created_at,
      scheme_approved: p.scheme_approved,
      has_scheme: Boolean(p.scheme),
      copies: copies.length,
      marked: marked.length,
      average_pct: avg,
    });
    if (!latest && marked.length) {
      latest = {
        id: p.id,
        subject: p.subject_name ?? p.subject,
        created_at: p.created_at,
        average_pct: avg,
        max_total: marked[0].max_total,
        dots: marked.map((c) => {
          const s = c.student_id ? who.get(c.student_id) : undefined;
          return {
            roll: s?.roll_no ?? "?",
            name: s?.display_name ?? null,
            student_id: c.student_id,
            pct: pct(c.total!, c.max_total!),
            total: c.total,
          };
        }).sort((a, b) => a.pct - b.pct),
      };
    }
  }
  const topics = [...topicLoss.entries()].map(([topic, e]) => ({
    topic,
    score_pct: pct(e.got, e.max),
    marks_lost: Math.round((e.max - e.got) * 2) / 2,
    questions: e.questions.size,
  })).sort((a, b) => b.marks_lost - a.marks_lost).slice(0, 8);

  const tests = d.practice ? await d.practice.listTests(classScopeOf(ctx), dayIST(d.now)).catch(() => []) : [];

  // Each student's results on the class's papers, oldest first: latest score, change since the first, trend.
  const byStudent = new Map<string, { date: string; pct: number }[]>();
  for (const x of stats) {
    const list = byStudent.get(x.student_id) ?? [];
    list.push({ date: x.created_at.slice(0, 10), pct: pct(x.total, x.max_total) });
    byStudent.set(x.student_id, list);
  }
  const rows = [...byStudent.entries()].map(([id, scores]) => {
    scores.sort((a, b) => a.date.localeCompare(b.date));
    const s = who.get(id)!;
    const last = scores.at(-1)!.pct;
    return {
      id,
      roll: s.roll_no,
      name: s.display_name ?? null,
      scores,
      latest_pct: last,
      change: scores.length > 1 ? last - scores[0].pct : null,
    };
  }).sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));

  return {
    class: ctx.view,
    steps: {
      roll_list: students.length,
      papers: papers.length,
      scheme_approved: papers.some((p) => p.scheme_approved),
      scanned: paperRows.some((p) => p.copies > 0),
    },
    overall: {
      copies: stats.length,
      ...(stats.length
        ? { average_pct: pct(stats.reduce((n, x) => n + x.total, 0), stats.reduce((n, x) => n + x.max_total, 0)) }
        : {}),
    },
    trend: weeklyTrend(stats as never),
    students: rows,
    roster: students.length,
    needs_help: rows.filter((r) => r.latest_pct < 35).map((r) => ({
      id: r.id,
      roll: r.roll,
      name: r.name,
      pct: r.latest_pct,
    })),
    papers: paperRows,
    latest,
    topics,
    to_confirm: toConfirm,
    // Newest test first (papers come newest first), roll order within a test.
    to_check: (() => {
      const order = new Map(recent.map((p, i) => [p.id, i]));
      return toCheck.sort((a, b) =>
        (order.get(a.paper_id)! - order.get(b.paper_id)!) || a.roll.localeCompare(b.roll, undefined, { numeric: true })
      ).slice(0, 8);
    })(),
    checking,
    tests: tests.slice(0, 5),
  };
}

/** One student of the class: every checked copy on the class's papers, newest first. */
async function teacherStudent(ctx: ClassCtx, studentId: string, d: AccountDeps) {
  const students = await d.trials.students(ctx.teacher_id, ctx.division_id, ctx.batch_id);
  const s = students.find((x) => x.id === studentId);
  if (!s) throw new AuthError(404, "No such student in your class.");
  const papers = (await d.trials.papers(ctx.teacher_id, 30, clsOf(ctx)))
    .filter((p) => subjectAllowed(ctx.subjects, p.subject, p.subject_name ?? null));
  const results = [];
  const topics = new Map<string, number>();
  for (const p of papers) {
    const c = (await d.trials.copies(p.id)).find((x) => x.student_id === s.id && x.status !== "cancelled");
    if (!c) continue;
    if (c.result?.weakest_topic) topics.set(c.result.weakest_topic, (topics.get(c.result.weakest_topic) ?? 0) + 1);
    results.push({
      paper_id: p.id,
      copy_id: c.id,
      subject: p.subject_name ?? p.subject,
      date: p.created_at.slice(0, 10),
      status: c.status,
      total: c.total,
      max_total: c.max_total,
      pct: c.total !== null && c.max_total ? pct(c.total, c.max_total) : null,
      weakest_topic: c.result?.weakest_topic ?? null,
      to_confirm: Boolean(c.result?.needs_teacher),
      marks: (c.result?.marks ?? []).map((m) => ({ q: m.q, awarded: m.awarded, max: m.max, lost: m.lost })),
    });
  }
  return {
    student: { id: s.id, roll: s.roll_no, name: s.display_name },
    results,
    weak_topics: [...topics.entries()].sort((a, b) => b[1] - a[1]).map(([topic, times]) => ({ topic, times })),
  };
}

// ---------- parents ----------

async function parentHome(contactId: string, d: AccountDeps) {
  const parent = await d.repo.getParentByContact(contactId);
  if (!parent) throw new AuthError(403, "This part of Flairbary is for parents.");
  const data = await parentDashboard(parent.id, {
    repo: d.repo,
    accounts: d.accounts,
    now: d.now,
    fileLink: d.fileLink,
    copyLink: d.copyLink,
  });
  const links = await d.repo.getParentLinks(parent.id);
  return {
    ...data,
    ...(await ownSide(contactId, pd(d))),
    referral_code: parent.referral_code ?? null,
    children_count: new Set(links.map((l) => l.child_ref ?? l.student.id)).size,
  };
}

// ---------- Principals and Heads of Department ----------

async function institutionHome(contactId: string, d: AccountDeps) {
  const inst = await d.accounts.getInstitutionByAdmin(contactId);
  if (!inst) throw new AuthError(403, "This part of Flairbary is for Principals and Heads of Department.");
  const data = await institutionDashboard(inst.id, { repo: d.repo, accounts: d.accounts, now: d.now });
  const divisions = await d.accounts.listDivisions(inst.id);
  const coverage = await Promise.all(divisions.map(async (x) => {
    const p = await d.accounts.divisionPaying(x.id);
    return {
      id: x.id,
      label: `${x.standard_label} ${x.name}`.trim(),
      standard_label: x.standard_label,
      paying: p.paying,
      students: p.students,
      share_pct: pct(p.paying, p.students),
      with_parent: p.with_parent ?? 0,
      copies_used: await d.accounts.countQuotaCopies(`division:${x.id}`, monthStartIST(d.now)),
      copies_allowed: divisionAllowance(inst.kind, p.paying),
    };
  }));
  coverage.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  return {
    ...data,
    kind: "institution" as const,
    inst_kind: inst.kind,
    staff_code: inst.staff_code,
    divisions: coverage,
  };
}

/** A division's roll list with its parents' names and numbers, for the Principal or Head of Department. */
async function institutionParents(contactId: string, divisionId: string, d: AccountDeps) {
  const inst = await d.accounts.getInstitutionByAdmin(contactId);
  if (!inst) throw new AuthError(403, "This part of Flairbary is for Principals and Heads of Department.");
  const div = divisionId ? await d.accounts.getDivision(divisionId) : null;
  if (!div || div.institution_id !== inst.id) throw new AuthError(404, "That division isn't in your school.");
  const roll = await d.trials.students("", div.id, null);
  return {
    division: `${div.standard_label} ${div.name}`.trim(),
    ...classParents(roll, await d.trials.parentsOf(roll.map((s) => s.id))),
  };
}

// ---------- admin and trial helpers ----------

/** A one-time link to set a password, for an admin or the trial class page to hand to the person. */
export async function loginLinkFor(
  users: UserStore,
  contactId: string,
  createdBy: string,
  siteUrl: string,
  now: Date,
) {
  return await newLoginLink(users, contactId, createdBy, siteUrl, now);
}
