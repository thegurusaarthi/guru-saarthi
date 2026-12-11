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
}

export interface Division {
  id: string;
  institution_id: string;
  standard_label: string;
  name: string;
  join_code: string;
}

export interface ResultSummary {
  subject: string | null;
  total: number;
  max_total: number;
  weakest_topic: string | null;
  lost: string[];
  created_at: string;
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
  /** Any parent has a paid plan covering this student record. */
  studentHasPlan(studentId: string): Promise<boolean>;
  countQuotaCopies(scope: string, sinceIso: string): Promise<number>;
  divisionPaying(divisionId: string): Promise<{ paying: number; students: number }>;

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

  // reports for teachers, Principals and Heads of Department
  copyStats(filter: { paperId?: string; institutionId?: string; sinceIso: string }): Promise<CopyStat[]>;
  teacherMonth(
    teacherId: string,
    sinceIso: string,
    untilIso: string,
  ): Promise<{ copies: number; commission_paise: number }>;
  listTeacherIds(): Promise<string[]>;

  // measured AI cost
  logAiUsage(
    u: { role: string; model: string; input_tokens: number; output_tokens: number; purpose?: string },
  ): Promise<void>;
}
