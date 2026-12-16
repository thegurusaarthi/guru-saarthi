// Parents on the website: signing up, their own child (with school and tuition details), checking a test
// themselves, asking for a plan, and asking to link their child to a class or school that joined Flairbary.
//
// A parent who signs up gets a website-only record ("web:<number>") and a child record of their own. That record is
// never one a teacher or school made, so signing up shows no other child's marks. Joining a class happens only
// through the class's join link, or through a link request that Flairbary approves after checking with the class.

import type { Accounts } from "./accounts.ts";
import { monthStartIST, PARENT_UPLOADS, parentUploads, PLANS } from "./billing.ts";
import { hashPassword } from "./passwords.ts";
import type { Repo } from "./repo.ts";
import type { ScanStore } from "./scan_api.ts";
import { type Board, BOARDS, type Subject, SUBJECTS } from "./types.ts";
import { AuthError, cleanEmail, cleanUserPhone, userPasswordProblem, type UserStore } from "./user_auth.ts";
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
  /** A class or school division by the code on its join link. */
  classByCode(code: string): Promise<{ kind: "teacher" | "division"; id: string; label: string } | null>;
  addLinkRequest(r: Omit<LinkRequest, "id" | "status" | "note" | "created_at">): Promise<{ id: string }>;
  linkRequests(parentId: string): Promise<LinkRequest[]>;
  addPlanRequest(parentId: string, studentId: string, plan: string): Promise<void>;
}

export interface ParentDeps {
  repo: Repo;
  accounts: Accounts;
  users: UserStore;
  parents: ParentStore;
  scans: ScanStore;
  now: Date;
  ip: string;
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
  if (await users.loginByEmail(email)) {
    throw new AuthError(409, "This email already has a Flairbary account. Sign in instead.");
  }
  if ((await users.loginByPhone(phone)) || (await users.contactByWaIds([phone, `web:${phone}`]))) {
    throw new AuthError(
      409,
      "This mobile number is already on Flairbary. Send “login” to Flairbary on WhatsApp, or ask us for a sign-in link (help@flairbary.in).",
    );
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
  });
  await users.saveLogin({ contact_id: contact.id, email, phone, password_hash: await hashPassword(password) });
  await users.updateLogin(contact.id, { last_login_at: now.toISOString() });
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

/** Everything the parent's own side needs: their children, plans, uploads this month, and link requests. */
export async function ownSide(contactId: string, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const kids = await d.parents.ownChildren(parent.id);
  const since = monthStartIST(d.now);
  const uploads = await d.parents.uploads(parent.id, new Date(d.now.getTime() - 60 * 864e5).toISOString());
  const requests = await d.parents.linkRequests(parent.id);
  const children = await Promise.all(kids.map(async (k) => {
    const plan = await d.parents.planOf(parent.id, k.id);
    const used = await d.accounts.countQuotaCopies(`parent:${parent.id}:${k.id}`, since);
    return {
      ...k,
      plan,
      plan_label: plan && plan in PLANS ? PLANS[plan as keyof typeof PLANS].label : null,
      uploads_allowed: parentUploads(plan),
      uploads_used: used,
      uploads: uploads.filter((u) => u.student_id === k.id),
      link_requests: requests.filter((r) => r.own_student_id === k.id),
    };
  }));
  return { own_children: children, limits: PARENT_UPLOADS };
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
  const k = await ownChild(parent.id, b.student_id, d);
  const plan = await d.parents.planOf(parent.id, k.id);
  const allowed = parentUploads(plan);
  if (!allowed) {
    throw new AuthError(402, "Checking tests yourself is part of the plans. Choose a plan for your child first.");
  }
  const used = await d.accounts.countQuotaCopies(`parent:${parent.id}:${k.id}`, monthStartIST(d.now));
  if (used >= allowed) {
    throw new AuthError(
      402,
      `This month's ${allowed} tests are used. ${
        allowed < 25 ? "Complete gives 25 a month; " : ""
      }the count starts again on the 1st.`,
    );
  }
  const q = Math.round(Number(b.question_pages));
  const key = Math.round(Number(b.key_pages) || 0);
  const pages = Math.round(Number(b.copy_pages));
  if (!(q >= 1 && q <= MAX_PAGES)) throw new AuthError(400, `Add 1 to ${MAX_PAGES} photos of the question paper.`);
  if (!(key >= 0 && key <= MAX_PAGES)) throw new AuthError(400, `Up to ${MAX_PAGES} photos of the answer key.`);
  if (!(pages >= 1 && pages <= MAX_COPY_PAGES)) {
    throw new AuthError(400, `Add 1 to ${MAX_COPY_PAGES} photos of your child's answers.`);
  }
  const subject = SUBJECTS.includes(String(b.subject) as Subject) ? String(b.subject) as Subject : null;
  const subjectName = subject ? null : str(b.subject, 40);
  if (!subject && !subjectName) throw new AuthError(400, "Choose the subject.");
  const paper = await d.parents.createPaper(parent.id, {
    board: k.board,
    standard: k.standard,
    subject,
    subject_name: subjectName,
  });
  const base = `p/${parent.id}/${paper.id}`;
  const qPaths = Array.from({ length: q }, (_, i) => `${base}/q${i + 1}.jpg`);
  const kPaths = Array.from({ length: key }, (_, i) => `${base}/k${i + 1}.jpg`);
  const cPaths = Array.from({ length: pages }, (_, i) => `${base}/c${i + 1}.jpg`);
  await d.repo.updatePaper(paper.id, { question_image_paths: qPaths, key_image_paths: kPaths });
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
  const plan = await d.parents.planOf(parent.id, copy.student_id ?? "");
  if ((await d.accounts.countQuotaCopies(scope, monthStartIST(d.now))) >= parentUploads(plan)) {
    await d.repo.updateCopy(copy.id, { status: "cancelled" });
    throw new AuthError(402, "This month's tests are used.");
  }
  await d.repo.updateCopy(copy.id, { status: "queued", quota_scope: scope, priority: "instant" });
  await d.repo.enqueue("draft_scheme", { paper_id: paper.id });
  await d.repo.enqueue("mark_copy", { copy_id: copy.id, instant: true }, 20);
  return { ok: true };
}

