// Data access for institutions, copy limits, referral credit, the study helper and usage.
// Kept apart from Repo so the original marking flow stays small; tests use tests/memory_accounts.ts.

import type { Credit, InstitutionKind } from "./billing.ts";
import type { Parent, Student } from "./types.ts";

export interface Institution {
  id: string;
  kind: InstitutionKind;
  name: string;
  admin_contact_id: string | null;
  staff_code: string;
  logo_path: string | null;
  year_end: string | null;
  /** Free trial (given by an admin): every feature for all standards, copies checked straight away. */
  trial_until?: string | null;
}

export interface Division {
  id: string;
  institution_id: string;
  standard_label: string;
  name: string;
  join_code: string;
}

export interface ResultSummary {
  copy_id?: string;
  subject: string | null;
  total: number;
  max_total: number;
  weakest_topic: string | null;
  lost: string[];
  /** Marks lost, by kind of mistake (families on a plan). */
  kinds?: { kind: string; lost: number }[];
  created_at: string;
  /** Set when the copy is kept in Google Drive (parent chose to keep copies). */
  drive_file_id?: string | null;
  drive_name?: string | null;
  /** A pen-checked copy is kept (Drive or Supabase storage): it opens from a short link. */
  checked?: boolean;
}

export interface CopyStat {
  division_id: string | null;
  standard_label: string | null;
  division_name?: string | null;
  subject: string | null;
  roll_no: string;
  total: number;
  max_total: number;
  weakest_topic: string | null;
  marks?: { q: string; awarded: number; max: number }[];
  created_at?: string;
  paper_id?: string | null;
}

export interface BatchItemInput {
  variant: string;
  model: string;
  body: Record<string, unknown>;
}

export interface BatchItem extends BatchItemInput {
  id: string;
  copy_id: string;
  status: "pending" | "submitted" | "done" | "failed";
  batch_name: string | null;
  response: unknown;
  error: string | null;
}

export interface Accounts {
  // institutions and divisions
  getInstitution(id: string): Promise<Institution | null>;
  getInstitutionByStaffCode(code: string): Promise<Institution | null>;
  getInstitutionByAdmin(contactId: string): Promise<Institution | null>;
  updateInstitution(id: string, patch: Partial<Institution>): Promise<void>;
  listDivisions(institutionId: string): Promise<Division[]>;
  getDivision(id: string): Promise<Division | null>;
  getDivisionByJoinCode(code: string): Promise<Division | null>;
  courseSubjects(institutionId: string, standardLabel: string): Promise<string[]>;
  upsertDivisionStudent(divisionId: string, rollNo: string, fields?: Partial<Student>): Promise<Student>;
  getDivisionStudent(divisionId: string, rollNo: string): Promise<Student | null>;

  // plans and limits
  /** The parent has any active plan (study helper, voice notes, referrals, storage). */
  parentHasPlan(parentId: string): Promise<boolean>;
  /** Any parent has a paid plan covering this student record. */
  studentHasPlan(studentId: string): Promise<boolean>;
  countQuotaCopies(scope: string, sinceIso: string): Promise<number>;
  divisionPaying(divisionId: string): Promise<{ paying: number; students: number; with_parent?: number }>;

  // referral credit
  getParentByReferralCode(code: string): Promise<Parent | null>;
  credits(parentId: string): Promise<Credit[]>;
  useCredits(uses: { id: string; paise: number }[]): Promise<void>;
  grantCredit(parentId: string, paise: number, expiresAt: string): Promise<void>;
  countReferralBonuses(parentId: string): Promise<number>;
  countQualifiedReferrals(referrerParentId: string): Promise<number>;

  // study helper, progress and storage
  /** Counts one reply; returns the new count for today, or -1 when the limit was already reached. */
  useAssistant(contactId: string, day: string, voice: boolean, limit: number): Promise<number>;
  /** Checked tests of a student, newest first, optionally leaving out one copy (the one being reported). */
  recentResults(studentId: string, limit: number, excludeCopyId?: string): Promise<ResultSummary[]>;
  /** Class tests of this student whose reports wait for the teacher's "Send to parents". */
  heldTests(studentId: string): Promise<{ subject: string | null; created_at: string }[]>;

  // reports for teachers, Principals and Heads of Department
  copyStats(
    filter: { paperId?: string; institutionId?: string; teacherId?: string; sinceIso: string },
  ): Promise<CopyStat[]>;
  /** Recent papers of a teacher, newest first, with saved suggestions. */
  teacherPapers(teacherId: string, limit: number): Promise<
    { id: string; created_at: string; subject: string | null; standard: string | null; suggestions: string | null }[]
  >;
  teacherMonth(
    teacherId: string,
    sinceIso: string,
    untilIso: string,
  ): Promise<{ copies: number; commission_paise: number }>;
  listTeacherIds(): Promise<string[]>;

  // dashboards and email
  /** Stores only a hash; returns the token for the link. */
  createDashboardToken(
    kind: "teacher" | "institution" | "parent" | "admin_login" | "admin",
    subjectId: string,
    contactId: string,
    expiresAt: string,
  ): Promise<string>;
  setEmail(contactId: string, email: string | null): Promise<void>;

  // batch checking (students without a plan)
  addBatchItems(copyId: string, items: BatchItemInput[]): Promise<void>;
  pendingBatchItems(limit: number): Promise<BatchItem[]>;
  markBatchSubmitted(ids: string[], batchName: string): Promise<void>;
  submittedBatchNames(): Promise<string[]>;
  saveBatchResult(id: string, r: { json?: unknown; error?: string }): Promise<void>;
  failBatch(batchName: string, error: string): Promise<string[]>; // returns copy ids
  batchItemsForCopy(copyId: string): Promise<BatchItem[]>;
  copyIdsOfBatch(batchName: string): Promise<string[]>;

  // weekly digest
  /** Teachers and Principals / HoDs who gave an email address. */
  emailRecipients(): Promise<
    { contact_id: string; email: string; teacher_id: string | null; institution_id: string | null }[]
  >;
  saveInstitutionAnalysis(id: string, analysis: string, at: string): Promise<void>;
  listInstitutionIds(): Promise<string[]>;
  savePaperSuggestions(paperId: string, text: string): Promise<void>;

  // measured AI cost
  logAiUsage(
    u: {
      role: string;
      model: string;
      input_tokens: number;
      output_tokens: number;
      cached_tokens?: number;
      purpose?: string;
    },
  ): Promise<void>;
}

/** Random token for a dashboard link (48 hex characters). */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function hashToken(token: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
