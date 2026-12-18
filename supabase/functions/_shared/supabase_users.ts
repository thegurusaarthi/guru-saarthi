// Supabase implementation of UserStore (user_logins, user_sessions, login_links, auth_events).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { LinkPurpose, UserLogin, UserStore } from "./user_auth.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const COLS = "contact_id, email, phone, password_hash, failed_count, locked_until, last_login_at, email_confirmed_at";

export class SupabaseUsers implements UserStore {
  constructor(private db: SupabaseClient) {}

  async loginByEmail(email: string) {
    return must(await this.db.from("user_logins").select(COLS).eq("email", email).maybeSingle()) as UserLogin | null;
  }
  async loginByPhone(phone: string) {
    return must(await this.db.from("user_logins").select(COLS).eq("phone", phone).maybeSingle()) as UserLogin | null;
  }
  async loginOf(contactId: string) {
    return must(
      await this.db.from("user_logins").select(COLS).eq("contact_id", contactId).maybeSingle(),
    ) as UserLogin | null;
  }
  async saveLogin(l: { contact_id: string; email: string | null; phone: string | null; password_hash: string }) {
    must(
      await this.db.from("user_logins").upsert({ ...l, updated_at: new Date().toISOString() }, {
        onConflict: "contact_id",
      }),
    );
  }
  async updateLogin(contactId: string, patch: Partial<UserLogin>) {
    must(
      await this.db.from("user_logins").update({ ...patch, updated_at: new Date().toISOString() }).eq(
        "contact_id",
        contactId,
      ),
    );
  }
  async saveSession(tokenHash: string, contactId: string, expiresAt: string, viewOnly?: { admin_id: string }) {
    must(
      await this.db.from("user_sessions").insert({
        token_hash: tokenHash,
        contact_id: contactId,
        expires_at: expiresAt,
        ...(viewOnly ? { view_only: true, admin_user_id: viewOnly.admin_id } : {}),
      }),
    );
  }
  async findSession(tokenHash: string) {
    return must(
      await this.db.from("user_sessions").select("contact_id, expires_at, view_only").eq("token_hash", tokenHash)
        .maybeSingle(),
    ) as { contact_id: string; expires_at: string; view_only: boolean } | null;
  }
  async dropSession(tokenHash: string) {
    must(await this.db.from("user_sessions").delete().eq("token_hash", tokenHash));
  }
  async dropSessionsOf(contactId: string) {
    must(await this.db.from("user_sessions").delete().eq("contact_id", contactId));
  }
  async saveLink(
    tokenHash: string,
    contactId: string,
    expiresAt: string,
    createdBy: string,
    purpose: LinkPurpose = "password",
    email: string | null = null,
  ) {
    must(
      await this.db.from("login_links").insert({
        token_hash: tokenHash,
        contact_id: contactId,
        expires_at: expiresAt,
        created_by: createdBy,
        purpose,
        email,
      }),
    );
  }
  async findLink(tokenHash: string) {
    return must(
      await this.db.from("login_links").select("contact_id, expires_at, used_at, purpose, email").eq(
        "token_hash",
        tokenHash,
      ).maybeSingle(),
    ) as
      | { contact_id: string; expires_at: string; used_at: string | null; purpose: LinkPurpose; email: string | null }
      | null;
  }
  async useLink(tokenHash: string, at: string) {
    must(await this.db.from("login_links").update({ used_at: at }).eq("token_hash", tokenHash));
  }
  async countEvents(kind: string, keyHash: string, sinceIso: string) {
    const r = await this.db.from("auth_events").select("id", { count: "exact", head: true }).eq("kind", kind)
      .eq("key_hash", keyHash).gte("at", sinceIso);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }
  async addEvent(kind: string, keyHash: string) {
    must(await this.db.from("auth_events").insert({ kind, key_hash: keyHash }));
  }
  async contactByWaIds(waIds: string[]) {
    // The WhatsApp record first, when a number has both.
    const rows = must(await this.db.from("contacts").select("id, wa_id, email").in("wa_id", waIds)) as {
      id: string;
      wa_id: string;
      email: string | null;
    }[];
    return rows.find((r) => !r.wa_id.startsWith("web:")) ?? rows[0] ?? null;
  }
}
