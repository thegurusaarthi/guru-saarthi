// Parents on the website: signing up, their own child (with school and tuition details), checking a test
// themselves, asking for a plan, and asking to link their child to a class or school that joined Flairbary.
//
// A parent who signs up gets a website-only record ("web:<number>") and a child record of their own. That record is
// never one a teacher or school made, so signing up shows no other child's marks. Joining a class happens only
// through the class's join link, or through a link request that Flairbary approves after checking with the class.

import { givePractice, type MakePractice, type PracticeBank, practiceOf } from "./practice_papers.ts";
import { pensFor } from "./redpen.ts";
import type { Accounts } from "./accounts.ts";
import { monthStartIST, PARENT_UPLOADS, parentUploads, PLANS, TESTS_ADDON } from "./billing.ts";
import { hashPassword } from "./passwords.ts";
import type { Repo } from "./repo.ts";
import type { Pulse } from "./live.ts";
import { filesWithLinks } from "./paper_files.ts";
import type { ScanStore } from "./scan_api.ts";
import { type Board, BOARDS, type Subject, SUBJECTS } from "./types.ts";
import {
  alreadyOnFlairbary,
  AuthError,
  cleanEmail,
  cleanUserPhone,
  sendConfirm,
  type SendMail,
  userPasswordProblem,
  type UserStore,
} from "./user_auth.ts";
import { hashToken, newToken } from "./accounts.ts";

export interface ChildDetails {
  school_name: string | null;
  school_area: string | null;
  medium: string | null;
  tuition_name: string | null;
  tuition_teacher: string | null;
  tuition_area: string | null;
  tuition_phone: string | null;
}

export interface OwnChild {
  id: string;
  display_name: string | null;
  standard: number | null;
  standard_label: string | null;
  board: Board | null;
  track: "school" | "degree";
  details: ChildDetails | null;
}

/** A question paper the parent sent (WhatsApp "Check a test") whose answer pages haven't come yet. */
export interface WaitingPaper {
  paper_id: string;
  subject: string | null;
  created_at: string;
  question_pages: number;
  key_pages: number;
  /** The marking scheme has been read from it. */
  read: boolean;
}

export interface UploadRow {
  copy_id: string;
  paper_id: string;
  student_id: string | null;
  subject: string | null;
  status: string;
  total: number | null;
  max_total: number | null;
  created_at: string;
}

export interface LinkRequest {
  id: string;
  parent_id: string;
  own_student_id: string;
  target_kind: "teacher" | "division";
  target_id: string;
  /** Tuition: the batch whose code the parent used (roll numbers are per batch). */
  batch_id?: string | null;
  target_label: string | null;
  roll_no: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  note: string | null;
  created_at: string;
}

export interface ParentStore {
  createChild(
    parentId: string,
    f: {
      display_name: string;
      standard: number | null;
      standard_label: string | null;
      board: Board | null;
      track: "school" | "degree";
    },
  ): Promise<{ id: string }>;
  ownChildren(parentId: string): Promise<OwnChild[]>;
  saveDetails(studentId: string, parentId: string, d: ChildDetails): Promise<void>;
  /** The plan the parent has for this child record (or the record that covers it), e.g. "s_all"; null without one. */
  planOf(parentId: string, studentId: string): Promise<string | null>;
  createPaper(
    parentId: string,
    f: { board: Board | null; standard: number | null; subject: Subject | null; subject_name: string | null },
  ): Promise<{ id: string }>;
  /** Copies on the parent's own papers since a date, newest first. */
  uploads(parentId: string, sinceIso: string): Promise<UploadRow[]>;
  /** The parent's own question papers since a date that have no copy yet (answers not scanned), newest first. */
  papersWaiting(parentId: string, sinceIso: string): Promise<WaitingPaper[]>;
  /** Fingerprint of everything the parent's dashboard shows (live.ts). */
  pulse(parentId: string): Promise<Pulse>;
  /** A class or school division by the code on its join link. */
  classByCode(
    code: string,
  ): Promise<{ kind: "teacher" | "division"; id: string; label: string; batch_id?: string | null } | null>;
  addLinkRequest(r: Omit<LinkRequest, "id" | "status" | "note" | "created_at">): Promise<{ id: string }>;
  linkRequests(parentId: string): Promise<LinkRequest[]>;
  addPlanRequest(parentId: string, studentId: string, plan: string): Promise<void>;
  /** Open (not yet handled) plan and add-on requests of the parent. */
  openPlanRequests(parentId: string): Promise<{ student_id: string; plan: string }[]>;
}

