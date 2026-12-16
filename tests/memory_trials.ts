// In-memory TrialStore for tests and the local stand-in server.

import type { Trial, TrialStore } from "../supabase/functions/_shared/trials.ts";
import type { MemoryRepo } from "./memory_repo.ts";
import type { MemoryScans } from "./memory_scan.ts";

export class MemTrials implements TrialStore {
  rows = new Map<string, Trial>();
  links = new Map<string, { trial_id: string; expires_at: string }>();
  /** created_at of papers made without one (tests use a fixed clock). */
  paperDates = new Map<string, string>();
  constructor(private repo: MemoryRepo, private scans: MemoryScans, private now: () => Date = () => new Date()) {}
  async create(t: Parameters<TrialStore["create"]>[0]) {
    const row: Trial = { ...t, id: crypto.randomUUID(), created_at: t.starts_at, ended_at: null };
    this.rows.set(row.id, row);
    return row;
  }
  async get(id: string) {
    return this.rows.get(id) ?? null;
  }
  async list() {
    return [...this.rows.values()];
  }
  async update(id: string, p: Partial<Trial>) {
    Object.assign(this.rows.get(id)!, p);
  }
  async saveLink(h: string, trial_id: string, _c: string, expires_at: string) {
    this.links.set(h, { trial_id, expires_at });
  }
  async findLink(h: string) {
    return this.links.get(h) ?? null;
  }
  async setLinksExpiry(id: string, e: string) {
    for (const l of this.links.values()) if (l.trial_id === id) l.expires_at = e;
  }
  async dropLinks(id: string) {
    for (const [k, l] of this.links) if (l.trial_id === id) this.links.delete(k);
  }
  async students(tid: string, divisionId?: string | null) {
    return [...this.repo.students.values()]
      .filter((s) => (divisionId ? s.division_id === divisionId : s.teacher_id === tid))
      .map((s) => ({ id: s.id, roll_no: s.roll_no, display_name: s.display_name }));
  }
  async papers(tid: string, limit = 20) {
    return [...this.repo.papers.values()].filter((p) => p.teacher_id === tid)
      .map((p) => {
        const created = (p as { created_at?: string }).created_at ?? this.paperDates.get(p.id) ??
          this.now().toISOString();
        this.paperDates.set(p.id, created);
        return { ...p, created_at: created };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
  }
  async copies(pid: string) {
    return [...this.repo.copies.values()].filter((c) => c.paper_id === pid).map((c) => ({
      id: c.id,
      student_id: c.student_id,
      status: c.status,
      total: c.total,
      max_total: c.max_total,
      result: c.result,
      page_paths: c.page_paths,
      created_at: c.created_at ?? this.now().toISOString(),
    }));
  }
  async sessions(tid: string) {
    return [...this.scans.sessions.values()].filter((s) => s.teacher_id === tid);
  }
  async copyCount(tid: string) {
    const ids = new Set((await this.papers(tid)).map((p) => p.id));
    return [...this.repo.copies.values()].filter((c) => c.paper_id && ids.has(c.paper_id)).length;
  }
}
