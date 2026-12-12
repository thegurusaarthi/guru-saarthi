// Admin accounts for website/admin.html: email and password, 12-hour sessions, lock after 5 wrong passwords.
// The first admin comes from the GitHub secrets ADMIN_EMAIL and ADMIN_PASSWORD (copied to the functions on deploy);
// changing ADMIN_PASSWORD in GitHub and deploying again resets that admin's password.

import { hashToken, newToken } from "./accounts.ts";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords.ts";

export class AdminError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  password_hash: string;
  disabled: boolean;
  failed_count: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
}

export interface AdminStore {
  byEmail(email: string): Promise<AdminUser | null>;
  byId(id: string): Promise<AdminUser | null>;
  list(): Promise<AdminUser[]>;
  create(
    a: { email: string; name: string | null; password_hash: string; created_by: string | null },
  ): Promise<AdminUser>;
  update(id: string, patch: Partial<AdminUser>): Promise<void>;
  saveSession(tokenHash: string, adminId: string, expiresAt: string): Promise<void>;
  findSession(tokenHash: string): Promise<{ admin_id: string; expires_at: string } | null>;
  dropSession(tokenHash: string): Promise<void>;
  dropSessionsOf(adminId: string): Promise<void>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
}

export const SESSION_HOURS = 12;
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_HASH = "pbkdf2$150000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export function cleanEmail(v: unknown): string {
  const e = String(v ?? "").trim().toLowerCase();
  if (!EMAIL.test(e) || e.length > 120) throw new AdminError(400, "Enter a valid email address.");
  return e;
}

/** Public view of an admin (never the password hash). */
export function adminView(a: AdminUser) {
  return {
    id: a.id,
    email: a.email,
    name: a.name,
    disabled: a.disabled,
    last_login_at: a.last_login_at,
    created_at: a.created_at,
  };
}

/** Creates or resets the first admin from ADMIN_EMAIL / ADMIN_PASSWORD, once per change of those secrets. */
export async function ensureBootstrapAdmin(store: AdminStore, email?: string, password?: string): Promise<void> {
  if (!email || !password) return;
  const e = email.trim().toLowerCase();
  if (!EMAIL.test(e)) return console.error("ADMIN_EMAIL is not a valid email address");
  const problem = passwordProblem(password, e);
  if (problem) return console.error(`ADMIN_PASSWORD not used: ${problem}`);
  const fp = await hashToken(`${e}\n${password}`);
  if ((await store.getSetting("admin_bootstrap")) === fp) return;
  const found = await store.byEmail(e);
  const password_hash = await hashPassword(password);
  if (found) {
    await store.update(found.id, { password_hash, disabled: false, failed_count: 0, locked_until: null });
    await store.dropSessionsOf(found.id);
  } else {
    await store.create({ email: e, name: "Owner", password_hash, created_by: null });
  }
  await store.setSetting("admin_bootstrap", fp);
}