export interface ParentDeps {
  repo: Repo;
  accounts: Accounts;
  users: UserStore;
  parents: ParentStore;
  scans: ScanStore;
  now: Date;
  ip: string;
  /** Emails (confirming the address after sign-up). */
  mail?: { send?: SendMail; siteUrl: string };
  /** Practice papers: the shared bank, and Paper Maker to write a new one when the bank has none left. */
  bank?: PracticeBank;
  makePractice?: MakePractice;
  /** The short link to a kept pen-checked copy. */
  copyLink?: (copyId: string) => Promise<string>;
  /** A download link for a kept copy (the PDF with the red-pen marks drawn in). */
  fileLink?: (fileId: string, name: string) => Promise<string>;
}

export const MAX_PAGES = 12;
export const MAX_COPY_PAGES = 24;
export const CONSENT_WEB = "web-2026-12";

function str(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
}

/** The child's class: Std 5–12, or a degree course year ("FY BCom"). */
export function cleanChild(b: Record<string, unknown>) {
  const name = str(b.child_name ?? b.name, 40);
  if (!name) throw new AuthError(400, "Enter your child's first name.");
  const std = Number(b.standard);
  const degree = str(b.course, 40);
  let standard: number | null = null;
  let standard_label: string | null = null;
  let track: "school" | "degree" = "school";
  if (Number.isInteger(std) && std >= 5 && std <= 12) standard = std;
  else if (degree) {
    track = "degree";
    standard_label = degree;
  } else throw new AuthError(400, "Choose your child's standard, or type the degree course and year.");
  const board = BOARDS.includes(String(b.board) as Board) ? String(b.board) as Board : null;
  return { display_name: name, standard, standard_label, board, track };
}

export function cleanDetails(b: Record<string, unknown>): ChildDetails {
  const d = {
    school_name: str(b.school_name, 100),
    school_area: str(b.school_area, 80),
    medium: str(b.medium, 20),
    tuition_name: str(b.tuition_name, 100),
    tuition_teacher: str(b.tuition_teacher, 60),
    tuition_area: str(b.tuition_area, 80),
    tuition_phone: null as string | null,
  };
  const phone = String(b.tuition_phone ?? "").replace(/\D/g, "");
  if (phone) d.tuition_phone = phone.length === 10 ? `91${phone}` : phone.slice(0, 15);
  return d;
}

/** A parent signs up on the website with their child's details. */
export async function signUpParent(b: Record<string, unknown>, d: ParentDeps) {
  const { users, repo, parents, now, ip } = d;
  const name = str(b.name, 60);
  if (!name) throw new AuthError(400, "Enter your name.");
  const phone = cleanUserPhone(b.phone)!;
  const email = cleanEmail(b.email)!;
  const password = String(b.password ?? "");
  const problem = userPasswordProblem(password);
  if (problem) throw new AuthError(400, problem);
  if (b.agree !== true) {
    throw new AuthError(
      400,
      "Please confirm you are the child's parent or guardian, and accept the Terms and the Privacy Policy.",
    );
  }
  const child = cleanChild((b.child ?? {}) as Record<string, unknown>);
  const details = cleanDetails((b.child ?? {}) as Record<string, unknown>);
  if (!details.school_name) throw new AuthError(400, "Enter your child's school or college.");

  const since = new Date(now.getTime() - 3600e3).toISOString();
  if (ip && (await users.countEvents("signup", await hashToken(`signup:${ip}`), since)) >= 5) {
    throw new AuthError(429, "Too many new accounts from this network. Please try again in an hour.");
  }
  // Already on Flairbary (for example through WhatsApp): sign in instead, setting a first password if needed.
  const exists = await alreadyOnFlairbary(users, phone);
  if (exists) throw exists;
  if (await users.loginByEmail(email)) {
    throw new AuthError(409, "This email already has a Flairbary account. Sign in instead.", { code: "email_taken" });
  }
  if (ip) await users.addEvent("signup", await hashToken(`signup:${ip}`));

  const contact = await repo.getOrCreateContact(`web:${phone}`, name);
  await repo.updateContact(contact.id, { name, role: "parent", state: "p_ready", state_data: {} });
  const parent = await repo.getOrCreateParent(contact.id);
  const own = await parents.createChild(parent.id, child);
  await parents.saveDetails(own.id, parent.id, details);
  await repo.linkParentStudent(parent.id, own.id, {
    subjects: [],
    consent_at: now.toISOString(),
    consent_text_version: CONSENT_WEB,
    joined_via: "own",
  });
  await users.saveLogin({ contact_id: contact.id, email, phone, password_hash: await hashPassword(password) });
  await users.updateLogin(contact.id, { last_login_at: now.toISOString() });
  if (d.mail) await sendConfirm(users, contact.id, d.mail.send, d.mail.siteUrl, now).catch(() => false);
  const token = newToken();
  const expires_at = new Date(now.getTime() + 30 * 864e5).toISOString();
  await users.saveSession(await hashToken(token), contact.id, expires_at);
  return { token, expires_at };
}

