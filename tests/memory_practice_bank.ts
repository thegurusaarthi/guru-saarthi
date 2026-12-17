// In-memory PracticeBank for tests and the local stand-in server.

import type {
  PracticeBank,
  PracticeFilter,
  PracticePaper,
  PracticeRequest,
  PracticeStatus,
} from "../supabase/functions/_shared/practice_papers.ts";

export class MemoryPracticeBank implements PracticeBank {
  papers: PracticePaper[] = [];
  given: { practice_paper_id: string; student_id: string; parent_id: string; paper_id: string; at: string }[] = [];
  requests: PracticeRequest[] = [];
  constructor(private now: () => Date = () => new Date()) {}
  private match(p: PracticePaper, f: PracticeFilter) {
    return p.subject === f.subject && p.board === f.board && p.standard === f.standard &&
      (p.chapter ?? "").toLowerCase() === (f.chapter ?? "").toLowerCase();
  }
  async findUnused(f: PracticeFilter, studentId: string) {
    const used = new Set(this.given.filter((g) => g.student_id === studentId).map((g) => g.practice_paper_id));
    const p = this.papers.find((p) => this.match(p, f) && p.status === "approved" && !used.has(p.id));
    return p ? structuredClone(p) : null;
  }
  async findWaiting(f: PracticeFilter) {
    const p = this.papers.find((p) => this.match(p, f) && p.status === "waiting");
    return p ? structuredClone(p) : null;
  }
  async save(p: Omit<PracticePaper, "id">) {
    const saved = {
      ...structuredClone(p),
      status: p.status ?? "waiting",
      id: `pp${this.papers.length + 1}`,
      created_at: this.now().toISOString(),
    };
    this.papers.push(saved);
    return structuredClone(saved);
  }
  async get(id: string) {
    const p = this.papers.find((x) => x.id === id);
    return p ? structuredClone(p) : null;
  }
  async give(practice_paper_id: string, student_id: string, parent_id: string, paper_id: string) {
    this.given.push({ practice_paper_id, student_id, parent_id, paper_id, at: this.now().toISOString() });
  }
  async addRequest(r: Omit<PracticeRequest, "id" | "created_at">) {
    const saved = { ...r, id: `pr${this.requests.length + 1}`, created_at: this.now().toISOString() };
    this.requests.push(saved);
    return { ...saved };
  }
  async requestsSince(studentId: string, since: string) {
    return this.requests.filter((r) => r.student_id === studentId && r.created_at >= since).reverse().map((r) => ({
      ...r,
    }));
  }
  async openRequestsFor(practiceId: string) {
    return this.requests.filter((r) => r.practice_paper_id === practiceId && !r.done_at && !r.failed_at).map((r) => ({
      ...r,
    }));
  }
  async closeRequest(id: string, patch: { done_at?: string; failed_at?: string; paper_id?: string }) {
    Object.assign(this.requests.find((r) => r.id === id)!, patch);
  }
  async givenTo(studentId: string, since: string) {
    return this.given.filter((g) => g.student_id === studentId && g.at >= since).reverse().map((g) => ({
      paper_id: g.paper_id,
      given_at: g.at,
      paper: structuredClone(this.papers.find((p) => p.id === g.practice_paper_id)!),
    }));
  }
  async forReview(limit: number) {
    const waiting = this.papers.filter((p) => p.status === "waiting").slice(0, limit);
    const decided = this.papers.filter((p) => p.status !== "waiting").slice(-20).reverse();
    return [...waiting, ...decided].map((p) => ({
      ...structuredClone(p),
      asking: this.requests.filter((r) => r.practice_paper_id === p.id && !r.done_at && !r.failed_at).length,
    }));
  }
  async review(
    id: string,
    patch: Partial<Pick<PracticePaper, "questions" | "scheme" | "total" | "title">> & { status: PracticeStatus },
    _adminId: string,
  ) {
    Object.assign(this.papers.find((p) => p.id === id)!, structuredClone(patch), {
      reviewed_at: this.now().toISOString(),
    });
  }
}
