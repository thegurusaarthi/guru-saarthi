// PracticeBank on Supabase: practice_papers (shared) and practice_given (who got which).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { PracticeBank, PracticePaper } from "./practice_papers.ts";
import type { Board } from "./types.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export class SupabasePracticeBank implements PracticeBank {
  constructor(private db: SupabaseClient) {}

  async findUnused(
    f: { board: Board | null; standard: number | null; subject: string; chapter: string | null },
    studentId: string,
  ) {
    let q = this.db.from("practice_papers").select("*").eq("subject", f.subject);
    q = f.board ? q.eq("board", f.board) : q.is("board", null);
    q = f.standard ? q.eq("standard", f.standard) : q.is("standard", null);
    q = f.chapter ? q.ilike("chapter", f.chapter) : q.is("chapter", null);
    const rows = must(await q.order("created_at", { ascending: true }).limit(50)) as PracticePaper[];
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

  async save(p: Omit<PracticePaper, "id">) {
    return must(await this.db.from("practice_papers").insert(p).select("*").single()) as PracticePaper;
  }

  async give(practiceId: string, studentId: string, parentId: string, paperId: string) {
    must(
      await this.db.from("practice_given").insert({
        practice_paper_id: practiceId,
        student_id: studentId,
        parent_id: parentId,
        paper_id: paperId,
      }),
    );
  }

  async givenSince(studentId: string, since: string) {
    const r = await this.db.from("practice_given").select("practice_paper_id", { count: "exact", head: true })
      .eq("student_id", studentId).gte("given_at", since);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }
}
