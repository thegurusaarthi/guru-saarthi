// In-memory PracticeBank for tests and the local stand-in server.

import type { PracticeBank, PracticePaper } from "../supabase/functions/_shared/practice_papers.ts";
import type { Board } from "../supabase/functions/_shared/types.ts";

export class MemoryPracticeBank implements PracticeBank {
  papers: PracticePaper[] = [];
  given: { practice_paper_id: string; student_id: string; parent_id: string; paper_id: string; at: string }[] = [];
  constructor(private now: () => Date = () => new Date()) {}
  async findUnused(
    f: { board: Board | null; standard: number | null; subject: string; chapter: string | null },
    studentId: string,
  ) {
    const used = new Set(this.given.filter((g) => g.student_id === studentId).map((g) => g.practice_paper_id));
    return this.papers.find((p) =>
      p.subject === f.subject && p.board === f.board && p.standard === f.standard &&
      (p.chapter ?? "").toLowerCase() === (f.chapter ?? "").toLowerCase() && !used.has(p.id)
    ) ?? null;
  }
  async save(p: Omit<PracticePaper, "id">) {
    const saved = { ...structuredClone(p), id: `pp${this.papers.length + 1}` };
    this.papers.push(saved);
    return structuredClone(saved);
  }
  async give(practice_paper_id: string, student_id: string, parent_id: string, paper_id: string) {
    this.given.push({ practice_paper_id, student_id, parent_id, paper_id, at: this.now().toISOString() });
  }
  async givenSince(studentId: string, since: string) {
    return this.given.filter((g) => g.student_id === studentId && g.at >= since).length;
  }
}