export async function login(store: AdminStore, emailIn: unknown, passwordIn: unknown, now: Date) {
  const wrong = new AdminError(401, "Wrong email or password.");
  const password = String(passwordIn ?? "");
  let email: string;
  try {
    email = cleanEmail(emailIn);
  } catch {
    throw wrong;
  }
  const user = await store.byEmail(email);
  if (!user || user.disabled) {
    await verifyPassword(password, DUMMY_HASH); // same time as a real check
    throw wrong;
  }
  if (user.locked_until && new Date(user.locked_until) > now) {
    const mins = Math.ceil((new Date(user.locked_until).getTime() - now.getTime()) / 60e3);
    throw new AdminError(429, `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
  }
  if (!(await verifyPassword(password, user.password_hash))) {
    const failed = user.failed_count + 1;
    if (failed >= MAX_TRIES) {
      await store.update(user.id, {
        failed_count: 0,
        locked_until: new Date(now.getTime() + LOCK_MINUTES * 60e3).toISOString(),
      });
      throw new AdminError(429, `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`);
    }
    await store.update(user.id, { failed_count: failed });
    throw wrong;
  }
  await store.update(user.id, { failed_count: 0, locked_until: null, last_login_at: now.toISOString() });
  const token = newToken();
  await store.saveSession(
    await hashToken(token),
    user.id,
    new Date(now.getTime() + SESSION_HOURS * 3600e3).toISOString(),
  );
  return { session: token, admin: adminView(user), hours: SESSION_HOURS };
}

/** The signed-in admin for a session token. */
export async function sessionAdmin(store: AdminStore, token: string, now: Date): Promise<AdminUser> {
  if (!/^[0-9a-f]{48}$/.test(token)) throw new AdminError(401, "signed out");
  const s = await store.findSession(await hashToken(token));
  if (!s || new Date(s.expires_at) < now) throw new AdminError(401, "signed out");
  const user = await store.byId(s.admin_id);
  if (!user || user.disabled) throw new AdminError(401, "signed out");
  return user;
}

export async function logout(store: AdminStore, token: string) {
  if (/^[0-9a-f]{48}$/.test(token)) await store.dropSession(await hashToken(token));
}

export async function addAdmin(
  store: AdminStore,
  me: AdminUser,
  b: { email?: unknown; name?: unknown; password?: unknown },
) {
  const email = cleanEmail(b.email);
  const password = String(b.password ?? "");
  const problem = passwordProblem(password, email);
  if (problem) throw new AdminError(400, problem);
  if (await store.byEmail(email)) throw new AdminError(409, "An admin with that email already exists.");
  const name = String(b.name ?? "").trim().slice(0, 60) || null;
  return adminView(await store.create({ email, name, password_hash: await hashPassword(password), created_by: me.id }));
}

export async function changePassword(
  store: AdminStore,
  me: AdminUser,
  b: { current?: unknown; password?: unknown },
  keepToken: string,
  now: Date,
) {
  if (!(await verifyPassword(String(b.current ?? ""), me.password_hash))) {
    throw new AdminError(400, "Your current password is not right.");
  }
  const password = String(b.password ?? "");
  const problem = passwordProblem(password, me.email);
  if (problem) throw new AdminError(400, problem);
  await store.update(me.id, { password_hash: await hashPassword(password) });
  // Sign out other devices, keep this one.
  await store.dropSessionsOf(me.id);
  if (/^[0-9a-f]{48}$/.test(keepToken)) {
    await store.saveSession(
      await hashToken(keepToken),
      me.id,
      new Date(now.getTime() + SESSION_HOURS * 3600e3).toISOString(),
    );
  }
}

/** Turns another admin off or on (never yourself, never the last active admin). */
export async function setAdminDisabled(store: AdminStore, me: AdminUser, id: string, disabled: boolean) {
  if (id === me.id) throw new AdminError(400, "You can't turn off your own account.");
  const target = await store.byId(id);
  if (!target) throw new AdminError(404, "No such admin.");
  if (disabled) {
    const active = (await store.list()).filter((a) => !a.disabled);
    if (active.length <= 1) throw new AdminError(400, "At least one admin must stay active.");
  }
  await store.update(id, { disabled, failed_count: 0, locked_until: null });
  if (disabled) await store.dropSessionsOf(id);
  return adminView({ ...target, disabled });
}

/** Sets a new password for another admin (when they forgot theirs). */
export async function resetAdminPassword(store: AdminStore, me: AdminUser, id: string, passwordIn: unknown) {
  if (id === me.id) throw new AdminError(400, "Use 'Change my password' for your own account.");
  const target = await store.byId(id);
  if (!target) throw new AdminError(404, "No such admin.");
  const password = String(passwordIn ?? "");
  const problem = passwordProblem(password, target.email);
  if (problem) throw new AdminError(400, problem);
  await store.update(id, { password_hash: await hashPassword(password), failed_count: 0, locked_until: null });
  await store.dropSessionsOf(id);
}
