// PracticeBank on Supabase: practice_papers (shared, approved by an admin), practice_given (who got which) and
// practice_requests (families waiting for a paper to be approved).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type {
  PracticeBank,
  PracticeFilter,
  PracticePaper,
  PracticeRequest,
  PracticeStatus,
} from "./practice_papers.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export class SupabasePracticeBank implements PracticeBank {
  constructor(private db: SupabaseClient) {}

  private matching(f: PracticeFilter, status: PracticeStatus) {
    let q = this.db.from("practice_papers").select("*").eq("subject", f.subject).eq("status", status);
    q = f.board ? q.eq("board", f.board) : q.is("board", null);
    q = f.standard ? q.eq("standard", f.standard) : q.is("standard", null);
    return f.chapter ? q.ilike("chapter", f.chapter) : q.is("chapter", null);
  }

  async findUnused(f: PracticeFilter, studentId: string) {
    const rows = must(
      await this.matching(f, "approved").order("created_at", { ascending: true }).limit(50),
    ) as PracticePaper[];
    if (!rows.length) return null;
    const had = must(
      await this.db.from("practice_given").select("practice_paper_id").eq("student_id", studentId).in(
        "practice_paper_id",
        rows.map((r) => r.id),
      ),
    ) as { practice_paper_id: string }[];
    const used = new Set(had.map((h) => h.practice_paper_id));
    return rows.find((r) => !used.has(r.id)) ?? null;
  }

  async findWaiting(f: PracticeFilter) {
    const rows = must(
      await this.matching(f, "waiting").order("created_at", { ascending: true }).limit(1),
    ) as PracticePaper[];
    return rows[0] ?? null;
  }

  async save(p: Omit<PracticePaper, "id">) {
    return must(
      await this.db.from("practice_papers").insert({ ...p, status: p.status ?? "waiting" }).select("*").single(),
    ) as PracticePaper;
  }

  async get(id: string) {
    return must(await this.db.from("practice_papers").select("*").eq("id", id).maybeSingle()) as PracticePaper | null;
  }

  async give(practiceId: string, studentId: string, parentId: string, paperId: string) {
    must(
      await this.db.from("practice_given").upsert({
        practice_paper_id: practiceId,
        student_id: studentId,
        parent_id: parentId,
        paper_id: paperId,
      }, { onConflict: "practice_paper_id,student_id" }),
    );
  }

  async addRequest(r: Omit<PracticeRequest, "id" | "created_at">) {
    return must(await this.db.from("practice_requests").insert(r).select("*").single()) as PracticeRequest;
  }

  async requestsSince(studentId: string, since: string) {
    return must(
      await this.db.from("practice_requests").select("*").eq("student_id", studentId).gte("created_at", since)
        .order("created_at", { ascending: false }).limit(50),
    ) as PracticeRequest[];
  }

  async openRequestsFor(practiceId: string) {
    return must(
      await this.db.from("practice_requests").select("*").eq("practice_paper_id", practiceId).is("done_at", null)
        .is("failed_at", null).order("created_at", { ascending: true }).limit(500),
    ) as PracticeRequest[];
  }

  async closeRequest(id: string, patch: { done_at?: string; failed_at?: string; paper_id?: string }) {
    must(await this.db.from("practice_requests").update(patch).eq("id", id));
  }

  async givenTo(studentId: string, since: string) {
    const rows = must(
      await this.db.from("practice_given").select("paper_id, given_at, practice_papers(*)").eq("student_id", studentId)
        .gte("given_at", since).not("paper_id", "is", null).order("given_at", { ascending: false }).limit(20),
    ) as unknown as { paper_id: string; given_at: string; practice_papers: PracticePaper }[];
    return rows.map((r) => ({ paper_id: r.paper_id, given_at: r.given_at, paper: r.practice_papers }));
  }

  async forReview(limit: number) {
    const waiting = must(
      await this.db.from("practice_papers").select("*").eq("status", "waiting").order("created_at", { ascending: true })
        .limit(limit),
    ) as PracticePaper[];
    const decided = must(
      await this.db.from("practice_papers").select("*").neq("status", "waiting").order("reviewed_at", {
        ascending: false,
      }).limit(20),
    ) as PracticePaper[];
    const ids = waiting.map((p) => p.id);
    const asks = ids.length
      ? must(
        await this.db.from("practice_requests").select("practice_paper_id").in("practice_paper_id", ids).is(
          "done_at",
          null,
        ).is("failed_at", null),
      ) as { practice_paper_id: string }[]
      : [];
    return [...waiting, ...decided].map((p) => ({
      ...p,
      asking: asks.filter((a) => a.practice_paper_id === p.id).length,
    }));
  }

  async review(
    id: string,
    patch: Partial<Pick<PracticePaper, "questions" | "scheme" | "total" | "title">> & { status: PracticeStatus },
    adminId: string,
  ) {
    must(
      await this.db.from("practice_papers").update({
        ...patch,
        reviewed_by: adminId,
        reviewed_at: new Date().toISOString(),
      }).eq("id", id),
    );
  }
}
