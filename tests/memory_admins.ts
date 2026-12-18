// In-memory admin accounts, sessions (with levels), trusted devices and settings, for tests.

import {
  type AdminStore,
  type AdminUser,
  login,
  type SessionLevel,
  totpConfirm,
  totpStart,
} from "../supabase/functions/_shared/admin_auth.ts";
import { codeAt, stepOf } from "../supabase/functions/_shared/totp.ts";

export class MemAdmins implements AdminStore {
  users = new Map<string, AdminUser>();
  sessions = new Map<string, { admin_id: string; expires_at: string; level: SessionLevel }>();
  devices = new Map<string, { admin_id: string; expires_at: string }>();
  settings = new Map<string, string>();
  constructor(private created = "2026-12-13T10:00:00.000Z") {}
  async byEmail(e: string) {
    return [...this.users.values()].find((u) => u.email === e.toLowerCase()) ?? null;
  }
  async byId(id: string) {
    return this.users.get(id) ?? null;
  }
  async list() {
    return [...this.users.values()];
  }
  async create(a: { email: string; name: string | null; password_hash: string; created_by: string | null }) {
    const u: AdminUser = {
      id: crypto.randomUUID(),
      email: a.email,
      name: a.name,
      password_hash: a.password_hash,
      disabled: false,
      failed_count: 0,
      locked_until: null,
      last_login_at: null,
      created_at: this.created,
      recovery_hashes: [],
    };
    this.users.set(u.id, u);
    return u;
  }
  async update(id: string, p: Partial<AdminUser>) {
    Object.assign(this.users.get(id)!, structuredClone(p));
  }
  async saveSession(h: string, admin_id: string, expires_at: string, level: SessionLevel = "full") {
    this.sessions.set(h, { admin_id, expires_at, level });
  }
  async findSession(h: string) {
    return this.sessions.get(h) ?? null;
  }
  async dropSession(h: string) {
    this.sessions.delete(h);
  }
  async dropSessionsOf(id: string) {
    for (const [k, v] of this.sessions) if (v.admin_id === id) this.sessions.delete(k);
  }
  async saveDevice(h: string, admin_id: string, expires_at: string) {
    this.devices.set(h, { admin_id, expires_at });
  }
  async findDevice(h: string) {
    return this.devices.get(h) ?? null;
  }
  async dropDevicesOf(id: string) {
    for (const [k, v] of this.devices) if (v.admin_id === id) this.devices.delete(k);
  }
  async getSetting(k: string) {
    return this.settings.get(k) ?? null;
  }
  async setSetting(k: string, v: string) {
    this.settings.set(k, v);
  }
}

/** The code an authenticator app would show now. */
export const codeNow = (secret: string, now: Date) => codeAt(secret, stepOf(now));

/** Signs in with the password and, the first time, sets up the authenticator: a full session. */
export async function signedIn(s: MemAdmins, email: string, password: string, now: Date): Promise<string> {
  const first = await login(s, email, password, now) as { session: string; need_setup?: boolean; need_code?: boolean };
  const user = (await s.byEmail(email))!;
  if (first.need_setup) {
    const { secret } = await totpStart(s, user);
    return (await totpConfirm(s, first.session, await codeNow(secret, now), now) as { session: string }).session;
  }
  if (first.need_code) {
    const { loginCode } = await import("../supabase/functions/_shared/admin_auth.ts");
    return (await loginCode(
      s,
      first.session,
      await codeNow(user.totp_secret!, new Date(now.getTime() + 30e3)),
      false,
      new Date(now.getTime() + 30e3),
    )).session;
  }
  return first.session;
}
