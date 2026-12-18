// In-memory UserStore for tests and the local stand-in server.

import type { LinkPurpose, UserLogin, UserStore } from "../supabase/functions/_shared/user_auth.ts";
import type { MemoryRepo } from "./memory_repo.ts";

export class MemoryUsers implements UserStore {
  logins = new Map<string, UserLogin>();
  sessions = new Map<string, { contact_id: string; expires_at: string; view_only?: boolean }>();
  links = new Map<
    string,
    {
      contact_id: string;
      expires_at: string;
      used_at: string | null;
      by: string;
      purpose: LinkPurpose;
      email: string | null;
    }
  >();
  /** Emails on WhatsApp records (contacts.email). */
  contactEmails = new Map<string, string>();
  events: { kind: string; key: string; at: string }[] = [];
  constructor(private repo: MemoryRepo, private now: () => Date = () => new Date()) {}
  async loginByEmail(email: string) {
    return [...this.logins.values()].find((l) => l.email === email) ?? null;
  }
  async loginByPhone(phone: string) {
    return [...this.logins.values()].find((l) => l.phone === phone) ?? null;
  }
  async loginOf(contactId: string) {
    return this.logins.get(contactId) ?? null;
  }
  async saveLogin(l: { contact_id: string; email: string | null; phone: string | null; password_hash: string }) {
    const old = this.logins.get(l.contact_id);
    this.logins.set(l.contact_id, {
      failed_count: 0,
      locked_until: null,
      last_login_at: old?.last_login_at ?? null,
      email_confirmed_at: old?.email_confirmed_at ?? null,
      ...l,
    });
  }
  async updateLogin(contactId: string, patch: Partial<UserLogin>) {
    const l = this.logins.get(contactId);
    if (l) Object.assign(l, patch);
  }
  async saveSession(h: string, contact_id: string, expires_at: string, viewOnly?: { admin_id: string }) {
    this.sessions.set(h, { contact_id, expires_at, view_only: Boolean(viewOnly) });
  }
  async findSession(h: string) {
    return this.sessions.get(h) ?? null;
  }
  async dropSession(h: string) {
    this.sessions.delete(h);
  }
  async dropSessionsOf(contactId: string) {
    for (const [k, s] of this.sessions) if (s.contact_id === contactId) this.sessions.delete(k);
  }
  async saveLink(
    h: string,
    contact_id: string,
    expires_at: string,
    by: string,
    purpose: LinkPurpose = "password",
    email: string | null = null,
  ) {
    this.links.set(h, { contact_id, expires_at, used_at: null, by, purpose, email });
  }
  async findLink(h: string) {
    return this.links.get(h) ?? null;
  }
  async useLink(h: string, at: string) {
    const l = this.links.get(h);
    if (l) l.used_at = at;
  }
  async countEvents(kind: string, key: string, since: string) {
    return this.events.filter((e) => e.kind === kind && e.key === key && e.at >= since).length;
  }
  async addEvent(kind: string, key: string) {
    this.events.push({ kind, key, at: this.now().toISOString() });
  }
  async contactByWaIds(ids: string[]) {
    const all = [...this.repo.contacts.values()].filter((x) => ids.includes(x.wa_id));
    const c = all.find((x) => !x.wa_id.startsWith("web:")) ?? all[0];
    return c ? { id: c.id, wa_id: c.wa_id, email: this.contactEmails.get(c.id) ?? null } : null;
  }
}
