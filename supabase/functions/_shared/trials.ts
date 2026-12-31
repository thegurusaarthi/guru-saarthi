// Free trials, given by an admin, for every kind of account (17 Dec: owner):
// - a teacher or tuition class: Teacher Pro, Paper Maker and the Lesson planner, copies checked straight away, staff
//   access, and a private link to class.html (add the paper, approve the marking scheme, scan, see marks);
// - a school or college: every feature for all its standards, copies checked straight away, staff access;
// - a parent: the Complete plan for each of their children.
// Every family of a trial class or school (and a trial parent's children) has the Complete plan until the trial ends:
// subscriptions with provider 'trial' (₹0, no commission, not counted as paying). See migration 20261217000005.

import { OFF, on } from "./live_values.ts";
import { CORRECTED_REPORT_DELAY_S, correctedReportDue } from "./report_again.ts";
import { pensFor } from "./redpen.ts";
import { releaseReports } from "./report_release.ts";
import { classParents, type ParentRow } from "./class_parents.ts";
import { type Owner, type StaffStore, subjectAllowed } from "./staff.ts";
import { ensureBatches } from "./batches.ts";
import { hashToken, newToken } from "./accounts.ts";
import { AdminError } from "./admin_auth.ts";
import type { Copy, Paper, Repo } from "./repo.ts";
import { SCAN_LINK_DAYS, type ScanStore } from "./scan_api.ts";
import type { ScanSession } from "./scan.ts";
import type { Pulse } from "./live.ts";
import { filesWithLinks } from "./paper_files.ts";
import { type Board, BOARDS, type MarkingResult, type Subject, SUBJECTS } from "./types.ts";
import { dayIST, teacherIsPro } from "./billing.ts";
import { LESSON_LOOKBACK_DAYS, lessonForClass, type OutlineFn, testedTopics } from "./lessonplan.ts";
import type { ClassRef, PracticeStore } from "./practice.ts";
import {
  CHECK_RULES,
  cleanRules,
  cleanTeacherScheme,
  DEFAULT_RULES,
  defaultMarkBy,
  MARK_BY,
  QUESTION_TYPES,
  schemeTotal,
} from "./questions.ts";

export let TRIAL_DAYS = 7;
export const MAX_STUDENTS = 150;
export const MAX_PAPER_PAGES = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ids of papers, copies and scans: UUIDs in the database (looser here so tests can use short ids). */
const ROW_ID = /^[0-9a-z_-]{1,64}$/i;

/** Files a question paper or answer key can be uploaded as on the website: photos, a PDF or a Word file. */
const PAPER_FILES = new Set(["jpg", "png", "pdf", "docx"]);
/** The file kinds the page asked to upload, e.g. ["jpg", "pdf"]; null when it sent counts only (older pages). */
function paperFiles(v: unknown, max: number): string[] | null {
  if (!Array.isArray(v)) return null;
  const list = v.map((x) => String(x).toLowerCase().replace(/^jpeg$/, "jpg"));
  if (list.length > max || list.some((x) => !PAPER_FILES.has(x))) {
    throw new ClassError(400, `Up to ${max} files: photos, PDF or Word (.docx).`);
  }
  return list;
}
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

export type TrialKind = "class" | "school" | "parent";
export const TRIAL_KINDS: TrialKind[] = ["class", "school", "parent"];

export interface Trial {
  id: string;
  /** class: a teacher or tuition class; school: a school or college; parent: one parent's children. */
  kind?: TrialKind;
  teacher_id: string | null;
  contact_id: string | null;
  institution_id?: string | null;
  parent_id?: string | null;
  teacher_name: string;
  class_name: string;
  phone: string | null;
  email: string | null;
  board: Board | null;
  standard: number | null;
  notes: string | null;
  starts_at: string;
  ends_at: string;
  ended_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface PaperRow extends Paper {
  created_at: string;
}

export interface CopyRow {
  id: string;
  student_id: string | null;
  status: string;
  total: number | null;
  max_total: number | null;
  result: MarkingResult | null;
  page_paths: string[];
  created_at: string;
  /** "teacher": waiting for "Send to parents". */
  report_hold?: string | null;
  checked_at?: string | null;
}

export interface TrialStore {
  create(t: Omit<Trial, "id" | "created_at" | "ended_at" | "starts_at"> & { starts_at: string }): Promise<Trial>;
  get(id: string): Promise<Trial | null>;
  list(limit: number): Promise<Trial[]>;
  update(id: string, patch: Partial<Trial>): Promise<void>;
  /** Class-page links (dashboard_tokens, kind 'class'). */
  saveLink(tokenHash: string, trialId: string, contactId: string, expiresAt: string): Promise<void>;
  findLink(tokenHash: string): Promise<{ trial_id: string; expires_at: string } | null>;
  setLinksExpiry(trialId: string, expiresAt: string): Promise<void>;
  dropLinks(trialId: string): Promise<void>;
  /** Reading the teacher's data for the class page. */
  /** The roll list: a school division's, a tuition batch's, or (no batch) all a tuition teacher's students. */
  students(
    teacherId: string,
    divisionId?: string | null,
    batchId?: string | null,
  ): Promise<{ id: string; roll_no: string; display_name: string | null }[]>;
  /** Parents linked to these students, with their WhatsApp number and how they joined. */
  parentsOf(studentIds: string[]): Promise<ParentRow[]>;
  /** The teacher's papers; with a class given, only that division's or batch's. */
  papers(teacherId: string, limit: number, cls?: ClassScope): Promise<PaperRow[]>;
  copies(paperId: string): Promise<CopyRow[]>;
  sessions(teacherId: string, limit: number, cls?: ClassScope): Promise<ScanSession[]>;
  /** Pages of scans, counted for the Scans list: all captured, uploaded, removed and placed in a copy. */
  scanCounts(sessionIds: string[]): Promise<Map<string, { pages: number; copies: number }>>;
  /** Fingerprint of everything the class's dashboard shows (live.ts), with the counts beside the menu. */
  classPulse(teacherId: string, divisionId: string | null, batchId: string | null): Promise<Pulse>;
  copyCount(teacherId: string): Promise<number>;
  /** Gives the Complete plan to every family the trial covers that doesn't have it yet; returns how many. */
  cover(trialId: string): Promise<number>;
  /** Moves the end of the trial's family plans (extend), or ends them now. */
  setCover(trialId: string, until: string, ended: boolean): Promise<void>;
  /** Family-child links covered by the trial. */
  coveredCount(trialId: string): Promise<number>;
  institution(
    id: string,
  ): Promise<
    { id: string; name: string; kind: string; admin_contact_id: string | null; trial_until?: string | null } | null
  >;
  setInstitutionTrial(id: string, until: string | null): Promise<void>;
  /** Schools and colleges, for the admin's trial form. */
  institutions(): Promise<{ id: string; name: string; town: string | null; kind: string }[]>;
  /** A parent by mobile number or email. */
  findParent(v: string): Promise<{ parent_id: string; contact_id: string; name: string | null } | null>;
}

export interface TrialDeps {
  repo: Repo;
  trials: TrialStore;
  scans: ScanStore;
  now: Date;
  siteUrl: string;
  /** Supabase functions base, for scan and check-and-fix links. */
  apiBase: string;
  /** Taught topics and logged tests (value between tests). */
  practice?: PracticeStore;
  /** Syllabus chapters for the tick-list (cached; written once by the AI). */
  syllabus?: (board: Board | null, standard: string, subject: string) => Promise<string[]>;
  /** Teaching notes for a chapter (written once per chapter and shared), for the lesson planner. */
  outline?: OutlineFn;
  /** A one-time link to set a password for the website (class.html "Create your sign-in"). */
  loginLink?: (contactId: string) => Promise<{ link: string; expires_at: string }>;
  /** Staff seats: open during a class or school trial. */
  staff?: StaffStore;
  /** The short link to a copy's pen-checked PDF, made if needed; null when it can't be drawn. */
  checkedLink?: (copyId: string) => Promise<string | null>;
}

// ---------- helpers ----------

function str(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
}

export function cleanPhone(v: unknown): string | null {
  const d = String(v ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10) return `91${d}`;
  if (d.length === 12 && d.startsWith("91")) return d;
  if (d.length >= 8 && d.length <= 15) return d;
  throw new AdminError(400, "Enter a valid phone number.");
}

/**
 * Reads a roll list: one student per line ("12 Riya Patil", "12, Riya", "12<tab>Riya"), or ranges like "1-40".
 * Returns unique rolls in order.
 */
export function parseRollList(text: string): { roll: string; name: string | null }[] {
  const out = new Map<string, string | null>();
  for (const raw of String(text ?? "").split(/\r?\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const range = line.match(/^(\d{1,4})\s*(?:-|–|to)\s*(\d{1,4})$/i);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (b >= a && b - a < MAX_STUDENTS) {
        for (let i = a; i <= b; i++) if (!out.has(String(i))) out.set(String(i), null);
      }
      continue;
    }
    const m = line.match(/^([A-Za-z]{0,3}\d{1,5}[A-Za-z]?)[\s.,:\t)-]*(.*)$/);
    if (!m) continue;
    const roll = m[1].toUpperCase();
    const name = str(m[2].replace(/^[-,:.]+/, ""), 40);
    out.set(roll, name ?? out.get(roll) ?? null);
  }
  return [...out.entries()].slice(0, MAX_STUDENTS).map(([roll, name]) => ({ roll, name }));
}