async function parentOf(contactId: string, d: ParentDeps) {
  const parent = await d.repo.getParentByContact(contactId);
  if (!parent) throw new AuthError(403, "This part of Flairbary is for parents.");
  return parent;
}

async function ownChild(parentId: string, studentId: unknown, d: ParentDeps) {
  const kids = await d.parents.ownChildren(parentId);
  const k = kids.find((x) => x.id === String(studentId ?? ""));
  if (!k) throw new AuthError(404, "Choose your child.");
  return k;
}

/** A child whose tests the parent can check: their own record, or a class's record of their child. */
async function checkable(parentId: string, studentId: unknown, d: ParentDeps) {
  const sid = String(studentId ?? "");
  const [own, links] = await Promise.all([d.parents.ownChildren(parentId), d.repo.getParentLinks(parentId)]);
  const link = links.find((l) => l.student.id === sid);
  const mine = own.find((x) => x.id === sid);
  if (!mine && !link) throw new AuthError(404, "Choose your child.");
  const st = link?.student;
  return {
    id: sid,
    display_name: mine?.display_name ?? st?.display_name ?? null,
    board: mine?.board ?? st?.board ?? null,
    standard: mine?.standard ?? st?.standard ?? null,
    track: mine?.track ?? st?.track ?? "school",
    addon_until: link?.tests_addon_until ?? null,
  };
}

/** Tests this month for one child: allowed (plan + add-on), used, and the add-on. */
async function testCount(parentId: string, kid: { id: string; addon_until: string | null }, d: ParentDeps) {
  const plan = await d.parents.planOf(parentId, kid.id);
  const allowed = parentUploads(plan, kid.addon_until, d.now);
  const used = await d.accounts.countQuotaCopies(`parent:${parentId}:${kid.id}`, monthStartIST(d.now));
  const addon = Boolean(kid.addon_until && new Date(kid.addon_until) > d.now);
  return { plan, allowed, used, addon, addon_until: addon ? kid.addon_until : null };
}

/**
 * Everything the parent's own side needs: their children, plans, tests this month, link requests, and the class
 * records of their children that a plan covers (tests can be checked for those too).
 */
