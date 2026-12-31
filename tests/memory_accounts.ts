// In-memory Accounts for tests, sharing state with MemoryRepo.

import {
  type Accounts,
  type BatchItem,
  type BatchItemInput,
  type CopyStat,
  type Division,
  hashToken,
  type Institution,
  newToken,
  type ResultSummary,
} from "../supabase/functions/_shared/accounts.ts";
import type { Credit } from "../supabase/functions/_shared/billing.ts";
import type { Student } from "../supabase/functions/_shared/types.ts";
import type { MemoryRepo } from "./memory_repo.ts";

let n = 0;

export class MemoryAccounts implements Accounts {
  institutions = new Map<string, Institution>();
  divisions = new Map<string, Division>();
  courses = new Map<string, string[]>(); // `${institutionId}:${standard}`
  creditRows: (Credit & { parent_id: string; reason: string })[] = [];
  usage = new Map<string, { text: number; voice: number }>();
  qualified = new Map<string, number>(); // referrer -> qualified referrals
  aiUsage: unknown[] = [];
  tokens = new Map<string, { kind: string; subject_id: string; contact_id: string; expires_at: string }>();
  emails = new Map<string, string>();
  batchItems: BatchItem[] = [];
  paperSuggestions = new Map<string, string>();
  analyses = new Map<string, string>();

  constructor(private repo: MemoryRepo) {}

  addInstitution(kind: Institution["kind"], name: string, adminContactId: string | null = null): Institution {
    const i: Institution = {
      id: `inst_${++n}`,
      kind,
      name,
      admin_contact_id: adminContactId,
      staff_code: `STAF${String(n).padStart(2, "0")}`,
      logo_path: null,
      year_end: null,
    };
    this.institutions.set(i.id, i);
    return i;
  }
  addDivision(institutionId: string, standard: string, name: string): Division {
    const d: Division = {
      id: `div_${++n}`,
      institution_id: institutionId,
      standard_label: standard,
      name: name.toUpperCase(),
      join_code: `dj${String(n).padStart(6, "0")}`,
    };
    this.divisions.set(d.id, d);
    return d;
  }

  async getInstitution(id: string) {
    return structuredClone(this.institutions.get(id) ?? null);
  }
  async getInstitutionByStaffCode(code: string) {
    return [...this.institutions.values()].find((i) => i.staff_code === code) ?? null;
  }
  async getInstitutionByAdmin(contactId: string) {
    return [...this.institutions.values()].find((i) => i.admin_contact_id === contactId) ?? null;
  }
  async updateInstitution(id: string, patch: Partial<Institution>) {
    Object.assign(this.institutions.get(id)!, patch);
  }
  async listDivisions(institutionId: string) {
    return [...this.divisions.values()].filter((d) => d.institution_id === institutionId);
  }
  async getDivision(id: string) {
    return structuredClone(this.divisions.get(id) ?? null);
  }
  async getDivisionByJoinCode(code: string) {
    return [...this.divisions.values()].find((d) => d.join_code === code) ?? null;
  }
  async courseSubjects(institutionId: string, standardLabel: string) {
    return [...(this.courses.get(`${institutionId}:${standardLabel}`) ?? [])];
  }
  async getDivisionStudent(divisionId: string, rollNo: string) {
    const s = [...this.repo.students.values()].find((x) => x.division_id === divisionId && x.roll_no === rollNo);
    return s ? structuredClone(s) : null;
  }
  async upsertDivisionStudent(divisionId: string, rollNo: string, f: Partial<Student> = {}) {
    const existing = await this.getDivisionStudent(divisionId, rollNo);
    if (existing) {
      const s = this.repo.students.get(existing.id)!;
      for (const [k, v] of Object.entries(f)) {
        if (v !== undefined && v !== null) (s as unknown as Record<string, unknown>)[k] = v;
      }
      return structuredClone(s);
    }
    return this.repo.newStudent({ ...f, division_id: divisionId, teacher_id: null, roll_no: rollNo });
  }

  async studentHasPlan(studentId: string) {
    return this.repo.links.some((l) =>
      l.student_id === studentId && this.repo.activeSubs.has(`${l.parent_id}:${studentId}`)
    );
  }
  async parentHasPlan(parentId: string) {
    return [...this.repo.activeSubs].some((k) => k.startsWith(`${parentId}:`));
  }
  async countQuotaCopies(scope: string, sinceIso: string) {
    return [...this.repo.copies.values()].filter((c) => c.quota_scope === scope && c.created_at >= sinceIso).length;
  }
  async divisionPaying(divisionId: string) {
    const students = [...this.repo.students.values()].filter((s) => s.division_id === divisionId);
    let paying = 0;
    for (const s of students) if (await this.studentHasPlan(s.id)) paying++;
    const linked = new Set(this.repo.links.filter((l) => l.joined_via !== "own").map((l) => l.student_id));
    return { paying, students: students.length, with_parent: students.filter((s) => linked.has(s.id)).length };
  }