const daysLeft = (t: Trial, now: Date) =>
  Math.max(0, Math.ceil((new Date(t.ends_at).getTime() - now.getTime()) / 864e5));

export function trialActive(t: Trial, now: Date): boolean {
  return !t.ended_at && new Date(t.ends_at) > now;
}

export function trialView<E extends Record<string, unknown> = Record<never, never>>(
  t: Trial,
  now: Date,
  extra: E = {} as E,
) {
  return {
    id: t.id,
    kind: t.kind ?? "class",
    teacher_name: t.teacher_name,
    class_name: t.class_name,
    phone: t.phone,
    email: t.email,
    board: t.board,
    standard: t.standard,
    notes: t.notes,
    starts_at: t.starts_at,
    ends_at: t.ends_at,
    ended_at: t.ended_at,
    active: trialActive(t, now),
    days_left: trialActive(t, now) ? daysLeft(t, now) : 0,
    ...extra,
  };
}

async function newClassLink(t: Trial, d: TrialDeps): Promise<string> {
  if ((t.kind ?? "class") !== "class" || !t.contact_id) {
    throw new AdminError(400, "Only a class trial has a class page link.");
  }
  const token = newToken();
  await d.trials.saveLink(await hashToken(token), t.id, t.contact_id, t.ends_at);
  return `${d.siteUrl}/class.html#t=${token}`;
}

const later = (a: string | null | undefined, b: string) => (a && a > b ? a : b);

/** Staff seats of a trial class or school are open until the trial ends (end: closed again, unless paid for). */
async function trialSeats(d: TrialDeps, owner: Owner, untilIso: string, endedAt: string | null, oldEndIso?: string) {
  if (!d.staff) return;
  const until = dayIST(new Date(untilIso));
  const oldEnd = oldEndIso ? dayIST(new Date(oldEndIso)) : null;
  for (const m of await d.staff.staffOf(owner)) {
    const paid = m.seat?.paid_until ?? null;
    if (endedAt) {
      // Only seats the trial opened (open exactly until the trial's end) close again.
      if (paid && paid === oldEnd) {
        await d.staff.saveSeat(m.teacher_id, owner, {
          paid_until: dayIST(new Date(new Date(endedAt).getTime() - 864e5)),
        });
      }
    } else if (!paid || paid < until) {
      await d.staff.saveSeat(m.teacher_id, owner, { paid_until: until });
    }
  }
}

/** What the admin's trial form needs: schools and colleges to choose from. */
export async function trialTargets(d: TrialDeps) {
  return { institutions: await d.trials.institutions() };
}

// ---------- admin side ----------

/** The admin's trial form: a class (with its class page link), a school or college, or a parent. */
export async function startTrial(b: Record<string, unknown>, adminId: string, d: TrialDeps) {
  const kind = TRIAL_KINDS.includes(String(b.kind ?? "class") as TrialKind) ? String(b.kind ?? "class") : "class";
  if (kind === "school") return await createSchoolTrial(b, adminId, d);
  if (kind === "parent") return await createParentTrial(b, adminId, d);
  return await createTrial(b, adminId, d);
}

function trialDays(v: unknown) {
  return Math.min(60, Math.max(1, Math.round(Number(v) || TRIAL_DAYS)));
}

async function createSchoolTrial(b: Record<string, unknown>, adminId: string, d: TrialDeps) {
  const { trials, now } = d;
  const instId = String(b.institution_id ?? "");
  if (!ROW_ID.test(instId)) throw new AdminError(400, "Choose the school or college.");
  const inst = await trials.institution(instId);
  if (!inst) throw new AdminError(404, "No such school or college.");
  const endsAt = new Date(now.getTime() + trialDays(b.days) * 864e5).toISOString();
  await trials.setInstitutionTrial(inst.id, later(inst.trial_until, endsAt));
  const trial = await trials.create({
    kind: "school",
    institution_id: inst.id,
    parent_id: null,
    teacher_id: null,
    contact_id: inst.admin_contact_id,
    teacher_name: inst.name,
    class_name: inst.name,
    phone: null,
    email: null,
    board: null,
    standard: null,
    notes: str(b.notes, 300),
    starts_at: now.toISOString(),
    ends_at: endsAt,
    created_by: adminId,
  });
  await trialSeats(d, { institution_id: inst.id }, endsAt, null);
  const families = await trials.cover(trial.id);
  return { trial: trialView(trial, now, { families }), link: null };
}

async function createParentTrial(b: Record<string, unknown>, adminId: string, d: TrialDeps) {
  const { trials, now } = d;
  const who = str(b.parent, 120);
  if (!who) throw new AdminError(400, "Enter the parent's mobile number or email.");
  const p = await trials.findParent(who);
  if (!p) {
    throw new AdminError(404, "No parent with this number or email. They sign up first (flairbary.in → New parent).");
  }
  const endsAt = new Date(now.getTime() + trialDays(b.days) * 864e5).toISOString();
  const name = p.name ?? who;
  const trial = await trials.create({
    kind: "parent",
    institution_id: null,
    parent_id: p.parent_id,
    teacher_id: null,
    contact_id: p.contact_id,
    teacher_name: name,
    class_name: name,
    phone: /^\d/.test(who) ? cleanPhone(who) : null,
    email: who.includes("@") ? who.toLowerCase() : null,
    board: null,
    standard: null,
    notes: str(b.notes, 300),
    starts_at: now.toISOString(),
    ends_at: endsAt,
    created_by: adminId,
  });
  const families = await trials.cover(trial.id);
  return { trial: trialView(trial, now, { families }), link: null };
}