export async function ownSide(contactId: string, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const [kids, links, open] = await Promise.all([
    d.parents.ownChildren(parent.id),
    d.repo.getParentLinks(parent.id),
    d.parents.openPlanRequests(parent.id),
  ]);
  const uploads = await d.parents.uploads(parent.id, new Date(d.now.getTime() - 60 * 864e5).toISOString());
  const requests = await d.parents.linkRequests(parent.id);
  const addonOf = (id: string) => links.find((l) => l.student.id === id)?.tests_addon_until ?? null;
  const side = async (id: string) => {
    const c = await testCount(parent.id, { id, addon_until: addonOf(id) }, d);
    return {
      plan: c.plan,
      plan_label: c.plan && c.plan in PLANS ? PLANS[c.plan as keyof typeof PLANS].label : null,
      uploads_allowed: c.allowed,
      uploads_used: c.used,
      addon: c.addon,
      addon_until: c.addon_until,
      addon_requested: open.some((r) => r.student_id === id && r.plan === TESTS_ADDON.code),
      plan_requested: open.find((r) => r.student_id === id && r.plan !== TESTS_ADDON.code)?.plan ?? null,
      uploads: uploads.filter((u) => u.student_id === id),
      practice: d.bank && c.plan
        ? await practiceOf(id, new Set(uploads.filter((u) => u.student_id === id).map((u) => u.paper_id)), {
          bank: d.bank,
          now: d.now,
        })
        : null,
    };
  };
  const children = await Promise.all(kids.map(async (k) => ({
    ...k,
    ...(await side(k.id)),
    link_requests: requests.filter((r) => r.own_student_id === k.id),
  })));
  const ownIds = new Set(kids.map((k) => k.id));
  const classKids = links.filter((l) => !ownIds.has(l.student.id) && !(l.child_ref && ownIds.has(l.child_ref)));
  const classChecks =
    (await Promise.all(classKids.map(async (l) => ({ id: l.student.id, ...(await side(l.student.id)) }))))
      .filter((c) => c.plan);
  return {
    own_children: children,
    class_checks: classChecks,
    // Question papers sent on WhatsApp ("Check a test") whose answer pages haven't been scanned yet.
    papers_waiting: await d.parents.papersWaiting(parent.id, new Date(d.now.getTime() - 30 * 864e5).toISOString()),
    limits: PARENT_UPLOADS,
    addon: { rupees: TESTS_ADDON.paise / 100, tests: TESTS_ADDON.tests },
  };
}

/** The parent asks for the ₹49 add-on (20 more tests a month) for a child on a paid plan. */
export async function addonRequest(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const kid = await checkable(parent.id, b.student_id, d);
  const c = await testCount(parent.id, kid, d);
  if (!c.plan) {
    throw new AuthError(402, "The add-on is for children on a paid plan. Choose a plan first.");
  }
  if (c.addon && new Date(c.addon_until!).getTime() - d.now.getTime() > 7 * 864e5) {
    throw new AuthError(409, "The add-on is already on for this child.");
  }
  const open = await d.parents.openPlanRequests(parent.id);
  if (open.some((r) => r.student_id === kid.id && r.plan === TESTS_ADDON.code)) {
    throw new AuthError(409, "You've already asked for the add-on. We'll send the payment link soon.");
  }
  await d.parents.addPlanRequest(parent.id, kid.id, TESTS_ADDON.code);
  return { ok: true, label: TESTS_ADDON.label, amount_paise: TESTS_ADDON.paise };
}

export async function addChild(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  if ((await d.parents.ownChildren(parent.id)).length >= 6) throw new AuthError(400, "Up to 6 children can be added.");
  const child = cleanChild(b);
  const details = cleanDetails(b);
  if (!details.school_name) throw new AuthError(400, "Enter your child's school or college.");
  if (b.agree !== true) throw new AuthError(400, "Please confirm you are the child's parent or guardian.");
  const own = await d.parents.createChild(parent.id, child);
  await d.parents.saveDetails(own.id, parent.id, details);
  await d.repo.linkParentStudent(parent.id, own.id, {
    subjects: [],
    consent_at: d.now.toISOString(),
    consent_text_version: CONSENT_WEB,
    joined_via: "own",
  });
  return { id: own.id };
}

export async function saveChild(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const k = await ownChild(parent.id, b.student_id, d);
  const child = cleanChild({ ...b, child_name: b.child_name ?? k.display_name });
  await d.repo.updateStudent(k.id, child);
  await d.parents.saveDetails(k.id, parent.id, cleanDetails(b));
  return { ok: true };
}