  async getParentByReferralCode(code: string) {
    return [...this.repo.parents.values()].find((p) => p.referral_code === code) ?? null;
  }
  async credits(parentId: string) {
    return this.creditRows.filter((c) => c.parent_id === parentId && c.remaining_paise > 0).map((c) => ({ ...c }));
  }
  async useCredits(uses: { id: string; paise: number }[]) {
    for (const u of uses) {
      const c = this.creditRows.find((x) => x.id === u.id)!;
      c.remaining_paise = Math.max(0, c.remaining_paise - u.paise);
    }
  }
  async grantCredit(parentId: string, paise: number, expiresAt: string) {
    this.creditRows.push({
      id: `cr_${++n}`,
      parent_id: parentId,
      remaining_paise: paise,
      expires_at: expiresAt,
      reason: "referral_10",
    });
  }
  async countReferralBonuses(parentId: string) {
    return this.creditRows.filter((c) => c.parent_id === parentId && c.reason === "referral_10").length;
  }
  async countQualifiedReferrals(referrerParentId: string) {
    return this.qualified.get(referrerParentId) ?? 0;
  }

  async useAssistant(contactId: string, day: string, voice: boolean, limit: number) {
    const key = `${contactId}:${day}`;
    const u = this.usage.get(key) ?? { text: 0, voice: 0 };
    this.usage.set(key, u);
    if (voice) {
      if (u.voice >= limit) return -1;
      return ++u.voice;
    }
    if (u.text >= limit) return -1;
    return ++u.text;
  }
  async recentResults(studentId: string, limit: number, excludeCopyId?: string): Promise<ResultSummary[]> {
    return [...this.repo.copies.values()]
      .filter((c) => c.student_id === studentId && c.result && c.id !== excludeCopyId && !c.report_hold)
      .sort((a, b) => b.created - a.created)
      .slice(0, limit)
      .map((c) => ({
        copy_id: c.id,
        subject: c.subject_name ?? c.subject ??
          (c.paper_id
            ? (this.repo.papers.get(c.paper_id)?.subject_name ?? this.repo.papers.get(c.paper_id)?.subject)
            : null) ??
          null,
        total: c.total ?? 0,
        max_total: c.max_total ?? 0,
        weakest_topic: c.result!.weakest_topic,
        lost: c.result!.marks.filter((m) => m.lost).map((m) => `Q${m.q}: ${m.lost}`),
        kinds: c.result!.marks.filter((m) => m.kind && m.counted !== false && m.awarded < m.max)
          .map((m) => ({ kind: m.kind!, lost: m.max - m.awarded })),
        created_at: c.created_at,
        checked: Boolean(c.checked_at && (c.drive_file_id || c.checked_path)),
      }));
  }

  async heldTests(studentId: string) {
    return [...this.repo.copies.values()].filter((c) => c.student_id === studentId && c.report_hold === "teacher")
      .map((c) => ({ subject: c.subject_name ?? c.subject ?? null, created_at: c.created_at }));
  }

