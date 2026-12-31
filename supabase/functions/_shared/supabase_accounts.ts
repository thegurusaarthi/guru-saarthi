// Supabase implementation of Accounts (institutions, limits, referral credit, study helper, analysis).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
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
} from "./accounts.ts";
import type { Credit } from "./billing.ts";
import type { MarkingResult, Parent, Student } from "./types.ts";

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export class SupabaseAccounts implements Accounts {
  constructor(private db: SupabaseClient) {}

  async getInstitution(id: string) {
    return must(await this.db.from("institutions").select("*").eq("id", id).maybeSingle()) as Institution | null;
  }
  async getInstitutionByStaffCode(code: string) {
    return must(await this.db.from("institutions").select("*").eq("staff_code", code).maybeSingle()) as
      | Institution
      | null;
  }
  async getInstitutionByAdmin(contactId: string) {
    return must(
      await this.db.from("institutions").select("*").eq("admin_contact_id", contactId).limit(1).maybeSingle(),
    ) as Institution | null;
  }
  async updateInstitution(id: string, patch: Partial<Institution>) {
    must(await this.db.from("institutions").update(patch).eq("id", id));
  }
  async listDivisions(institutionId: string) {
    return must(
      await this.db.from("divisions").select("*").eq("institution_id", institutionId).order("standard_label").order(
        "name",
      ),
    ) as Division[];
  }
  async getDivision(id: string) {
    return must(await this.db.from("divisions").select("*").eq("id", id).maybeSingle()) as Division | null;
  }
  async getDivisionByJoinCode(code: string) {
    return must(await this.db.from("divisions").select("*").eq("join_code", code).maybeSingle()) as Division | null;
  }
  async courseSubjects(institutionId: string, standardLabel: string) {
    const row = must(
      await this.db.from("institution_standards").select("course_subjects").eq("institution_id", institutionId)
        .eq("standard_label", standardLabel).order("academic_year", { ascending: false }).limit(1).maybeSingle(),
    ) as { course_subjects: string[] } | null;
    return row?.course_subjects ?? [];
  }
  async getDivisionStudent(divisionId: string, rollNo: string) {
    return must(
      await this.db.from("students").select("*").eq("division_id", divisionId).eq("roll_no", rollNo).maybeSingle(),
    ) as Student | null;
  }
  async upsertDivisionStudent(divisionId: string, rollNo: string, f: Partial<Student> = {}) {
    const existing = await this.getDivisionStudent(divisionId, rollNo);
    const clean = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null));
    if (existing) {
      if (Object.keys(clean).length) must(await this.db.from("students").update(clean).eq("id", existing.id));
      return { ...existing, ...clean } as Student;
    }
    return must(
      await this.db.from("students").insert({ division_id: divisionId, roll_no: rollNo, ...clean }).select("*")
        .single(),
    ) as Student;
  }

  async parentHasPlan(parentId: string) {
    return Boolean(must(await this.db.rpc("parent_has_plan", { p_parent: parentId })));
  }
  async studentHasPlan(studentId: string) {
    return Boolean(must(await this.db.rpc("student_has_plan", { p_student: studentId })));
  }
  async countQuotaCopies(scope: string, sinceIso: string) {
    const { count, error } = await this.db.from("copies").select("id", { count: "exact", head: true })
      .eq("quota_scope", scope).gte("created_at", sinceIso);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }
  async divisionPaying(divisionId: string) {
    const rows = must(await this.db.rpc("division_paying", { p_division: divisionId })) as {
      paying: number;
      students: number;
      with_parent: number;
    }[];
    return rows[0] ?? { paying: 0, students: 0, with_parent: 0 };
  }

  async getParentByReferralCode(code: string) {
    return must(await this.db.from("parents").select("*").eq("referral_code", code).maybeSingle()) as Parent | null;
  }
  async credits(parentId: string) {
    return must(
      await this.db.from("referral_credits").select("id, remaining_paise, expires_at").eq("parent_id", parentId)
        .gt("remaining_paise", 0),
    ) as Credit[];
  }
  async useCredits(uses: { id: string; paise: number }[]) {
    for (const u of uses) {
      const row = must(
        await this.db.from("referral_credits").select("remaining_paise").eq("id", u.id).single(),
      ) as { remaining_paise: number };
      must(
        await this.db.from("referral_credits").update({ remaining_paise: Math.max(0, row.remaining_paise - u.paise) })
          .eq("id", u.id),
      );
    }
  }
  async grantCredit(parentId: string, paise: number, expiresAt: string) {
    must(
      await this.db.from("referral_credits").insert({
        parent_id: parentId,
        amount_paise: paise,
        remaining_paise: paise,
        expires_at: expiresAt,
      }),
    );
  }
  async countReferralBonuses(parentId: string) {
    const { count, error } = await this.db.from("referral_credits").select("id", { count: "exact", head: true })
      .eq("parent_id", parentId).eq("reason", "referral_10");
    if (error) throw new Error(error.message);
    return count ?? 0;
  }
  async countQualifiedReferrals(referrerParentId: string) {
    const { count, error } = await this.db.from("subscriptions").select("id", { count: "exact", head: true })
      .eq("referrer_parent_id", referrerParentId).not("referral_qualified_at", "is", null).is("refunded_at", null);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  async useAssistant(contactId: string, day: string, voice: boolean, limit: number) {
    return Number(
      must(await this.db.rpc("use_assistant", { p_contact: contactId, p_day: day, p_voice: voice, p_limit: limit })),
    );
  }
  async heldTests(studentId: string) {
    const rows = must(
      await this.db.from("copies").select("subject, subject_name, created_at, papers(subject, subject_name)")
        .eq("student_id", studentId).eq("report_hold", "teacher").order("created_at", { ascending: false }).limit(10),
    ) as unknown as {
      subject: string | null;
      subject_name: string | null;
      created_at: string;
      papers: { subject: string | null; subject_name: string | null } | null;
    }[];
    return rows.map((r) => ({
      subject: r.subject_name ?? r.subject ?? r.papers?.subject_name ?? r.papers?.subject ?? null,
      created_at: r.created_at,
    }));
  }
  async recentResults(studentId: string, limit: number, excludeCopyId?: string) {
    let q = this.db.from("copies").select(
      "id, subject, subject_name, total, max_total, result, created_at, drive_file_id, drive_name, checked_path, checked_at, papers(subject, subject_name)",
    )
      // Class tests the teacher hasn't sent yet stay out of reports and dashboards.
      .eq("student_id", studentId).not("result", "is", null).is("report_hold", null)
      .order("created_at", { ascending: false }).limit(
        limit + 1,
      );
    if (excludeCopyId) q = q.neq("id", excludeCopyId);
    const rows = must(await q) as unknown as {
      id: string;
      subject: string | null;
      subject_name: string | null;
      total: number;
      max_total: number;
      result: MarkingResult;
      created_at: string;
      drive_file_id: string | null;
      drive_name: string | null;
      checked_path: string | null;
      checked_at: string | null;
      papers: { subject: string | null; subject_name: string | null } | null;
    }[];
    return rows.slice(0, limit).map((r): ResultSummary => ({
      copy_id: r.id,
      checked: Boolean(r.checked_at && (r.drive_file_id || r.checked_path)),
      drive_file_id: r.drive_file_id,
      drive_name: r.drive_name,
      // Copies a teacher sends carry the subject on their question paper.
      subject: r.subject_name ?? r.subject ?? r.papers?.subject_name ?? r.papers?.subject ?? null,
      total: Number(r.total),
      max_total: Number(r.max_total),
      weakest_topic: r.result?.weakest_topic ?? null,
      lost: (r.result?.marks ?? []).filter((m) => m.lost).map((m) => `Q${m.q}: ${m.lost}`),
      kinds: (r.result?.marks ?? []).filter((m) => m.kind && m.counted !== false && m.awarded < m.max)
        .map((m) => ({ kind: m.kind!, lost: m.max - m.awarded })),
      created_at: r.created_at,
    }));
  }

  async teacherPapers(teacherId: string, limit: number) {
    const rows = must(
      await this.db.from("papers").select("id, created_at, subject, subject_name, standard, suggestions")
        .eq("teacher_id", teacherId).order("created_at", { ascending: false }).limit(limit),
    ) as {
      id: string;
      created_at: string;
      subject: string | null;
      subject_name: string | null;
      standard: number | null;
      suggestions: string | null;
    }[];
    return rows.map((r) => ({
      id: r.id,
      created_at: r.created_at,
      subject: r.subject_name ?? r.subject,
      standard: r.standard ? String(r.standard) : null,
      suggestions: r.suggestions,
    }));
  }
  async copyStats(f: { paperId?: string; institutionId?: string; teacherId?: string; sinceIso: string }) {
    const rows = must(
      await this.db.rpc("copy_stats", {
        p_paper: f.paperId ?? null,
        p_institution: f.institutionId ?? null,
        p_since: f.sinceIso,
        p_teacher: f.teacherId ?? null,
      }),
    ) as {
      division_id: string | null;
      standard_label: string | null;
      division_name: string | null;
      subject: string | null;
      roll_no: string;
      total: number;
      max_total: number;
      result: MarkingResult | null;
      created_at: string;
      paper_id: string | null;
    }[];
    return rows.map((r): CopyStat => ({
      created_at: r.created_at,
      paper_id: r.paper_id,
      division_id: r.division_id,
      standard_label: r.standard_label,
      division_name: r.division_name,
      subject: r.subject,
      roll_no: r.roll_no,
      total: Number(r.total),
      max_total: Number(r.max_total),
      weakest_topic: r.result?.weakest_topic ?? null,
      marks: (r.result?.marks ?? []).map((m) => ({ q: m.q, awarded: m.awarded, max: m.max })),
    }));
  }
  async teacherMonth(teacherId: string, sinceIso: string, untilIso: string) {
    const teacher = must(await this.db.from("teachers").select("contact_id").eq("id", teacherId).single()) as {
      contact_id: string;
    };
    const { count, error } = await this.db.from("copies").select("id", { count: "exact", head: true })
      .eq("uploaded_by", teacher.contact_id).not("result", "is", null).gte("created_at", sinceIso).lt(
        "created_at",
        untilIso,
      );
    if (error) throw new Error(error.message);
    const comm = must(
      await this.db.from("commissions").select("amount_paise").eq("teacher_id", teacherId).eq(
        "month",
        new Date(Date.parse(sinceIso) + 5.5 * 3600e3).toISOString().slice(0, 7) + "-01", // month in India time
      ),
    ) as { amount_paise: number }[];
    return { copies: count ?? 0, commission_paise: comm.reduce((a, c) => a + c.amount_paise, 0) };
  }
  async listTeacherIds() {
    return (must(await this.db.from("teachers").select("id")) as { id: string }[]).map((r) => r.id);
  }

  async createDashboardToken(
    kind: "teacher" | "institution" | "parent" | "admin_login" | "admin",
    subjectId: string,
    contactId: string,
    expiresAt: string,
  ) {
    const token = newToken();
    must(
      await this.db.from("dashboard_tokens").insert({
        token_hash: await hashToken(token),
        kind,
        subject_id: subjectId,
        contact_id: contactId,
        expires_at: expiresAt,
      }),
    );
    return token;
  }
  async setEmail(contactId: string, email: string | null) {
    must(await this.db.from("contacts").update({ email }).eq("id", contactId));
  }

  async addBatchItems(copyId: string, items: BatchItemInput[]) {
    must(await this.db.from("ai_batch_items").insert(items.map((i) => ({ ...i, copy_id: copyId }))));
  }
  async pendingBatchItems(limit: number) {
    return must(
      await this.db.from("ai_batch_items").select("*").eq("status", "pending").order("created_at").limit(limit),
    ) as BatchItem[];
  }
  async markBatchSubmitted(ids: string[], batchName: string) {
    must(
      await this.db.from("ai_batch_items").update({
        status: "submitted",
        batch_name: batchName,
        submitted_at: new Date().toISOString(),
      }).in("id", ids),
    );
  }
  async submittedBatchNames() {
    const rows = must(
      await this.db.from("ai_batch_items").select("batch_name").eq("status", "submitted").not("batch_name", "is", null)
        .limit(1000),
    ) as { batch_name: string }[];
    return [...new Set(rows.map((r) => r.batch_name))];
  }
  async saveBatchResult(id: string, r: { json?: unknown; error?: string }) {
    must(
      await this.db.from("ai_batch_items").update(
        r.error ? { status: "failed", error: r.error } : { status: "done", response: r.json },
      ).eq("id", id),
    );
  }
  async failBatch(batchName: string, error: string) {
    const rows = must(
      await this.db.from("ai_batch_items").update({ status: "failed", error }).eq("batch_name", batchName)
        .eq("status", "submitted").select("copy_id"),
    ) as { copy_id: string }[];
    return [...new Set(rows.map((r) => r.copy_id))];
  }
  async batchItemsForCopy(copyId: string) {
    return must(
      await this.db.from("ai_batch_items").select("*").eq("copy_id", copyId).order("created_at", { ascending: false }),
    ) as BatchItem[];
  }
  async copyIdsOfBatch(batchName: string) {
    const rows = must(
      await this.db.from("ai_batch_items").select("copy_id").eq("batch_name", batchName),
    ) as { copy_id: string }[];
    return [...new Set(rows.map((r) => r.copy_id))];
  }

  async emailRecipients() {
    const contacts = must(
      await this.db.from("contacts").select("id, email").not("email", "is", null),
    ) as { id: string; email: string }[];
    const out = [];
    for (const c of contacts) {
      const inst = await this.getInstitutionByAdmin(c.id);
      const t = must(
        await this.db.from("teachers").select("id").eq("contact_id", c.id).maybeSingle(),
      ) as { id: string } | null;
      if (inst || t) {
        out.push({ contact_id: c.id, email: c.email, teacher_id: t?.id ?? null, institution_id: inst?.id ?? null });
      }
    }
    return out;
  }
  async saveInstitutionAnalysis(id: string, analysis: string, at: string) {
    must(await this.db.from("institutions").update({ analysis, analysis_at: at }).eq("id", id));
  }
  async listInstitutionIds() {
    return (must(await this.db.from("institutions").select("id")) as { id: string }[]).map((r) => r.id);
  }
  async savePaperSuggestions(paperId: string, text: string) {
    must(await this.db.from("papers").update({ suggestions: text }).eq("id", paperId));
  }

  async logAiUsage(
    u: {
      role: string;
      model: string;
      input_tokens: number;
      output_tokens: number;
      cached_tokens?: number;
      purpose?: string;
    },
  ) {
    must(await this.db.from("ai_usage").insert(u));
  }
}