/** Starts a test the parent checks themselves: returns upload links for the paper, the key and the child's pages. */
export async function uploadNew(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const k = await checkable(parent.id, b.student_id, d);
  const { allowed, used, addon } = await testCount(parent.id, k, d);
  if (!allowed) {
    throw new AuthError(402, "Checking tests yourself is part of the plans. Choose a plan for your child first.");
  }
  if (used >= allowed) {
    throw new AuthError(
      402,
      `This month's ${allowed} tests are used. ${
        addon ? "" : `Add ${TESTS_ADDON.tests} more for ₹${TESTS_ADDON.paise / 100} a month, or wait: `
      }the count starts again on the 1st.`,
      { code: "tests_used" },
    );
  }
  // A practice paper (or another paper of the parent's with its marking scheme): only the answer pages are needed.
  const given = b.paper_id ? await d.repo.getPaper(String(b.paper_id)) : null;
  if (b.paper_id && (!given || given.parent_id !== parent.id || !given.scheme?.length)) {
    throw new AuthError(404, "No such paper.");
  }
  const q = given ? 0 : Math.round(Number(b.question_pages));
  const key = given ? 0 : Math.round(Number(b.key_pages) || 0);
  const pages = Math.round(Number(b.copy_pages));
  if (!given && !(q >= 1 && q <= MAX_PAGES)) {
    throw new AuthError(400, `Add 1 to ${MAX_PAGES} photos of the question paper.`);
  }
  if (!(key >= 0 && key <= MAX_PAGES)) throw new AuthError(400, `Up to ${MAX_PAGES} photos of the answer key.`);
  if (!(pages >= 1 && pages <= MAX_COPY_PAGES)) {
    throw new AuthError(400, `Add 1 to ${MAX_COPY_PAGES} photos of your child's answers.`);
  }
  const subject = given
    ? given.subject
    : SUBJECTS.includes(String(b.subject) as Subject)
    ? String(b.subject) as Subject
    : null;
  const subjectName = given ? given.subject_name ?? null : subject ? null : str(b.subject, 40);
  if (!subject && !subjectName) throw new AuthError(400, "Choose the subject.");
  const paper = given ?? await d.parents.createPaper(parent.id, {
    board: k.board,
    standard: k.standard,
    subject,
    subject_name: subjectName,
  });
  const base = `p/${parent.id}/${paper.id}`;
  const qPaths = Array.from({ length: q }, (_, i) => `${base}/q${i + 1}.jpg`);
  const kPaths = Array.from({ length: key }, (_, i) => `${base}/k${i + 1}.jpg`);
  const cPaths = Array.from({ length: pages }, (_, i) => `${base}/c${Date.now().toString(36)}-${i + 1}.jpg`);
  if (!given) await d.repo.updatePaper(paper.id, { question_image_paths: qPaths, key_image_paths: kPaths });
  const contact = await d.repo.getContact(contactId);
  const copy = await d.repo.createCopy({
    uploaded_by: contactId,
    source: "parent",
    paper_id: paper.id,
    student_id: k.id,
    page_paths: cPaths,
    subject,
    subject_name: subjectName,
  });
  await d.repo.updateCopy(copy.id, { status: "uploading" });
  void contact;
  const urls = await d.scans.uploadUrls([...qPaths, ...kPaths, ...cPaths]);
  return {
    copy_id: copy.id,
    paper_id: paper.id,
    question_urls: urls.slice(0, q),
    key_urls: urls.slice(q, q + key),
    copy_urls: urls.slice(q + key),
  };
}

/** All photos are uploaded: read the paper and check the copy, counting it in this month's tests. */
export async function uploadReady(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const copy = await d.repo.getCopy(String(b.copy_id ?? ""));
  const paper = copy?.paper_id ? await d.repo.getPaper(copy.paper_id) : null;
  if (!copy || !paper || paper.parent_id !== parent.id || copy.uploaded_by !== contactId) {
    throw new AuthError(404, "No such test.");
  }
  if (copy.status !== "uploading") return { ok: true };
  const scope = `parent:${parent.id}:${copy.student_id}`;
  const kid = await checkable(parent.id, copy.student_id, d);
  const { allowed, used } = await testCount(parent.id, kid, d);
  if (used >= allowed) {
    await d.repo.updateCopy(copy.id, { status: "cancelled" });
    throw new AuthError(402, "This month's tests are used.");
  }
  await d.repo.updateCopy(copy.id, { status: "queued", quota_scope: scope, priority: "instant" });
  if (paper.scheme?.length) {
    // A practice paper: the marking scheme is already there.
    await d.repo.enqueue("mark_copy", { copy_id: copy.id, instant: true });
  } else {
    await d.repo.enqueue("draft_scheme", { paper_id: paper.id });
    await d.repo.enqueue("mark_copy", { copy_id: copy.id, instant: true }, 20);
  }
  return { ok: true };
}

