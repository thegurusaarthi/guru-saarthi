// In-memory UserStore for tests and the local stand-in server.

import type { UserLogin, UserStore } from "../supabase/functions/_shared/user_auth.ts";
import type { MemoryRepo } from "./memory_repo.ts";

export class MemoryUsers implements UserStore {
  logins = new Map<string, UserLogin>();
  sessions = new Map<string, { contact_id: string; expires_at: string }>();
  links = new Map<string, { contact_id: string; expires_at: string; used_at: string | null; by: string }>();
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
      ...l,
    });
  }
  async updateLogin(contactId: string, patch: Partial<UserLogin>) {
    const l = this.logins.get(contactId);
    if (l) Object.assign(l, patch);
  }
  async saveSession(h: string, contact_id: string, expires_at: string) {
    this.sessions.set(h, { contact_id, expires_at });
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
  async saveLink(h: string, contact_id: string, expires_at: string, by: string) {
    this.links.set(h, { contact_id, expires_at, used_at: null, by });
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
    const c = [...this.repo.contacts.values()].find((x) => ids.includes(x.wa_id));
    return c ? { id: c.id } : null;
  }
}