/** One checked copy of the parent's child (their own upload, or from the child's class when the plan covers it). */
export async function copyDetail(contactId: string, b: Record<string, unknown>, d: ParentDeps) {
  const parent = await parentOf(contactId, d);
  const copy = await d.repo.getCopy(String(b.copy_id ?? ""));
  if (!copy?.student_id) throw new AuthError(404, "No such copy.");
  const links = await d.repo.getParentLinks(parent.id);
  if (!links.some((l) => l.student.id === copy.student_id)) throw new AuthError(404, "No such copy.");
  const paper = copy.paper_id ? await d.repo.getPaper(copy.paper_id) : null;
  const own = paper?.parent_id === parent.id;
  if (!own && !(await d.repo.hasActiveSubscription(parent.id, copy.student_id))) {
    throw new AuthError(402, "Question-by-question marks are part of the plans.");
  }
  const byQ = new Map((paper?.scheme ?? []).map((s) => [s.q, s]));
  return {
    subject: copy.subject_name ?? copy.subject ?? paper?.subject_name ?? paper?.subject ?? null,
    status: copy.status,
    total: copy.total,
    max_total: copy.max_total,
    created_at: copy.created_at ?? null,
    weakest_topic: copy.result?.weakest_topic ?? null,
    practice: copy.result?.practice_questions ?? [],
    marks: (copy.result?.marks ?? []).filter((m) => m.counted !== false).map((m) => ({
      q: m.q,
      question: byQ.get(m.q)?.question ?? null,
      awarded: m.awarded,
      max: m.max,
      lost: m.lost,
      good: m.good,
      unsure: m.needs_teacher,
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
    ? (await d.repo.getStudent(r.target_id, r.roll_no)) ?? (await d.repo.upsertStudent(r.target_id, r.roll_no, fields))
    : (await d.accounts.getDivisionStudent(r.target_id, r.roll_no)) ??
      (await d.accounts.upsertDivisionStudent(r.target_id, r.roll_no, fields));
  await d.repo.linkParentStudent(r.parent_id, student.id, {
    subjects: [],
    consent_at: d.now.toISOString(),
    consent_text_version: CONSENT_WEB,
    child_ref: r.own_student_id, // one card for the child on the parent's page
  });
  await setCoveredBy(r.parent_id, student.id, r.own_student_id);
  return { student_id: student.id };
}