  async teacherPapers(teacherId: string, limit: number) {
    return [...this.repo.papers.values()].filter((p) => p.teacher_id === teacherId).reverse().slice(0, limit).map((
      p,
    ) => ({
      id: p.id,
      created_at: "2026-12-01T00:00:00Z",
      subject: p.subject_name ?? p.subject,
      standard: p.standard ? String(p.standard) : null,
      suggestions: this.paperSuggestions.get(p.id) ?? null,
    }));
  }
  async copyStats(
    f: { paperId?: string; institutionId?: string; teacherId?: string; sinceIso: string },
  ): Promise<CopyStat[]> {
    const out: CopyStat[] = [];
    for (const c of this.repo.copies.values()) {
      if (!c.result || c.total === null || c.created_at < f.sinceIso) continue;
      if (f.paperId && c.paper_id !== f.paperId) continue;
      const s = c.student_id ? this.repo.students.get(c.student_id) : undefined;
      if (!s) continue;
      const d = s.division_id ? this.divisions.get(s.division_id) : undefined;
      if (f.institutionId && d?.institution_id !== f.institutionId) continue;
      if (f.teacherId && (c.paper_id ? this.repo.papers.get(c.paper_id)?.teacher_id : null) !== f.teacherId) continue;
      const paper = c.paper_id ? this.repo.papers.get(c.paper_id) : undefined;
      out.push({
        division_id: s.division_id ?? null,
        standard_label: d?.standard_label ?? (s.standard ? String(s.standard) : null),
        division_name: d?.name ?? null,
        subject: paper?.subject_name ?? paper?.subject ?? c.subject_name ?? c.subject ?? null,
        roll_no: s.roll_no,
        total: c.total,
        max_total: c.max_total ?? 0,
        weakest_topic: c.result.weakest_topic,
        marks: c.result.marks.map((m) => ({ q: m.q, awarded: m.awarded, max: m.max })),
        created_at: c.created_at,
        paper_id: c.paper_id,
      });
    }
    return out;
  }
  async teacherMonth(teacherId: string, sinceIso: string, untilIso: string) {
    const t = this.repo.teachers.get(teacherId)!;
    const copies =
      [...this.repo.copies.values()].filter((c) =>
        c.uploaded_by === t.contact_id && c.result && c.created_at >= sinceIso && c.created_at < untilIso
      ).length;
    return { copies, commission_paise: 0 };
  }
  async listTeacherIds() {
    return [...this.repo.teachers.keys()];
  }
  async createDashboardToken(
    kind: "teacher" | "institution" | "parent" | "admin_login" | "admin",
    subjectId: string,
    contactId: string,
    expiresAt: string,
  ) {
    const token = newToken();
    this.tokens.set(await hashToken(token), {
      kind,
      subject_id: subjectId,
      contact_id: contactId,
      expires_at: expiresAt,
    });
    return token;
  }
  async setEmail(contactId: string, email: string | null) {
    if (email) this.emails.set(contactId, email);
    else this.emails.delete(contactId);
  }
  async addBatchItems(copyId: string, items: BatchItemInput[]) {
    for (const i of items) {
      this.batchItems.push({
        ...i,
        id: `bi_${++n}`,
        copy_id: copyId,
        status: "pending",
        batch_name: null,
        response: null,
        error: null,
      });
    }
  }
  async pendingBatchItems(limit: number) {
    return this.batchItems.filter((i) => i.status === "pending").slice(0, limit);
  }
  async markBatchSubmitted(ids: string[], name: string) {
    for (const i of this.batchItems) {
      if (ids.includes(i.id)) Object.assign(i, { status: "submitted", batch_name: name });
    }
  }
  async submittedBatchNames() {
    return [...new Set(this.batchItems.filter((i) => i.status === "submitted").map((i) => i.batch_name!))];
  }
  async saveBatchResult(id: string, r: { json?: unknown; error?: string }) {
    const i = this.batchItems.find((x) => x.id === id);
    if (i) Object.assign(i, r.error ? { status: "failed", error: r.error } : { status: "done", response: r.json });
  }
  async failBatch(name: string, error: string) {
    const out = new Set<string>();
    for (const i of this.batchItems) {
      if (i.batch_name === name && i.status === "submitted") {
        Object.assign(i, { status: "failed", error });
        out.add(i.copy_id);
      }
    }
    return [...out];
  }
  async batchItemsForCopy(copyId: string) {
    return this.batchItems.filter((i) => i.copy_id === copyId);
  }
  async copyIdsOfBatch(name: string) {
    return [...new Set(this.batchItems.filter((i) => i.batch_name === name).map((i) => i.copy_id))];
  }
  async emailRecipients() {
    const out = [];
    for (const [contact_id, email] of this.emails) {
      const t = [...this.repo.teachers.values()].find((x) => x.contact_id === contact_id);
      const inst = await this.getInstitutionByAdmin(contact_id);
      if (t || inst) out.push({ contact_id, email, teacher_id: t?.id ?? null, institution_id: inst?.id ?? null });
    }
    return out;
  }
  async saveInstitutionAnalysis(id: string, analysis: string) {
    this.analyses.set(id, analysis);
    Object.assign(this.institutions.get(id)!, { analysis });
  }
  async listInstitutionIds() {
    return [...this.institutions.keys()];
  }
  async savePaperSuggestions(paperId: string, text: string) {
    this.paperSuggestions.set(paperId, text);
  }
  async logAiUsage(u: unknown) {
    this.aiUsage.push(u);
  }
}
