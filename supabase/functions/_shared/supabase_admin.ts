// Supabase implementations of AdminStore (admin_users, admin_sessions, app_settings) and TrialStore
// (trials, dashboard_tokens kind 'class', and reads of the trial teacher's students, papers, copies and scans).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { AdminStore, AdminUser } from "./admin_auth.ts";
import type { ScanSession } from "./scan.ts";
import type { CopyRow, PaperRow, Trial, TrialStore } from "./trials.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const ADMIN_COLS = "id, email, name, password_hash, disabled, failed_count, locked_until, last_login_at, created_at";

export class SupabaseAdmins implements AdminStore {
  constructor(private db: SupabaseClient) {}

  async byEmail(email: string) {
    return must(
      await this.db.from("admin_users").select(ADMIN_COLS).eq("email", email.trim().toLowerCase()).maybeSingle(),
    ) as AdminUser | null;
  }
  async byId(id: string) {
    return must(await this.db.from("admin_users").select(ADMIN_COLS).eq("id", id).maybeSingle()) as AdminUser | null;
  }
  async list() {
    return must(await this.db.from("admin_users").select(ADMIN_COLS).order("created_at")) as AdminUser[];
  }
  async create(a: { email: string; name: string | null; password_hash: string; created_by: string | null }) {
    return must(await this.db.from("admin_users").insert(a).select(ADMIN_COLS).single()) as AdminUser;
  }
  async update(id: string, patch: Partial<AdminUser>) {
    must(await this.db.from("admin_users").update(patch).eq("id", id));
  }
  async saveSession(tokenHash: string, adminId: string, expiresAt: string) {
    must(
      await this.db.from("admin_sessions").insert({ token_hash: tokenHash, admin_id: adminId, expires_at: expiresAt }),
    );
  }
  async findSession(tokenHash: string) {
    return must(
      await this.db.from("admin_sessions").select("admin_id, expires_at").eq("token_hash", tokenHash).maybeSingle(),
    ) as { admin_id: string; expires_at: string } | null;
  }
  async dropSession(tokenHash: string) {
    must(await this.db.from("admin_sessions").delete().eq("token_hash", tokenHash));
  }
  async dropSessionsOf(adminId: string) {
    must(await this.db.from("admin_sessions").delete().eq("admin_id", adminId));
  }
  async getSetting(key: string) {
    const r = must(await this.db.from("app_settings").select("value").eq("key", key).maybeSingle()) as
      | { value: string | null }
      | null;
    return r?.value ?? null;
  }
  async setSetting(key: string, value: string) {
    must(
      await this.db.from("app_settings").upsert({ key, value, updated_at: new Date().toISOString() }, {
        onConflict: "key",
      }),
    );
  }
}

const TRIAL_COLS =
  "id, teacher_id, contact_id, teacher_name, class_name, phone, email, board, standard, notes, starts_at, ends_at, ended_at, created_by, created_at";
const SESSION_COLS =
  "id, teacher_id, contact_id, paper_id, division_id, label, status, expires_at, created_at, sorted_at";

export class SupabaseTrials implements TrialStore {
  constructor(private db: SupabaseClient) {}

  async create(t: Parameters<TrialStore["create"]>[0]) {
    return must(await this.db.from("trials").insert(t).select(TRIAL_COLS).single()) as Trial;
  }
  async get(id: string) {
    return must(await this.db.from("trials").select(TRIAL_COLS).eq("id", id).maybeSingle()) as Trial | null;
  }
  async list(limit: number) {
    return must(
      await this.db.from("trials").select(TRIAL_COLS).order("created_at", { ascending: false }).limit(limit),
    ) as Trial[];
  }
  async update(id: string, patch: Partial<Trial>) {
    must(await this.db.from("trials").update(patch).eq("id", id));
  }
  async saveLink(tokenHash: string, trialId: string, contactId: string, expiresAt: string) {
    must(
      await this.db.from("dashboard_tokens").insert({
        token_hash: tokenHash,
        kind: "class",
        subject_id: trialId,
        contact_id: contactId,
        expires_at: expiresAt,
      }),
    );
  }
  async findLink(tokenHash: string) {
    const r = must(
      await this.db.from("dashboard_tokens").select("kind, subject_id, expires_at").eq("token_hash", tokenHash)
        .maybeSingle(),
    ) as { kind: string; subject_id: string; expires_at: string } | null;
    return r && r.kind === "class" ? { trial_id: r.subject_id, expires_at: r.expires_at } : null;
  }
  async setLinksExpiry(trialId: string, expiresAt: string) {
    must(
      await this.db.from("dashboard_tokens").update({ expires_at: expiresAt }).eq("kind", "class").eq(
        "subject_id",
        trialId,
      ),
    );
  }
  async dropLinks(trialId: string) {
    must(await this.db.from("dashboard_tokens").delete().eq("kind", "class").eq("subject_id", trialId));
  }
  async students(teacherId: string, divisionId?: string | null) {
    const q = this.db.from("students").select("id, roll_no, display_name");
    return must(
      await (divisionId ? q.eq("division_id", divisionId) : q.eq("teacher_id", teacherId)).limit(500),
    ) as { id: string; roll_no: string; display_name: string | null }[];
  }
  async papers(teacherId: string, limit: number) {
    return must(
      await this.db.from("papers").select("*").eq("teacher_id", teacherId).order("created_at", { ascending: false })
        .limit(limit),
    ) as PaperRow[];
  }
  async copies(paperId: string) {
    return must(
      await this.db.from("copies").select("id, student_id, status, total, max_total, result, page_paths, created_at")
        .eq("paper_id", paperId).order("created_at").limit(1000),
    ) as CopyRow[];
  }
  async sessions(teacherId: string, limit: number) {
    return must(
      await this.db.from("scan_sessions").select(SESSION_COLS).eq("teacher_id", teacherId)
        .order("created_at", { ascending: false }).limit(limit),
    ) as ScanSession[];
  }
  async copyCount(teacherId: string) {
    const papers = must(await this.db.from("papers").select("id").eq("teacher_id", teacherId)) as { id: string }[];
    if (!papers.length) return 0;
    const { count } = await this.db.from("copies").select("*", { count: "exact", head: true })
      .in("paper_id", papers.map((p) => p.id)).neq("status", "cancelled");
    return count ?? 0;
  }
}