/** A teacher or tuition class: everything on, and a private class page link. */
export async function createTrial(b: Record<string, unknown>, adminId: string, d: TrialDeps) {
  const { repo, trials, now } = d;
  const teacherName = str(b.teacher_name, 60);
  const className = str(b.class_name, 60);
  if (!teacherName) throw new AdminError(400, "Enter the teacher's name.");
  if (!className) throw new AdminError(400, "Enter the class name.");
  const phone = cleanPhone(b.phone);
  const email = str(b.email, 120)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AdminError(400, "Enter a valid email address.");
  const board = BOARDS.includes(String(b.board) as Board) ? String(b.board) as Board : null;
  const std = Number(b.standard);
  const standard = Number.isInteger(std) && std >= 5 && std <= 12 ? std : null;
  const days = trialDays(b.days);
  const roster = parseRollList(String(b.roll_list ?? ""));
  const endsAt = new Date(now.getTime() + days * 864e5).toISOString();

  // The teacher's WhatsApp record when they already write to Flairbary; otherwise a website-only one ("web:" ids are
  // never messaged on WhatsApp until that number writes in).
  const onWhatsApp = phone ? await repo.findContactByWaId(phone) : null;
  const waId = phone ? `web:${phone}` : `web:${newToken().slice(0, 16)}`;
  const contact = onWhatsApp && onWhatsApp.role !== "parent"
    ? onWhatsApp
    : await repo.getOrCreateContact(waId, teacherName);
  await repo.updateContact(contact.id, { name: teacherName, role: "teacher", state: "t_ready", state_data: {} });
  let teacher = await repo.getTeacherByContact(contact.id);
  const fields = {
    display_name: className,
    boards: board ? [board] : [],
    standards: standard ? [standard] : [],
    plan: "pro" as const,
    plan_until: endsAt,
    trial_until: endsAt,
    // Every add-on too: Paper Maker and the Lesson planner (a later paid date is kept).
    paper_maker_until: endsAt,
    lesson_planner_until: endsAt,
  };
  if (teacher) {
    const t = teacher as typeof teacher & { paper_maker_until?: string | null };
    await repo.updateTeacher(teacher.id, {
      ...fields,
      plan_until: later(teacherIsPro(t.plan, t.plan_until ?? null, now) ? t.plan_until : null, endsAt),
      paper_maker_until: later(t.paper_maker_until, endsAt),
      lesson_planner_until: later(t.lesson_planner_until, endsAt),
    } as never);
  } else teacher = await repo.createTeacher(contact.id, fields as never);
  // The trial's class is one batch of the teacher's tuition (made if needed).
  let { batches, current } = await ensureBatches(repo, teacher);
  if (standard && current?.standard !== standard) {
    current = batches.find((x) => x.standard === standard) ??
      await repo.createBatch(teacher.id, { name: `Std ${standard}`, standard, board });
    await repo.updateTeacher(teacher.id, { current_batch_id: current.id });
  }
  for (const s of roster) {
    await repo.upsertStudent(teacher.id, s.roll, current?.id ?? null, { display_name: s.name, board, standard });
  }
  const trial = await trials.create({
    kind: "class",
    institution_id: null,
    parent_id: null,
    teacher_id: teacher.id,
    contact_id: contact.id,
    teacher_name: teacherName,
    class_name: className,
    phone,
    email,
    board,
    standard,
    notes: str(b.notes, 300),
    starts_at: now.toISOString(),
    ends_at: endsAt,
    created_by: adminId,
  });
  await trialSeats(d, { owner_teacher_id: teacher.id }, endsAt, null);
  const families = await trials.cover(trial.id);
  return { trial: trialView(trial, now, { students: roster.length, families }), link: await newClassLink(trial, d) };
}

async function trialOr404(id: unknown, d: TrialDeps): Promise<Trial> {
  const s = String(id ?? "");
  if (!UUID.test(s)) throw new AdminError(400, "bad trial id");
  const t = await d.trials.get(s);
  if (!t) throw new AdminError(404, "No such trial.");
  return t;
}

export async function listTrials(d: TrialDeps) {
  const rows = await d.trials.list(100);
  return await Promise.all(rows.map(async (t) =>
    trialView(t, d.now, {
      students: t.teacher_id ? (await d.trials.students(t.teacher_id)).length : null,
      copies: t.teacher_id ? await d.trials.copyCount(t.teacher_id) : null,
      families: await d.trials.coveredCount(t.id),
    })
  ));
}

export async function trialLink(id: unknown, d: TrialDeps) {
  const t = await trialOr404(id, d);
  if (!trialActive(t, d.now)) throw new AdminError(400, "This trial has ended. Extend it first.");
  return { link: await newClassLink(t, d) };
}

export async function extendTrial(id: unknown, daysIn: unknown, d: TrialDeps) {
  const t = await trialOr404(id, d);
  const days = Math.min(60, Math.max(1, Math.round(Number(daysIn) || TRIAL_DAYS)));
  const from = Math.max(d.now.getTime(), new Date(t.ends_at).getTime());
  const endsAt = new Date(from + days * 864e5).toISOString();
  await d.trials.update(t.id, { ends_at: endsAt, ended_at: null });
  const kind = t.kind ?? "class";
  if (kind === "class" && t.teacher_id) {
    const teacher = await d.repo.getTeacher(t.teacher_id);
    const tt = teacher as (typeof teacher & { paper_maker_until?: string | null }) | null;
    await d.repo.updateTeacher(t.teacher_id, {
      plan: "pro",
      plan_until: later(tt?.plan_until, endsAt),
      trial_until: endsAt,
      paper_maker_until: later(tt?.paper_maker_until, endsAt),
      lesson_planner_until: later(tt?.lesson_planner_until, endsAt),
    } as never);
    await d.trials.setLinksExpiry(t.id, endsAt);
    await trialSeats(d, { owner_teacher_id: t.teacher_id }, endsAt, null);
  } else if (kind === "school" && t.institution_id) {
    const inst = await d.trials.institution(t.institution_id);
    await d.trials.setInstitutionTrial(t.institution_id, later(inst?.trial_until, endsAt));
    await trialSeats(d, { institution_id: t.institution_id }, endsAt, null);
  }
  await d.trials.setCover(t.id, endsAt, false);
  // Families who joined while the trial had ended are covered now too.
  await d.trials.cover(t.id);
  return trialView({ ...t, ends_at: endsAt, ended_at: null }, d.now);
}

