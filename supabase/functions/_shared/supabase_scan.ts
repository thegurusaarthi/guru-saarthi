// Supabase implementation of ScanStore (tables scan_sessions and scan_pages; files in the private "copies" bucket).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { ScanStore } from "./scan_api.ts";
import type { RosterEntry, ScanPage, ScanSession } from "./scan.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const PAGE_COLS =
  "seq, path, thumb_path, uploaded, new_copy, read_at, first_page, read_roll, read_name, roll_sure, not_page, student_id, assigned_by, removed, copy_id";
const SESSION_COLS =
  "id, teacher_id, contact_id, paper_id, division_id, batch_id, label, status, expires_at, created_at, sorted_at, parent_id, student_id";

export class SupabaseScans implements ScanStore {
  constructor(private db: SupabaseClient) {}

  async createSession(s: Parameters<ScanStore["createSession"]>[0]): Promise<ScanSession> {
    return must(await this.db.from("scan_sessions").insert(s).select(SESSION_COLS).single()) as ScanSession;
  }

  async findByToken(hash: string) {
    const scan = must(
      await this.db.from("scan_sessions").select(SESSION_COLS).eq("scan_token_hash", hash).maybeSingle(),
    ) as ScanSession | null;
    if (scan) return { session: scan, role: "scan" as const };
    const review = must(
      await this.db.from("scan_sessions").select(SESSION_COLS).eq("review_token_hash", hash).maybeSingle(),
    ) as ScanSession | null;
    return review ? { session: review, role: "review" as const } : null;
  }

  async getSession(id: string) {
    return must(await this.db.from("scan_sessions").select(SESSION_COLS).eq("id", id).maybeSingle()) as
      | ScanSession
      | null;
  }

  async updateSession(id: string, patch: Partial<ScanSession> & { review_token_hash?: string }) {
    must(await this.db.from("scan_sessions").update(patch).eq("id", id));
  }

  async pages(sessionId: string): Promise<ScanPage[]> {
    return must(
      await this.db.from("scan_pages").select(PAGE_COLS).eq("session_id", sessionId).order("seq").limit(5000),
    ) as ScanPage[];
  }

  async addPages(sessionId: string, rows: { seq: number; path: string; thumb_path: string; new_copy: boolean }[]) {
    must(
      await this.db.from("scan_pages").upsert(rows.map((r) => ({ session_id: sessionId, ...r })), {
        onConflict: "session_id,seq",
        ignoreDuplicates: true,
      }),
    );
  }

  async updatePage(sessionId: string, seq: number, patch: Partial<ScanPage>) {
    must(await this.db.from("scan_pages").update(patch).eq("session_id", sessionId).eq("seq", seq));
  }

  async roster(teacherId: string, divisionId: string | null, batchId?: string | null): Promise<RosterEntry[]> {
    const q = this.db.from("students").select("id, roll_no, display_name, standard");
    const rows = must(
      await (divisionId
        ? q.eq("division_id", divisionId)
        : batchId
        ? q.eq("teacher_id", teacherId).eq("batch_id", batchId)
        : q.eq("teacher_id", teacherId)),
    ) as {
      id: string;
      roll_no: string;
      display_name: string | null;
      standard: number | null;
    }[];
    return rows.map((r) => ({ id: r.id, roll: r.roll_no, name: r.display_name, standard: r.standard }));
  }

  async uploadUrls(paths: string[]): Promise<string[]> {
    return await Promise.all(paths.map(async (p) => {
      const d = must(await this.db.storage.from("copies").createSignedUploadUrl(p, { upsert: true }));
      return d?.signedUrl ?? "";
    }));
  }

  async viewUrls(paths: string[], seconds: number): Promise<string[]> {
    const d = must(await this.db.storage.from("copies").createSignedUrls(paths, seconds));
    return (d ?? []).map((x) => x.signedUrl ?? "");
  }
}
