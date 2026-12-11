// In-memory Accounts for tests, sharing state with MemoryRepo.

import type {
  Accounts,
  CopyStat,
  Division,
  Institution,
  ResultSummary,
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
      l.student_id === studentId && this.repo.activeSubs.has(`${l.parent_id}:${l.child_ref ?? studentId}`)
    );
  }
  async countQuotaCopies(scope: string, sinceIso: string) {
    return [...this.repo.copies.values()].filter((c) => c.quota_scope === scope && c.created_at >= sinceIso).length;
  }
  async divisionPaying(divisionId: string) {
    const students = [...this.repo.students.values()].filter((s) => s.division_id === divisionId);
    let paying = 0;
    for (const s of students) if (await this.studentHasPlan(s.id)) paying++;
    return { paying, students: students.length };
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
      .filter((c) => c.student_id === studentId && c.result && c.id !== excludeCopyId)
      .sort((a, b) => b.created - a.created)
      .slice(0, limit)
      .map((c) => ({
        subject: c.subject_name ?? c.subject,
        total: c.total ?? 0,
        max_total: c.max_total ?? 0,
        weakest_topic: c.result!.weakest_topic,
        lost: c.result!.marks.filter((m) => m.lost).map((m) => `Q${m.q}: ${m.lost}`),
        created_at: c.created_at,
      }));
  }

  async copyStats(f: { paperId?: string; institutionId?: string; sinceIso: string }): Promise<CopyStat[]> {
    const out: CopyStat[] = [];
    for (const c of this.repo.copies.values()) {
      if (!c.result || c.total === null || c.created_at < f.sinceIso) continue;
      if (f.paperId && c.paper_id !== f.paperId) continue;
      const s = c.student_id ? this.repo.students.get(c.student_id) : undefined;
      if (!s) continue;
      const d = s.division_id ? this.divisions.get(s.division_id) : undefined;
      if (f.institutionId && d?.institution_id !== f.institutionId) continue;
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
  async logAiUsage(u: unknown) {
    this.aiUsage.push(u);
  }
}