export async function endTrial(id: unknown, d: TrialDeps) {
  const t = await trialOr404(id, d);
  const at = d.now.toISOString();
  await d.trials.update(t.id, { ended_at: at });
  const kind = t.kind ?? "class";
  // Anything paid for beyond the trial's end stays; what the trial gave ends now.
  const keep = (v: string | null | undefined) => (v && v > t.ends_at ? v : null);
  if (kind === "class" && t.teacher_id) {
    const teacher = await d.repo.getTeacher(t.teacher_id);
    const tt = teacher as (typeof teacher & { paper_maker_until?: string | null }) | null;
    const paidPro = keep(tt?.plan_until);
    await d.repo.updateTeacher(t.teacher_id, {
      plan: paidPro ? "pro" : "free",
      plan_until: paidPro,
      trial_until: null,
      paper_maker_until: keep(tt?.paper_maker_until),
      lesson_planner_until: keep(tt?.lesson_planner_until),
    } as never);
    await d.trials.dropLinks(t.id);
    await trialSeats(d, { owner_teacher_id: t.teacher_id }, t.ends_at, at, t.ends_at);
  } else if (kind === "school" && t.institution_id) {
    const inst = await d.trials.institution(t.institution_id);
    await d.trials.setInstitutionTrial(t.institution_id, keep(inst?.trial_until));
    await trialSeats(d, { institution_id: t.institution_id }, t.ends_at, at, t.ends_at);
  }
  await d.trials.setCover(t.id, at, true);
  return trialView({ ...t, ended_at: at }, d.now);
}

// ---------- teacher side (class.html) ----------

export class ClassError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * The class a set of class-page actions works on: a free-trial class (class.html link), or the class of a teacher
 * signed in on the website. School and college teachers work on their current division, whose roll list the school
 * keeps.
 */
/** One class of a teacher: a school division, or a tuition batch. */
export type ClassScope = { division_id?: string | null; batch_id?: string | null };

export interface ClassCtx {
  teacher_id: string;
  contact_id: string;
  class_name: string;
  board: Board | null;
  standard: number | null;
  division_id: string | null;
  /** Tuition: the batch the teacher is working on (its roll list, papers and results). */
  batch_id?: string | null;
  /** School, college or class staff: the subjects they may work on (2 a paid year). Null: no limit. */
  subjects?: string[] | null;
  /** Shown to the page as `class` (and `trial`, for class.html). */
  view: Record<string, unknown>;
}

/** The class part of a context, for filtering papers and scans. */
export const clsOf = (t: { division_id: string | null; batch_id?: string | null }): ClassScope => ({
  division_id: t.division_id,
  batch_id: t.batch_id ?? null,
});

export function trialCtx(t: Trial, now: Date): ClassCtx {
  return {
    teacher_id: t.teacher_id!,
    contact_id: t.contact_id!,
    class_name: t.class_name,
    board: t.board,
    standard: t.standard,
    division_id: null,
    view: trialView(t, now),
  };
}

async function classTrial(token: string, d: TrialDeps): Promise<Trial> {
  if (!/^[0-9a-f]{48}$/.test(token)) throw new ClassError(401, "link");
  const link = await d.trials.findLink(await hashToken(token));
  if (!link) throw new ClassError(401, "link");
  const t = await d.trials.get(link.trial_id);
  if (!t || !trialActive(t, d.now) || new Date(link.expires_at) < d.now) throw new ClassError(401, "ended");
  if ((t.kind ?? "class") !== "class" || !t.teacher_id || !t.contact_id) throw new ClassError(401, "link");
  return t;
}

function paperView(p: PaperRow, copies: CopyRow[]) {
  const by = (s: string) => copies.filter((c) => c.status === s).length;
  const scheme = p.scheme ?? null;
  return {
    id: p.id,
    created_at: p.created_at,
    subject: p.subject_name ?? p.subject,
    standard: p.standard,
    board: p.board,
    question_pages: p.question_image_paths.length,
    key_pages: p.key_image_paths.length,
    scheme: scheme?.map((s) => ({
      q: s.q,
      max: s.max,
      type: s.type,
      mark_by: s.mark_by ?? defaultMarkBy(s.type),
      question: s.question ?? null,
      answer: s.answer ?? null,
      points: s.points.slice(0, 10),
      topic: s.topic ?? null,
      exact: Boolean(s.exact),
      items: s.items ?? null,
      per_item: s.per_item ?? null,
      word_limit: s.word_limit ?? null,
      group: s.group ?? null,
      attempt: s.attempt ?? null,
    })) ?? null,
    scheme_total: scheme ? schemeTotal(scheme) : null,
    check_rules: p.check_rules ?? null,
    scheme_approved: p.scheme_approved,
    copies: {
      all: copies.filter((c) => c.status !== "cancelled").length,
      done: by("done"),
      to_confirm: copies.filter((c) => c.result?.needs_teacher && c.status !== "cancelled").length,
      checking: copies.filter((c) => ["received", "reading", "marking", "batch_wait"].includes(c.status)).length,
      retake: by("photo_rejected"),
      over_limit: by("over_limit"),
      // Class tests: reports wait for "Send to parents". Ready ones, and ones that still need the teacher's check.
      to_send: copies.filter((c) => c.report_hold === "teacher" && c.status === "done" && !c.result?.needs_teacher)
        .length,
      held_check: copies.filter((c) => c.report_hold === "teacher" && (c.status !== "done" || c.result?.needs_teacher))
        .length,
      // The first copy waiting for a check: "Check now" opens it, and the page goes on to the next.
      first_check: copies.find((c) => c.result?.needs_teacher && c.status !== "cancelled")?.id ?? null,
    },
  };
}

async function ownPaper(t: ClassCtx, id: unknown, d: TrialDeps): Promise<Paper> {
  const s = String(id ?? "");
  if (!ROW_ID.test(s)) throw new ClassError(400, "bad paper");
  const p = await d.repo.getPaper(s);
  if (!p || p.teacher_id !== t.teacher_id) throw new ClassError(404, "No such paper.");
  if (!subjectAllowed(t.subjects, p.subject, p.subject_name ?? null)) throw new ClassError(404, "No such paper.");
  return p;
}

async function ownCopy(t: ClassCtx, id: unknown, d: TrialDeps): Promise<{ copy: Copy; paper: Paper }> {
  const s = String(id ?? "");
  if (!ROW_ID.test(s)) throw new ClassError(400, "bad copy");
  const copy = await d.repo.getCopy(s);
  const paper = copy?.paper_id ? await d.repo.getPaper(copy.paper_id) : null;
  if (!copy || !paper || paper.teacher_id !== t.teacher_id) throw new ClassError(404, "No such copy.");
  return { copy, paper };
}

const sameQ = (a: string, b: string) => a.toLowerCase().replace(/^q/, "") === b.toLowerCase().replace(/^q/, "");

/** Class page of a free trial (class.html): the link token opens the trial's class. */
export async function classAction(
  token: string,
  action: string,
  b: Record<string, unknown>,
  d: TrialDeps,
): Promise<unknown> {
  const t = await classTrial(token, d);
  if (action === "login_link") {
    if (!d.loginLink) throw new ClassError(400, "not available");
    return await d.loginLink(t.contact_id!);
  }
  // The trial class page works on the teacher's current batch.
  const teacher = t.teacher_id ? await d.repo.getTeacher(t.teacher_id) : null;
  return await classActionFor({ ...trialCtx(t, d.now), batch_id: teacher?.current_batch_id ?? null }, action, b, d);
}

