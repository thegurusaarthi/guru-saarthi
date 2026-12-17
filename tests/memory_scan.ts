// In-memory ScanStore for tests.

import type { ScanStore } from "../supabase/functions/_shared/scan_api.ts";
import type { RosterEntry, ScanPage, ScanSession } from "../supabase/functions/_shared/scan.ts";
import type { MemoryRepo } from "./memory_repo.ts";

export class MemoryScans implements ScanStore {
  sessions = new Map<string, ScanSession & { scan_token_hash: string; review_token_hash?: string }>();
  pageRows = new Map<string, ScanPage[]>();
  private n = 0;
  constructor(private repo: MemoryRepo, private clock: () => Date = () => new Date("2026-12-13T10:00:00Z")) {}

  async createSession(s: Parameters<ScanStore["createSession"]>[0]) {
    const row = {
      id: `scan${++this.n}`,
      status: "open" as const,
      created_at: this.clock().toISOString(),
      sorted_at: null,
      ...s,
    };
    this.sessions.set(row.id, row);
    this.pageRows.set(row.id, []);
    return structuredClone(row);
  }

  async findByToken(hash: string) {
    for (const s of this.sessions.values()) {
      if (s.scan_token_hash === hash) return { session: structuredClone(s), role: "scan" as const };
      if (s.review_token_hash === hash) return { session: structuredClone(s), role: "review" as const };
    }
    return null;
  }

  async getSession(id: string) {
    const s = this.sessions.get(id);
    return s ? structuredClone(s) : null;
  }

  async updateSession(id: string, patch: Partial<ScanSession> & { review_token_hash?: string }) {
    Object.assign(this.sessions.get(id)!, patch);
  }

  async pages(sessionId: string) {
    return structuredClone(this.pageRows.get(sessionId) ?? []).sort((a, b) => a.seq - b.seq);
  }

  async addPages(sessionId: string, rows: { seq: number; path: string; thumb_path: string; new_copy: boolean }[]) {
    const list = this.pageRows.get(sessionId)!;
    for (const r of rows) {
      if (list.some((p) => p.seq === r.seq)) continue;
      list.push({
        ...r,
        uploaded: false,
        read_at: null,
        first_page: null,
        read_roll: null,
        read_name: null,
        roll_sure: null,
        not_page: false,
        student_id: null,
        assigned_by: null,
        removed: false,
        copy_id: null,
      });
    }
  }

  async updatePage(sessionId: string, seq: number, patch: Partial<ScanPage>) {
    const p = this.pageRows.get(sessionId)!.find((x) => x.seq === seq);
    if (p) Object.assign(p, patch);
  }

  async roster(teacherId: string, divisionId: string | null, batchId?: string | null): Promise<RosterEntry[]> {
    return [...this.repo.students.values()]
      .filter((s) =>
        divisionId ? s.division_id === divisionId : s.teacher_id === teacherId && (!batchId || s.batch_id === batchId)
      )
      .map((s) => ({ id: s.id, roll: s.roll_no, name: s.display_name, standard: s.standard }));
  }

  async uploadUrls(paths: string[]) {
    return paths.map((p) => `https://upload/${p}`);
  }

  async viewUrls(paths: string[]) {
    return paths.map((p) => `https://view/${p}`);
  }
}