/** A practice paper for a child on a paid plan (checking it later counts in the month's tests). */
export async function practicePaper(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const kid = await checkable(parent.id, b.student_id, d);
  const c = await testCount(parent.id, kid, d);
  if (!c.plan) throw new AuthError(402, "Practice papers are part of the plans. Choose a plan first.");
  if (!d.bank) throw new AuthError(503, "Practice papers aren't available right now.");
  const own = (await d.parents.ownChildren(parent.id)).find((x) => x.id === kid.id);
  const out = await givePractice(
    {
      id: kid.id,
      board: kid.board,
      standard: kid.standard,
      medium: (own as { medium?: string | null } | undefined)?.medium ?? null,
    },
    parent.id,
    b,
    {
      bank: d.bank,
      make: d.makePractice,
      now: d.now,
      createPaper: (pid, f) => d.parents.createPaper(pid, f),
      updatePaper: (id, patch) => d.repo.updatePaper(id, patch as never),
    },
  );
  return { ...out, tests_left: Math.max(0, c.allowed - c.used) };
}

/** One checked copy of the parent's child (their own upload, or from the child's class when the plan covers it). */
export async function copyDetail(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const copy = await d.repo.getCopy(String(b.copy_id ?? ""));
  if (!copy?.student_id) throw new AuthError(404, "No such copy.");
  const links = await d.repo.getParentLinks(parent.id);
  if (!links.some((l) => l.student.id === copy.student_id)) throw new AuthError(404, "No such copy.");
  if (copy.report_hold) {
    throw new AuthError(409, "The teacher is still looking at this test. You'll get the marks when they send them.");
  }
  const paper = copy.paper_id ? await d.repo.getPaper(copy.paper_id) : null;
  const own = paper?.parent_id === parent.id;
  if (!own && !(await d.repo.hasActiveSubscription(parent.id, copy.student_id))) {
    throw new AuthError(402, "Question-by-question marks are part of the plans.");
  }
  const byQ = new Map((paper?.scheme ?? []).map((s) => [s.q, s]));
  // The photos with red-pen marks, while the photos are still here (a day after checking they become a PDF).
  const pens = pensFor(copy.reading_a, copy.result);
  const pages = pens.length && copy.page_paths.length ? await d.scans.viewUrls(copy.page_paths, 1800) : [];
  // The pen-checked copy (kept in Drive or storage) opens from its short link; older kept copies from Drive.
  const hasChecked = Boolean(copy.checked_at && (copy.drive_file_id || copy.checked_path));
  const download = hasChecked && d.copyLink
    ? await d.copyLink(copy.id)
    : !pages.length && copy.drive_file_id && d.fileLink
    ? await d.fileLink(copy.drive_file_id, copy.drive_name ?? "copy.pdf")
    : null;
  // The parent's own test: the question paper and answer key they sent, to look at beside the marks.
  const sent = own && paper ? [...paper.question_image_paths, ...paper.key_image_paths] : [];
  const sentUrls = sent.length ? await d.scans.viewUrls(sent, 1800) : [];
  const nq = own && paper ? paper.question_image_paths.length : 0;
  return {
    subject: copy.subject_name ?? copy.subject ?? paper?.subject_name ?? paper?.subject ?? null,
    paper_files: own && paper
      ? {
        question: filesWithLinks(paper.question_image_paths, sentUrls.slice(0, nq)),
        key: filesWithLinks(paper.key_image_paths, sentUrls.slice(nq)),
      }
      : null,
    status: copy.status,
    total: copy.total,
    max_total: copy.max_total,
    created_at: copy.created_at ?? null,
    weakest_topic: copy.result?.weakest_topic ?? null,
    practice: copy.result?.practice_questions ?? [],
    presentation_tip: copy.result?.presentation_tip ?? "",
    pages,
    pens: pages.length ? pens : [],
    download,
    checked: hasChecked,
    marks: (copy.result?.marks ?? []).filter((m) => m.counted !== false).map((m) => ({
      q: m.q,
      question: byQ.get(m.q)?.question ?? null,
      awarded: m.awarded,
      max: m.max,
      lost: m.lost,
      good: m.good,
      unsure: m.needs_teacher,
      steps: m.steps ?? null,
      kind: m.kind ?? null,
      // What a full-mark answer needed: shown for the parent's own papers (a class's key stays with the teacher).
      needed: own && m.awarded < m.max ? (byQ.get(m.q)?.points ?? []).slice(0, 6) : [],
    })),
  };
}