/** Planner actions work on one standard: a tuition teacher who teaches several chooses which. */
const PLANNER_ACTIONS = new Set([
  "taught",
  "syllabus",
  "taught_set",
  "test_add",
  "test_remove",
  "lesson_subjects",
  "lesson_chapters",
  "lesson_plan",
]);

/** The class context for the standard the page asked for, if it is one the teacher teaches. */
function forStandard(t: ClassCtx, b: Record<string, unknown>): ClassCtx {
  const want = Number(b.standard);
  const list = (t.view.standards as number[] | undefined) ?? [];
  if (!Number.isInteger(want) || want === t.standard || !list.includes(want) || t.division_id || t.batch_id) return t;
  return { ...t, standard: want };
}

/** The subjects a teacher may plan for: all 8, or a staff member's own. */
function plannerSubjects(t: ClassCtx): Subject[] {
  return SUBJECTS.filter((k) => subjectAllowed(t.subjects, k, null));
}

export async function classActionFor(
  t0: ClassCtx,
  action: string,
  b: Record<string, unknown>,
  d: TrialDeps,
): Promise<unknown> {
  const { repo, trials, scans } = d;
  const t = PLANNER_ACTIONS.has(action) ? forStandard(t0, b) : t0;

  switch (action) {
    case "info": {
      const [students, allPapers, sessions] = await Promise.all([
        trials.students(t.teacher_id, t.division_id, t.batch_id),
        trials.papers(t.teacher_id, 20, clsOf(t)),
        trials.sessions(t.teacher_id, 20, clsOf(t)),
      ]);
      const papers = allPapers.filter((p) => subjectAllowed(t.subjects, p.subject, p.subject_name ?? null));
      const views = await Promise.all(papers.map(async (p) => paperView(p, await trials.copies(p.id))));
      return {
        trial: t.view,
        class: t.view,
        students: students.map((s) => ({ id: s.id, roll: s.roll_no, name: s.display_name }))
          .sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true })),
        papers: views,
        scans: await (async () => {
          // Pages and copies of the last few days' scans, so a scan in progress shows its pages coming in.
          const recent = sessions.filter((s) => d.now.getTime() - new Date(s.created_at).getTime() < 3 * 864e5);
          const counts = await trials.scanCounts(recent.map((s) => s.id));
          return sessions.map((s) => ({
            id: s.id,
            paper_id: s.paper_id,
            label: s.label,
            status: s.status,
            created_at: s.created_at,
            open: s.status === "open" && new Date(s.expires_at) > d.now,
            pages: counts.get(s.id)?.pages ?? null,
            copies: counts.get(s.id)?.copies ?? null,
          }));
        })(),
      };
    }

    // Which students' parents are on Flairbary, with their numbers: the class's own roll list only.
    case "parents": {
      const roll = await trials.students(t.teacher_id, t.division_id, t.batch_id);
      return classParents(roll, await trials.parentsOf(roll.map((s) => s.id)));
    }

    case "students_save": {
      if (t.division_id) {
        throw new ClassError(400, "Your school or college keeps this roll list. Ask the office to change it.");
      }
      const list = parseRollList(String(b.text ?? ""));
      if (!list.length) throw new ClassError(400, "Add at least one roll number.");
      const existing = await trials.students(t.teacher_id, t.division_id, t.batch_id);
      if (existing.length + list.filter((s) => !existing.some((e) => e.roll_no === s.roll)).length > MAX_STUDENTS) {
        throw new ClassError(400, `A class can have up to ${MAX_STUDENTS} students.`);
      }
      for (const s of list) {
        await repo.upsertStudent(t.teacher_id, s.roll, t.batch_id ?? null, {
          display_name: s.name,
          board: t.board,
          standard: t.standard,
        });
      }
      return { saved: list.length };
    }

    case "students_remove": {
      // Roll numbers added by mistake (a typo, or "1-40" for a class of 38). A student with copies or a parent
      // stays, so no results or family link are lost.
      if (t.division_id) {
        throw new ClassError(400, "Your school or college keeps this roll list. Ask the office to change it.");
      }
      const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, MAX_STUDENTS));
      const mine = (await trials.students(t.teacher_id, t.division_id, t.batch_id)).filter((s) => ids.has(s.id));
      const removed: string[] = [];
      const kept: string[] = [];
      for (const s of mine) {
        const busy = (await repo.latestCopyForStudent(s.id)) || (await repo.getParentsOfStudent(s.id)).length;
        if (busy) kept.push(s.roll_no);
        else {
          await repo.deleteStudent(s.id);
          removed.push(s.roll_no);
        }
      }
      return { removed, kept };
    }

    case "paper_new": {
      const qFiles = paperFiles(b.question_files, MAX_PAPER_PAGES);
      const kFiles = paperFiles(b.key_files, MAX_PAPER_PAGES);
      const q = qFiles ? qFiles.length : Math.round(Number(b.question_pages));
      const k = kFiles ? kFiles.length : Math.round(Number(b.key_pages) || 0);
      if (!(q >= 1 && q <= MAX_PAPER_PAGES) || !(k >= 0 && k <= MAX_PAPER_PAGES)) {
        throw new ClassError(400, `Add 1 to ${MAX_PAPER_PAGES} pages of the question paper.`);
      }
      const subject = SUBJECTS.includes(String(b.subject) as Subject) ? String(b.subject) as Subject : null;
      if (t.subjects) {
        // Staff add papers only in the subjects they chose for this paid year.
        if (!t.subjects.length) throw new ClassError(400, "Choose your 2 subjects first (Settings).");
        if (!subject && !str(b.subject, 40)) throw new ClassError(400, "Choose the subject of the paper.");
        if (!subjectAllowed(t.subjects, subject, subject ? null : str(b.subject, 40))) {
          throw new ClassError(403, `You can add papers in your subjects only: ${t.subjects.join(", ")}.`);
        }
      }
      const paper = await repo.createPaper(t.teacher_id, {
        board: t.board,
        standard: t.standard,
        subject,
        subject_name: subject ? null : str(b.subject, 40),
        // The class it was set for: its roll list, results and Planner.
        division_id: t.division_id,
        batch_id: t.batch_id ?? null,
      });
      const base = `t/${t.teacher_id}/web/${paper.id}`;
      const qPaths = Array.from({ length: q }, (_, i) => `${base}/q${i + 1}.${qFiles?.[i] ?? "jpg"}`);
      const kPaths = Array.from({ length: k }, (_, i) => `${base}/k${i + 1}.${kFiles?.[i] ?? "jpg"}`);
      await repo.updatePaper(paper.id, { question_image_paths: qPaths, key_image_paths: kPaths });
      const urls = await scans.uploadUrls([...qPaths, ...kPaths]);
      return { paper_id: paper.id, question_urls: urls.slice(0, q), key_urls: urls.slice(q) };
    }

    case "paper_ready": {
      const p = await ownPaper(t, b.paper_id, d);
      await repo.updatePaper(p.id, { scheme: null, scheme_approved: false });
      await repo.enqueue("draft_scheme", { paper_id: p.id, teacher_contact_id: t.contact_id });
      return { ok: true };
    }

    case "paper_remove": {
      // A paper added by mistake, or one whose photos didn't upload. Papers with copies stay, so results aren't lost.
      const p = await ownPaper(t, b.paper_id, d);
      const copies = (await trials.copies(p.id)).filter((c) => c.status !== "cancelled");
      if (copies.length) {
        throw new ClassError(409, "This paper has copies, so it stays with their results.");
      }
      await repo.deletePaper(p.id);
      return { ok: true };
    }

    // The question paper and answer key as they were sent (photos, PDF or Word), for the paper's page.
    case "paper_files": {
      const p = await ownPaper(t, b.paper_id, d);
      const all = [...p.question_image_paths, ...p.key_image_paths];
      const urls = all.length ? await scans.viewUrls(all, 1800) : [];
      const n = p.question_image_paths.length;
      return {
        question: filesWithLinks(p.question_image_paths, urls.slice(0, n)),
        key: filesWithLinks(p.key_image_paths, urls.slice(n)),
      };
    }

    // An answer key added later on the website: upload links first, then key_save with the paths that uploaded.
    case "key_add": {
      const p = await ownPaper(t, b.paper_id, d);
      const files = paperFiles(b.files, MAX_PAPER_PAGES) ?? [];
      if (!files.length) throw new ClassError(400, "Choose the photos, PDF or Word file of the answer key.");
      if (files.length + p.key_image_paths.length > MAX_PAPER_PAGES) {
        throw new ClassError(400, `An answer key can have up to ${MAX_PAPER_PAGES} files.`);
      }
      const at = d.now.getTime().toString(36);
      const paths = files.map((ext, i) => `t/${t.teacher_id}/web/${p.id}/k${at}-${i + 1}.${ext}`);
      return { paths, urls: await scans.uploadUrls(paths) };
    }
    case "key_save": {
      const p = await ownPaper(t, b.paper_id, d);
      const mine = `t/${t.teacher_id}/web/${p.id}/k`;
      const paths = (Array.isArray(b.paths) ? b.paths : []).map(String)
        .filter((x) => x.startsWith(mine) && !p.key_image_paths.includes(x) && PAPER_FILES.has(x.split(".").pop()!));
      if (!paths.length) throw new ClassError(400, "Upload the answer key again.");
      const key = [...p.key_image_paths, ...paths].slice(0, MAX_PAPER_PAGES);
      // The marks for each question are read again with the key, unless the teacher has approved them (then only
      // when they ask: their own changes would be replaced).
      const again = !p.scheme_approved || b.read_again === true;
      await repo.updatePaper(p.id, {
        key_image_paths: key,
        ...(again ? { scheme: null, scheme_approved: false } : {}),
      });
      if (again) await repo.enqueue("draft_scheme", { paper_id: p.id, teacher_contact_id: t.contact_id });
      return { key_pages: key.length, reading: again };
    }

    case "scheme_save": {
      const p = await ownPaper(t, b.paper_id, d);
      if (!p.scheme) throw new ClassError(409, "The marking scheme is not ready yet.");
      const maxes = (b.max ?? {}) as Record<string, unknown>;
      const exact = (b.exact ?? {}) as Record<string, unknown>;
      const scheme = p.scheme.map((s) => {
        const v = Number(maxes[s.q]);
        const item = Number.isFinite(v) && v > 0 && v <= 100 ? { ...s, max: Math.round(v * 2) / 2 } : { ...s };
        if (s.q in exact) {
          item.exact = exact[s.q] === true;
          item.mark_by = item.exact ? "exact" : item.mark_by === "exact" ? defaultMarkBy(item.type) : item.mark_by;
        }
        return item;
      });
      await repo.updatePaper(p.id, { scheme, scheme_approved: true });
      return { ok: true, total: schemeTotal(scheme) };
    }

    // ---------- the full question editor and the rules for checking ----------
    case "question_kinds":
      return {
        types: Object.entries(QUESTION_TYPES).map(([key, v]) => ({ key, label: v.label, by: v.by })),
        mark_by: Object.entries(MARK_BY).map(([key, v]) => ({ key, label: v.label, text: v.help })),
      };
    case "scheme_edit": {
      const p = await ownPaper(t, b.paper_id, d);
      let scheme;
      try {
        scheme = cleanTeacherScheme(b.items);
      } catch (e) {
        throw new ClassError(400, (e as Error).message);
      }
      await repo.updatePaper(p.id, { scheme, scheme_approved: true });
      const marked = (await trials.copies(p.id)).filter((c) => c.result && c.status !== "cancelled").length;
      return { ok: true, total: schemeTotal(scheme), marked };
    }
    case "remark": {
      // Marks this paper's copies again with the edited questions and rules (from the stored readings).
      const p = await ownPaper(t, b.paper_id, d);
      const copies = (await trials.copies(p.id)).filter((c) => c.result && c.status !== "cancelled");
      for (const c of copies) await repo.enqueue("remark_copy", { copy_id: c.id });
      return { queued: copies.length };
    }
    case "rules": {
      const teacher = await repo.getTeacher(t.teacher_id);
      const p = b.paper_id ? await ownPaper(t, b.paper_id, d) : null;
      return {
        rules: CHECK_RULES,
        teacher: teacher?.check_rules ?? DEFAULT_RULES,
        paper: p ? p.check_rules ?? null : null,
      };
    }
    case "rules_save": {
      const rules = cleanRules(b.rules);
      if (b.paper_id) {
        const p = await ownPaper(t, b.paper_id, d);
        await repo.updatePaper(p.id, { check_rules: b.use_mine === true ? null : rules });
      } else await repo.updateTeacher(t.teacher_id, { check_rules: rules });
      return { ok: true, on: rules.on.length + rules.custom.length };
    }

    case "scan_start": {
      if (!on("scanner")) throw new ClassError(403, OFF);
      const p = await ownPaper(t, b.paper_id, d);
      if (!(await trials.students(t.teacher_id, t.division_id, t.batch_id)).length) {
        throw new ClassError(400, "Add your roll list first.");
      }
      const subject = p.subject_name ?? p.subject ?? "";
      const label = [t.class_name, subject].filter(Boolean).join(" · ").slice(0, 80) || "Test";
      const token = newToken();
      await scans.createSession({
        teacher_id: t.teacher_id,
        contact_id: t.contact_id,
        paper_id: p.id,
        division_id: p.division_id ?? t.division_id,
        batch_id: p.division_id ? null : p.batch_id ?? t.batch_id ?? null,
        label,
        scan_token_hash: await hashToken(token),
        expires_at: new Date(d.now.getTime() + SCAN_LINK_DAYS * 864e5).toISOString(),
      });
      return { link: `${d.siteUrl}/scan.html#t=${token}&api=${encodeURIComponent(d.apiBase)}`, label };
    }

    case "review_link": {
      const sid = String(b.session_id ?? "");
      if (!ROW_ID.test(sid)) throw new ClassError(400, "bad scan");
      const s = await scans.getSession(sid);
      if (!s || s.teacher_id !== t.teacher_id) throw new ClassError(404, "No such scan.");
      if (s.status === "open") throw new ClassError(409, "Finish scanning first; then you can check the sorting.");
      const token = newToken();
      await scans.updateSession(s.id, { review_token_hash: await hashToken(token) });
      return { link: `${d.siteUrl}/review.html#t=${token}&api=${encodeURIComponent(d.apiBase)}` };
    }

    case "results": {
      const p = await ownPaper(t, b.paper_id, d);
      const [copies, students] = await Promise.all([
        trials.copies(p.id),
        trials.students(t.teacher_id, p.division_id ?? t.division_id, p.batch_id ?? t.batch_id),
      ]);
      const who = new Map(students.map((s) => [s.id, s]));
      const rows = copies.filter((c) => c.status !== "cancelled").map((c) => {
        const s = c.student_id ? who.get(c.student_id) : undefined;
        return {
          id: c.id,
          roll: s?.roll_no ?? "?",
          name: s?.display_name ?? null,
          status: c.status,
          total: c.total,
          max_total: c.max_total,
          pages: c.page_paths.length,
          to_confirm: Boolean(c.result?.needs_teacher),
          held: c.report_hold === "teacher",
          checked: Boolean(c.checked_at),
          weakest_topic: c.result?.weakest_topic ?? null,
          marks: c.result?.marks.map((m) => ({
            q: m.q,
            awarded: m.awarded,
            max: m.max,
            lost: m.lost,
            good: m.good,
            flagged: m.needs_teacher,
            why: m.reason_for_flag ?? null,
            steps: m.steps ?? null,
            kind: m.kind ?? null,
          })) ?? [],
        };
      }).sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
      const marked = rows.filter((r) => r.total !== null && r.max_total);
      const avg = marked.length
        ? Math.round(marked.reduce((n, r) => n + (r.total! / r.max_total!) * 100, 0) / marked.length)
        : null;
      const seen = new Set(rows.map((r) => r.roll));
      return {
        paper: paperView({ ...(p as PaperRow) }, copies),
        rows,
        average_pct: avg,
        missing: students.filter((s) => !seen.has(s.roll_no)).map((s) => s.roll_no)
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      };
    }

    case "copy_pages": {
      const { copy } = await ownCopy(t, b.copy_id, d);
      let checked: string | null = null;
      if (d.checkedLink && copy.result) {
        try {
          checked = await d.checkedLink(copy.id);
        } catch (e) {
          console.error("checked copy for teacher", copy.id, e);
        }
      }
      return {
        pages: copy.page_paths.length ? await scans.viewUrls(copy.page_paths, 1800) : [],
        pens: pensFor(copy.reading_a, copy.result),
        checked,
      };
    }

    // One copy to check on the website (the link in the teacher's WhatsApp message): the answer pages with the
    // red-pen marks, every question's marks and what Flairbary read, the questions and expected answers, and the
    // other copies of the test that wait for a check.
    case "copy_view": {
      const { copy, paper } = await ownCopy(t, b.copy_id, d);
      if (!subjectAllowed(t.subjects, paper.subject, paper.subject_name ?? null)) {
        throw new ClassError(404, "No such copy.");
      }
      const [copies, students] = await Promise.all([
        trials.copies(paper.id),
        trials.students(t.teacher_id, paper.division_id ?? t.division_id, paper.batch_id ?? t.batch_id),
      ]);
      const who = new Map(students.map((s) => [s.id, s]));
      const me = copy.student_id ? who.get(copy.student_id) ?? await repo.getStudentById(copy.student_id) : null;
      const rollOf = (c: { student_id: string | null }) =>
        (c.student_id ? who.get(c.student_id)?.roll_no : null) ?? "?";
      const list = copies.filter((c) => c.status !== "cancelled")
        .map((c) => ({
          id: c.id,
          roll: c.id === copy.id && me ? me.roll_no : rollOf(c),
          check: Boolean(c.result?.needs_teacher),
        }))
        .sort((x, y) => numeric(x.roll, y.roll));
      const pens = pensFor(copy.reading_a, copy.result);
      let checked: string | null = null;
      if (copy.checked_at && d.checkedLink) {
        try {
          checked = await d.checkedLink(copy.id);
        } catch (e) {
          console.error("checked copy for teacher", copy.id, e);
        }
      }
      const held = copies.filter((c) => c.report_hold === "teacher");
      const read = new Map((copy.reading_a ?? []).map((r) => [r.q.toLowerCase().replace(/^q\.?\s*/, ""), r]));
      return {
        paper: {
          id: paper.id,
          subject: paper.subject_name ?? paper.subject,
          created_at: (paper as Partial<PaperRow>).created_at ?? null,
          scheme_total: paper.scheme ? schemeTotal(paper.scheme) : null,
          scheme: (paper.scheme ?? []).map((x) => ({
            q: x.q,
            max: x.max,
            type: x.type,
            question: x.question ?? null,
            answer: x.answer ?? null,
            points: x.points.slice(0, 10),
          })),
          // Class tests: reports ready to go with "Send to parents", and those still waiting for a check.
          to_send: held.filter((c) => c.status === "done" && !c.result?.needs_teacher).length,
          held: held.length,
        },
        copy: {
          id: copy.id,
          roll: me?.roll_no ?? "?",
          name: me?.display_name ?? null,
          student_id: copy.student_id,
          status: copy.status,
          total: copy.total,
          max_total: copy.max_total,
          to_confirm: Boolean(copy.result?.needs_teacher),
          held: copy.report_hold === "teacher",
          created_at: copy.created_at ?? null,
          weakest_topic: copy.result?.weakest_topic ?? null,
          marks: (copy.result?.marks ?? []).map((m) => ({
            q: m.q,
            awarded: m.awarded,
            max: m.max,
            lost: m.lost,
            good: m.good,
            flagged: m.needs_teacher,
            why: m.reason_for_flag ?? null,
            steps: m.steps ?? null,
            kind: m.kind ?? null,
            counted: m.counted !== false,
            read: read.get(m.q.toLowerCase().replace(/^q\.?\s*/, ""))?.text ?? null,
          })),
        },
        pages: copy.page_paths.length ? await scans.viewUrls(copy.page_paths, 3600) : [],
        pens,
        checked,
        copies: list,
      };
    }

    case "copy_fix": {
      const { copy, paper } = await ownCopy(t, b.copy_id, d);
      if (!copy.result) throw new ClassError(409, "This copy is not marked yet.");
      const item = copy.result.marks.find((m) => sameQ(m.q, String(b.q ?? "")));
      if (!item) throw new ClassError(400, "No such question.");
      const mark = Math.max(0, Math.min(item.max, Math.round(Number(b.mark) * 2) / 2));
      if (!Number.isFinite(mark)) throw new ClassError(400, "Enter the marks.");
      const reason = str(b.reason, 200) ?? "";
      // The parent's report goes once: when the last doubtful answer is settled. A copy already reported isn't
      // sent again for every changed mark (the family sees the new marks on their dashboard).
      const wasWaiting = Boolean(copy.result.needs_teacher);
      const aiMark = item.awarded;
      item.awarded = mark;
      item.needs_teacher = false;
      copy.result.total = copy.result.marks.reduce((n, m) => n + m.awarded, 0);
      copy.result.needs_teacher = copy.result.marks.some((m) => m.needs_teacher);
      const again = !wasWaiting && copy.status === "done" && aiMark !== mark && correctedReportDue(copy.result, d.now);
      await repo.updateCopy(copy.id, {
        result: copy.result,
        total: copy.result.total,
        ...(copy.result.needs_teacher ? {} : { status: "done" }),
      });
      // Families who opted out of learning: their child's answers aren't kept as examples.
      const optedOut = copy.student_id
        ? (await repo.getParentsOfStudent(copy.student_id)).some((x) => x.learning_opt_out)
        : false;
      if (aiMark !== mark && !optedOut) {
        const scheme = paper.scheme?.find((s) => sameQ(s.q, item.q));
        const reading = copy.reading_a?.find((r) => sameQ(r.q, item.q));
        await repo.saveCorrection({
          copy_id: copy.id,
          teacher_id: t.teacher_id,
          board: paper.board,
          standard: paper.standard,
          subject: paper.subject,
          question_type: scheme?.type ?? "short",
          question_text: scheme?.question ?? "",
          student_answer_text: reading?.text ?? "",
          ai_mark: aiMark,
          correct_mark: mark,
          max_mark: item.max,
          reason,
        });
        if (reason) await repo.enqueue("learn_from_fix", { teacher_id: t.teacher_id, reason, ai_mark: aiMark, mark });
      }
      if (wasWaiting && !copy.result.needs_teacher) await repo.enqueue("send_report", { copy_id: copy.id });
      if (again) await repo.enqueue("send_report", { copy_id: copy.id }, CORRECTED_REPORT_DELAY_S);
      return { total: copy.result.total, to_confirm: copy.result.needs_teacher };
    }

    case "copy_ok": {
      const { copy } = await ownCopy(t, b.copy_id, d);
      if (!copy.result) throw new ClassError(409, "This copy is not marked yet.");
      if (!copy.result.needs_teacher) return { ok: true }; // already accepted and reported
      for (const m of copy.result.marks) m.needs_teacher = false;
      copy.result.needs_teacher = false;
      await repo.updateCopy(copy.id, { result: copy.result, status: "done" });
      await repo.enqueue("send_report", { copy_id: copy.id });
      return { ok: true, held: copy.report_hold === "teacher" };
    }

    // Class tests: the parents of every ready copy get their reports and pen-checked copies now.
    case "send_reports": {
      const p = await ownPaper(t, b.paper_id, d);
      return await releaseReports(p.id, repo, d.now);
    }

    // ---------- what the class has been taught, and the next test ----------
    case "taught": {
      if (!d.practice) return { taught: [], tests: [], subjects: SUBJECTS };
      const scope = classScope(t);
      const [taught, tests] = await Promise.all([
        d.practice.listTaught(scope),
        d.practice.listTests(scope, dayIST(d.now)),
      ]);
      return { taught, tests, subjects: plannerSubjects(t), standard: t.standard, board: t.board };
    }
    case "syllabus": {
      const subject = String(b.subject ?? "");
      if (!SUBJECTS.includes(subject as Subject)) throw new ClassError(400, "Choose a subject.");
      if (!d.syllabus || !t.standard) return { topics: [] };
      return { topics: await d.syllabus(t.board, String(t.standard), subjectLabelEn(subject as Subject)) };
    }
    case "taught_set": {
      if (!d.practice) throw new ClassError(400, "not available");
      const subject = String(b.subject ?? "");
      if (!SUBJECTS.includes(subject as Subject)) throw new ClassError(400, "Choose a subject.");
      const topic = str(b.topic, 60);
      if (!topic) throw new ClassError(400, "Type the chapter.");
      if (b.taught === false) await d.practice.removeTaught(classScope(t), subject, topic);
      else await d.practice.addTaught(classScope(t), subject, [topic], "teacher");
      return { ok: true };
    }
    case "test_add": {
      if (!d.practice) throw new ClassError(400, "not available");
      const subject = String(b.subject ?? "");
      if (!SUBJECTS.includes(subject as Subject)) throw new ClassError(400, "Choose a subject.");
      const day = String(b.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < dayIST(d.now)) {
        throw new ClassError(400, "Choose a date from today on.");
      }
      const chapters = String(b.chapters ?? "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
      const test = await d.practice.addTest(classScope(t), subject, day, chapters);
      if (chapters.length) await d.practice.addTaught(classScope(t), subject, chapters, "test");
      return test;
    }
    case "test_remove": {
      if (!d.practice) throw new ClassError(400, "not available");
      await d.practice.removeTest(classScope(t), String(b.id ?? ""));
      return { ok: true };
    }

    // ---------- lesson planner (free in the trial): plans for a chapter the teacher chooses ----------
    case "lesson_subjects": {
      if (!d.practice) return { subjects: [] };
      const since = new Date(d.now.getTime() - LESSON_LOOKBACK_DAYS * 864e5).toISOString();
      const counts = new Map((await d.practice.classSubjects(lessonRef(t), since)).map((r) => [r.subject, r.copies]));
      return {
        subjects: plannerSubjects(t).map((k) => ({ key: k, label: subjectLabelEn(k), copies: counts.get(k) ?? 0 })),
      };
    }
    case "lesson_chapters": {
      if (!d.practice) return { chapters: [], tested: [] };
      const subject = String(b.subject ?? "");
      if (!SUBJECTS.includes(subject as Subject)) throw new ClassError(400, "Choose a subject.");
      const chapters = d.syllabus && t.standard
        ? await d.syllabus(t.board, String(t.standard), subjectLabelEn(subject as Subject)).catch(() => [])
        : [];
      return { chapters, tested: await testedTopics(d.practice, lessonRef(t), subject, d.now) };
    }
    case "lesson_plan": {
      if (!on("lesson_planner")) throw new ClassError(403, OFF);
      if (!d.practice) throw new ClassError(400, "not available");
      const subject = str(b.subject, 80);
      if (!subject || !plannerSubjects(t).includes(subject as Subject)) throw new ClassError(400, "Choose a subject.");
      const label = subjectLabelEn(subject as Subject);
      const named = t.standard && new RegExp(`\\b(std|class|standard)\\.?\\s*${t.standard}\\b`, "i").test(t.class_name);
      const cls = t.standard && !named ? `${t.class_name} · Std ${t.standard}` : t.class_name;
      const chapter = str(b.chapter, 80) ?? "";
      const outline = chapter && d.outline && t.standard
        ? await d.outline(t.board, String(t.standard), label, chapter)
        : null;
      return await lessonForClass(d.practice, lessonRef(t), subject, cls, label, d.now, {
        chapter,
        outline,
        minutes: b.minutes as number,
      });
    }
  }
  throw new ClassError(400, "unknown action");
}

function lessonRef(t: ClassCtx): ClassRef {
  return { teacher_id: t.teacher_id, standard: t.standard, batch_id: t.batch_id ?? null };
}

/** Taught topics and tests of a class: the batch (tuition), else the teacher's standard (or every standard). */
export function classScopeOf(t: ClassCtx) {
  return { teacher_id: t.teacher_id, standard: t.standard ? String(t.standard) : null, batch_id: t.batch_id ?? null };
}
const classScope = classScopeOf;

/** Subject names as Paper Maker uses them, so both share the cached syllabus. */
const PM_NAMES: Record<Subject, string> = {
  english: "English",
  hindi: "Hindi",
  marathi: "Marathi",
  sanskrit: "Sanskrit",
  science: "Science",
  maths: "Mathematics",
  history: "History",
  geography: "Geography",
};
const subjectLabelEn = (s: Subject) => PM_NAMES[s];

/** Changed from the Admin page (Prices, limits and switches). */
export function setTrialDays(v: number) {
  TRIAL_DAYS = v;
}
