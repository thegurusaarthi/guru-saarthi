// Supabase implementation of the Paper Maker store.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { LessonOutline } from "./lessonplan.ts";
import type { Pattern } from "./papermaker.ts";
import type { Draft, PaperStore } from "./papermaker_api.ts";
import type { Board } from "./types.ts";

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** "2026-27" for dates from June 2026 to May 2027. */
export function academicYear(d: Date): string {
  const y = d.getUTCMonth() >= 5 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

export class SupabasePapers implements PaperStore {
  constructor(private db: SupabaseClient) {}

  async cachedTopics(board: Board | null, standard: string, subject: string) {
    if (!board) board = "STATE";
    const row = must(
      await this.db.from("syllabus_topics").select("topics").eq("board", board).eq("standard", standard)
        .eq("subject", subject).maybeSingle(),
    ) as { topics: string[] } | null;
    return row?.topics ?? null;
  }
  async saveTopics(board: Board | null, standard: string, subject: string, topics: string[]) {
    must(
      await this.db.from("syllabus_topics").upsert({ board: board ?? "STATE", standard, subject, topics }),
    );
  }
  async patterns(board: Board | null, standard: number | null, subject: string) {
    if (standard === null) return [];
    const rows = must(
      await this.db.rpc("paper_patterns", { p_board: board, p_standard: standard, p_subject: subject }),
    ) as Pattern[];
    return rows.map((r) => ({
      ...r,
      avg_marks: Number(r.avg_marks),
      score_pct: r.score_pct === null ? null : Number(r.score_pct),
    }));
  }
  async storedQuestions(standard: number | null, subject: string, limit: number) {
    if (standard === null) return [];
    const rows = must(
      await this.db.rpc("stored_questions", { p_standard: standard, p_subject: subject, p_limit: limit }),
    ) as { question: string }[];
    return rows.map((r) => r.question);
  }
  async figureUploadUrl(path: string) {
    const { data, error } = await this.db.storage.from("copies").createSignedUploadUrl(path, { upsert: true });
    if (error || !data) throw new Error(error?.message ?? "upload link");
    return data.signedUrl;
  }
  async figureViewUrls(paths: string[]) {
    const { data, error } = await this.db.storage.from("copies").createSignedUrls(paths, 7 * 86400);
    if (error) throw new Error(error.message);
    const out: Record<string, string> = {};
    for (const r of data ?? []) if (r.path && r.signedUrl) out[r.path] = r.signedUrl;
    return out;
  }
  async countTeacherDrafts(teacherId: string, sinceIso: string) {
    // The teacher's own papers and those of their class's staff (the class shares its monthly papers).
    const staff = await this.db.from("teachers").select("id").eq("class_owner_id", teacherId);
    if (staff.error) throw new Error(staff.error.message);
    const ids = [teacherId, ...(staff.data ?? []).map((r: { id: string }) => r.id)];
    const { count, error } = await this.db.from("paper_drafts").select("id", { count: "exact", head: true })
      .in("teacher_id", ids).gte("created_at", sinceIso);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }
  async countInstitutionDrafts(institutionId: string, standard: string, sinceIso: string) {
    const { count, error } = await this.db.from("paper_drafts").select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId).eq("standard", standard).gte("created_at", sinceIso);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }
  async enabledStandards(institutionId: string, feature: "paper_maker" | "lesson_planner" = "paper_maker") {
    // A school or college on a free trial has every feature for all its standards.
    const inst = must(await this.db.from("institutions").select("trial_until").eq("id", institutionId).maybeSingle()) as
      | { trial_until: string | null }
      | null;
    const trial = Boolean(inst?.trial_until && new Date(inst.trial_until) > new Date());
    let q = this.db.from("institution_standards").select("standard_label, board").eq("institution_id", institutionId)
      .eq("academic_year", academicYear(new Date()));
    if (!trial) q = q.eq(feature, true);
    const rows = must(await q) as { standard_label: string; board: Board | null }[];
    if (trial && !rows.length) {
      const divs = must(
        await this.db.from("divisions").select("standard_label").eq("institution_id", institutionId),
      ) as {
        standard_label: string;
      }[];
      return [...new Set(divs.map((x) => x.standard_label))].map((standard) => ({ standard, board: null }));
    }
    return rows.map((r) => ({ standard: r.standard_label, board: r.board }));
  }
  async cachedOutline(board: Board | null, standard: string, subject: string, chapter: string) {
    let q = this.db.from("lesson_outlines").select("outline").eq("standard", standard).ilike("subject", subject)
      .ilike("chapter", chapter.replace(/[%_\\]/g, (c) => `\\${c}`));
    q = board ? q.eq("board", board) : q.is("board", null);
    const row = must(await q.limit(1).maybeSingle()) as { outline: LessonOutline } | null;
    return row?.outline ?? null;
  }
  async saveOutline(board: Board | null, standard: string, subject: string, chapter: string, o: LessonOutline) {
    const { error } = await this.db.from("lesson_outlines").insert({ board, standard, subject, chapter, outline: o });
    if (error && error.code !== "23505") throw new Error(error.message);
  }
  async createDraft(d: Omit<Draft, "id" | "created_at" | "answer_key" | "regenerations" | "status" | "paper_id">) {
    return must(await this.db.from("paper_drafts").insert(d).select("*").single()) as Draft;
  }
  async getDraft(id: string) {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    return must(await this.db.from("paper_drafts").select("*").eq("id", id).maybeSingle()) as Draft | null;
  }
  async updateDraft(id: string, patch: Partial<Draft>) {
    must(await this.db.from("paper_drafts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id));
  }
  async recentDrafts(teacherId: string, limit: number) {
    return must(
      await this.db.from("paper_drafts").select("id, standard, subject, status, created_at, spec").eq(
        "teacher_id",
        teacherId,
      )
        .order("created_at", { ascending: false }).limit(limit),
    ) as Draft[];
  }
}
