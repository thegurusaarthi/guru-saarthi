// Supabase implementations of AdminStore (admin_users, admin_sessions, app_settings) and TrialStore
// (trials, dashboard_tokens kind 'class', and reads of the trial teacher's students, papers, copies and scans).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { AdminStore, AdminUser, SessionLevel } from "./admin_auth.ts";
import type { ScanSession } from "./scan.ts";
import type { ClassScope, CopyRow, PaperRow, Trial, TrialStore } from "./trials.ts";
import type { ParentRow } from "./class_parents.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const ADMIN_COLS =
  "id, email, name, password_hash, disabled, failed_count, locked_until, last_login_at, created_at, totp_secret, totp_pending, totp_enabled_at, totp_last_step, recovery_hashes";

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
  async saveSession(tokenHash: string, adminId: string, expiresAt: string, level: SessionLevel = "full") {
    must(
      await this.db.from("admin_sessions").insert({
        token_hash: tokenHash,
        admin_id: adminId,
        expires_at: expiresAt,
        level,
      }),
    );
  }
  async findSession(tokenHash: string) {
    return must(
      await this.db.from("admin_sessions").select("admin_id, expires_at, level").eq("token_hash", tokenHash)
        .maybeSingle(),
    ) as { admin_id: string; expires_at: string; level: SessionLevel } | null;
  }
  async saveDevice(tokenHash: string, adminId: string, expiresAt: string) {
    must(
      await this.db.from("admin_devices").insert({ token_hash: tokenHash, admin_id: adminId, expires_at: expiresAt }),
    );
  }
  async findDevice(tokenHash: string) {
    return must(
      await this.db.from("admin_devices").select("admin_id, expires_at").eq("token_hash", tokenHash).maybeSingle(),
    ) as { admin_id: string; expires_at: string } | null;
  }
  async dropDevicesOf(adminId: string) {
    must(await this.db.from("admin_devices").delete().eq("admin_id", adminId));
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
  "id, kind, teacher_id, contact_id, institution_id, parent_id, teacher_name, class_name, phone, email, board, standard, notes, starts_at, ends_at, ended_at, created_by, created_at";
const SESSION_COLS =
  "id, teacher_id, contact_id, paper_id, division_id, batch_id, label, status, expires_at, created_at, sorted_at";

export class SupabaseTrials implements TrialStore {
  constructor(private db: SupabaseClient) {}

  async cover(trialId: string) {
    return Number(must(await this.db.rpc("trial_cover", { p_trial: trialId })) ?? 0);
  }
  async setCover(trialId: string, until: string, ended: boolean) {
    must(
      await this.db.from("subscriptions").update({ current_period_end: until, status: ended ? "expired" : "active" })
        .eq("trial_id", trialId),
    );
  }
  async coveredCount(trialId: string) {
    const { count, error } = await this.db.from("subscriptions").select("id", { count: "exact", head: true }).eq(
      "trial_id",
      trialId,
    );
    if (error) throw new Error(error.message);
    return count ?? 0;
  }
  async institution(id: string) {
    return must(
      await this.db.from("institutions").select("id, name, kind, admin_contact_id, trial_until").eq("id", id)
        .maybeSingle(),
    ) as { id: string; name: string; kind: string; admin_contact_id: string | null; trial_until: string | null } | null;
  }
  async setInstitutionTrial(id: string, until: string | null) {
    must(await this.db.from("institutions").update({ trial_until: until }).eq("id", id));
  }
  async institutions() {
    return must(
      await this.db.from("institutions").select("id, name, town, kind").order("name", { ascending: true }).limit(500),
    ) as { id: string; name: string; town: string | null; kind: string }[];
  }
  async findParent(v: string) {
    let contactId: string | null = null;
    if (v.includes("@")) {
      const l = must(
        await this.db.from("user_logins").select("contact_id").eq("email", v.trim().toLowerCase()).maybeSingle(),
      ) as { contact_id: string } | null;
      contactId = l?.contact_id ?? null;
    } else {
      const d = v.replace(/\D/g, "");
      const phone = d.length === 10 ? `91${d}` : d;
      if (!phone) return null;
      const rows = must(
        await this.db.from("contacts").select("id, wa_id").in("wa_id", [phone, `web:${phone}`]),
      ) as { id: string; wa_id: string }[];
      // The WhatsApp record first: a website record with the same number is merged into it.
      contactId = (rows.find((r) => r.wa_id === phone) ?? rows[0])?.id ?? null;
    }
    if (!contactId) return null;
    const p = must(
      await this.db.from("parents").select("id, contact_id, contacts(name)").eq("contact_id", contactId).maybeSingle(),
    ) as { id: string; contact_id: string; contacts: { name: string | null } | null } | null;
    return p ? { parent_id: p.id, contact_id: p.contact_id, name: p.contacts?.name ?? null } : null;
  }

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
  async students(teacherId: string, divisionId?: string | null, batchId?: string | null) {
    const q = this.db.from("students").select("id, roll_no, display_name");
    return must(
      await (divisionId
        ? q.eq("division_id", divisionId)
        : batchId
        ? q.eq("teacher_id", teacherId).eq("batch_id", batchId)
        : q.eq("teacher_id", teacherId)).limit(500),
    ) as { id: string; roll_no: string; display_name: string | null }[];
  }
  async parentsOf(studentIds: string[]) {
    const out: ParentRow[] = [];
    for (let i = 0; i < studentIds.length; i += 100) {
      const rows = must(
        await this.db.from("parent_students")
          .select("student_id, joined_at, joined_via, parents!parent_students_parent_id_fkey(contacts(wa_id, name))")
          .in("student_id", studentIds.slice(i, i + 100)),
      ) as unknown as {
        student_id: string;
        joined_at: string;
        joined_via: ParentRow["joined_via"];
        parents: { contacts: { wa_id: string; name: string | null } | null } | null;
      }[];
      for (const r of rows) {
        const c = r.parents?.contacts;
        if (c) {
          out.push({
            student_id: r.student_id,
            name: c.name,
            wa_id: c.wa_id,
            joined_at: r.joined_at,
            joined_via: r.joined_via,
          });
        }
      }
    }
    return out;
  }
  async papers(teacherId: string, limit: number, cls?: ClassScope) {
    let q = this.db.from("papers").select("*").eq("teacher_id", teacherId);
    if (cls?.division_id) q = q.eq("division_id", cls.division_id);
    else if (cls?.batch_id) q = q.eq("batch_id", cls.batch_id);
    return must(await q.order("created_at", { ascending: false }).limit(limit)) as PaperRow[];
  }
  async copies(paperId: string) {
    return must(
      await this.db.from("copies").select(
        "id, student_id, status, total, max_total, result, page_paths, created_at, report_hold, checked_at",
      )
        .eq("paper_id", paperId).order("created_at").limit(1000),
    ) as CopyRow[];
  }
  async sessions(teacherId: string, limit: number, cls?: ClassScope) {
    let q = this.db.from("scan_sessions").select(SESSION_COLS).eq("teacher_id", teacherId);
    if (cls?.division_id) q = q.eq("division_id", cls.division_id);
    else if (cls?.batch_id) q = q.eq("batch_id", cls.batch_id);
    return must(await q.order("created_at", { ascending: false }).limit(limit)) as ScanSession[];
  }
  async scanCounts(sessionIds: string[]) {
    const out = new Map<string, { pages: number; copies: number }>();
    if (!sessionIds.length) return out;
    const rows = must(
      await this.db.from("scan_pages").select("session_id, uploaded, removed, not_page, copy_id")
        .in("session_id", sessionIds).limit(20000),
    ) as { session_id: string; uploaded: boolean; removed: boolean; not_page: boolean; copy_id: string | null }[];
    const copies = new Map<string, Set<string>>();
    for (const id of sessionIds) {
      out.set(id, { pages: 0, copies: 0 });
      copies.set(id, new Set());
    }
    for (const r of rows) {
      const c = out.get(r.session_id)!;
      if (r.uploaded && !r.removed && !r.not_page) c.pages++;
      if (r.copy_id && !r.removed) copies.get(r.session_id)!.add(r.copy_id);
    }
    for (const [id, set] of copies) out.get(id)!.copies = set.size;
    return out;
  }
  async classPulse(teacherId: string, divisionId: string | null, batchId: string | null) {
    const { data, error } = await this.db.rpc("class_pulse", {
      p_teacher: teacherId,
      p_division: divisionId,
      p_batch: batchId,
    });
    if (error) throw new Error(`class_pulse: ${error.message}`);
    const r = (data ?? {}) as { stamp?: string; to_confirm?: number; checking?: number };
    return { stamp: String(r.stamp ?? ""), to_confirm: Number(r.to_confirm ?? 0), checking: Number(r.checking ?? 0) };
  }
  async copyCount(teacherId: string) {
    const papers = must(await this.db.from("papers").select("id").eq("teacher_id", teacherId)) as { id: string }[];
    if (!papers.length) return 0;
    const { count } = await this.db.from("copies").select("*", { count: "exact", head: true })
      .in("paper_id", papers.map((p) => p.id)).neq("status", "cancelled");
    return count ?? 0;
  }
}