/** Asks Flairbary to link the parent's own child to a class or school division (checked before it is linked). */
export async function linkRequest(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const k = await ownChild(parent.id, b.student_id, d);
  const code = String(b.code ?? "").trim().toLowerCase().replace(/^join\s+/, "").replace(/[^a-z0-9]/g, "");
  if (code.length < 6) throw new AuthError(400, "Enter the class code from the class's Flairbary join link.");
  const roll = str(b.roll, 12);
  if (!roll) throw new AuthError(400, "Enter your child's roll number in that class.");
  const target = await d.parents.classByCode(code);
  if (!target) throw new AuthError(404, "No class has that code. Check it with the class.");
  const pending = (await d.parents.linkRequests(parent.id)).some((r) =>
    r.own_student_id === k.id && r.target_id === target.id && r.status === "pending"
  );
  if (pending) throw new AuthError(409, "You have already asked to link to this class. We'll confirm soon.");
  await d.parents.addLinkRequest({
    parent_id: parent.id,
    own_student_id: k.id,
    target_kind: target.kind,
    target_id: target.id,
    batch_id: target.batch_id ?? null,
    target_label: target.label,
    roll_no: roll,
  });
  return { label: target.label };
}

/** The parent asks for a plan; Flairbary sends the payment link (until payment links work on the website). */
export async function planRequest(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const k = await ownChild(parent.id, b.student_id, d);
  const code = String(b.plan ?? "");
  const plan = PLANS[code as keyof typeof PLANS];
  if (!plan || plan.track !== k.track) throw new AuthError(400, "Choose a plan.");
  await d.parents.addPlanRequest(parent.id, k.id, code);
  return { ok: true, label: plan.label, amount_paise: plan.amount_paise };
}

// ---------- admin: approving a link to a class ----------

export interface LinkApprovalDeps {
  repo: Repo;
  accounts: Accounts;
  now: Date;
}

/**
 * Links the parent to the class's record of their child. The class's record gets covered_by = the parent's own
 * record, so the plan on the own record covers the class's copies. The plan stays on the own record, so no
 * commission goes to the class for it.
 */
export async function approveLink(
  r: LinkRequest,
  own: { display_name: string | null; board: Board | null; standard: number | null; standard_label: string | null },
  d: LinkApprovalDeps,
  setCoveredBy: (parentId: string, studentId: string, coveredBy: string) => Promise<void>,
): Promise<{ student_id: string }> {
  const fields = {
    display_name: own.display_name,
    board: own.board,
    standard: own.standard,
    ...(own.standard_label ? { standard_label: own.standard_label, track: "degree" as const } : {}),
  };
  const student = r.target_kind === "teacher"
    ? (await d.repo.getStudent(r.target_id, r.roll_no, r.batch_id ?? null)) ??
      (await d.repo.upsertStudent(r.target_id, r.roll_no, r.batch_id ?? null, fields))
    : (await d.accounts.getDivisionStudent(r.target_id, r.roll_no)) ??
      (await d.accounts.upsertDivisionStudent(r.target_id, r.roll_no, fields));
  await d.repo.linkParentStudent(r.parent_id, student.id, {
    subjects: [],
    consent_at: d.now.toISOString(),
    consent_text_version: CONSENT_WEB,
    child_ref: r.own_student_id, // one card for the child on the parent's page
    joined_via: "request",
  });
  await setCoveredBy(r.parent_id, student.id, r.own_student_id);
  return { student_id: student.id };
}
