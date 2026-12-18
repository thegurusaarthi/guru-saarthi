// Admin accounts for website/admin.html: email and password, then a 6-digit code from an authenticator app;
// 12-hour sessions; lock after 5 wrong passwords or codes. A device can be trusted for 30 days (no code there).
// The first admin comes from the GitHub secrets ADMIN_EMAIL and ADMIN_PASSWORD (copied to the functions on deploy);
// changing ADMIN_PASSWORD in GitHub and deploying again resets that admin's password and authenticator.

import { hashToken, newToken } from "./accounts.ts";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords.ts";
import { cleanRecovery, newRecoveryCodes, newSecret, otpauthUri, verifyCode } from "./totp.ts";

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
  /** Authenticator app secret, once set up. */
  totp_secret?: string | null;
  /** A secret being set up (until the first code confirms it). */
  totp_pending?: string | null;
  totp_enabled_at?: string | null;
  /** The last code's step, so a code can't be used twice. */
  totp_last_step?: number | null;
  /** Hashes of unused recovery codes. */
  recovery_hashes?: string[] | null;
}

/** What a session may do: "code" waits for the 6-digit code, "setup" must set up the authenticator first. */
export type SessionLevel = "full" | "code" | "setup";

export interface AdminStore {
  byEmail(email: string): Promise<AdminUser | null>;
  byId(id: string): Promise<AdminUser | null>;
  list(): Promise<AdminUser[]>;
  create(
    a: { email: string; name: string | null; password_hash: string; created_by: string | null },
  ): Promise<AdminUser>;
  update(id: string, patch: Partial<AdminUser>): Promise<void>;
  saveSession(tokenHash: string, adminId: string, expiresAt: string, level?: SessionLevel): Promise<void>;
  findSession(tokenHash: string): Promise<{ admin_id: string; expires_at: string; level?: SessionLevel } | null>;
  /** Devices trusted for 30 days (no code asked there). */
  saveDevice(tokenHash: string, adminId: string, expiresAt: string): Promise<void>;
  findDevice(tokenHash: string): Promise<{ admin_id: string; expires_at: string } | null>;
  dropDevicesOf(adminId: string): Promise<void>;
  dropSession(tokenHash: string): Promise<void>;
  dropSessionsOf(adminId: string): Promise<void>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
}

export const SESSION_HOURS = 12;
export const DEVICE_DAYS = 30;
/** Time to type the code, or to set up the authenticator, after the password. */
const CODE_MINUTES = 5;
const SETUP_MINUTES = 30;
const TOKEN = /^[0-9a-f]{48}$/;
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
    authenticator: Boolean(a.totp_secret),
    recovery_left: (a.recovery_hashes ?? []).length,
  };
}

/** Clears an admin's authenticator, recovery codes and trusted devices (they set it up again at sign-in). */
const NO_TOTP = {
  totp_secret: null,
  totp_pending: null,
  totp_enabled_at: null,
  totp_last_step: null,
  recovery_hashes: [],
};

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
    // The last way back in (a lost phone and lost recovery codes): the authenticator is set up again too.
    await store.update(found.id, { password_hash, disabled: false, failed_count: 0, locked_until: null, ...NO_TOTP });
    await store.dropSessionsOf(found.id);
    await store.dropDevicesOf(found.id);
  } else {
    await store.create({ email: e, name: "Owner", password_hash, created_by: null });
  }
  await store.setSetting("admin_bootstrap", fp);
}

async function newSession(store: AdminStore, adminId: string, now: Date, level: SessionLevel) {
  const token = newToken();
  const minutes = level === "full" ? SESSION_HOURS * 60 : level === "code" ? CODE_MINUTES : SETUP_MINUTES;
  await store.saveSession(
    await hashToken(token),
    adminId,
    new Date(now.getTime() + minutes * 60e3).toISOString(),
    level,
  );
  return token;
}

/** Counts a wrong password or code; the fifth in a row locks the account for 15 minutes. */
async function wrongTry(store: AdminStore, user: AdminUser, now: Date): Promise<AdminError | null> {
  const failed = user.failed_count + 1;
  if (failed >= MAX_TRIES) {
    await store.update(user.id, {
      failed_count: 0,
      locked_until: new Date(now.getTime() + LOCK_MINUTES * 60e3).toISOString(),
    });
    return new AdminError(429, `Too many wrong tries. Try again in ${LOCK_MINUTES} minutes.`);
  }
  await store.update(user.id, { failed_count: failed });
  return null;
}

/**
 * Email and password. The result says what comes next: `need_code` (type the 6-digit code), `need_setup` (set up
 * the authenticator, first sign-in), or neither (a trusted device: signed in).
 */
export async function login(
  store: AdminStore,
  emailIn: unknown,
  passwordIn: unknown,
  now: Date,
  deviceIn: unknown = null,
) {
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
    throw (await wrongTry(store, user, now)) ?? wrong;
  }
  await store.update(user.id, { failed_count: 0, locked_until: null });
  if (!user.totp_secret) {
    return { session: await newSession(store, user.id, now, "setup"), admin: adminView(user), need_setup: true };
  }
  const device = String(deviceIn ?? "");
  if (TOKEN.test(device)) {
    const d = await store.findDevice(await hashToken(device));
    if (d && d.admin_id === user.id && new Date(d.expires_at) > now) {
      await store.update(user.id, { last_login_at: now.toISOString() });
      return { session: await newSession(store, user.id, now, "full"), admin: adminView(user), hours: SESSION_HOURS };
    }
  }
  return { session: await newSession(store, user.id, now, "code"), admin: adminView(user), need_code: true };
}

/** The signed-in admin and what the session may do. A full session of an admin without an authenticator is "setup". */
export async function sessionOf(store: AdminStore, token: string, now: Date) {
  if (!TOKEN.test(token)) throw new AdminError(401, "signed out");
  const s = await store.findSession(await hashToken(token));
  if (!s || new Date(s.expires_at) < now) throw new AdminError(401, "signed out");
  const user = await store.byId(s.admin_id);
  if (!user || user.disabled) throw new AdminError(401, "signed out");
  let level: SessionLevel = s.level ?? "full";
  if (level === "full" && !user.totp_secret) level = "setup";
  return { user, level };
}

/** The 6-digit code (or a recovery code) after the password. `trust`: no code on this device for 30 days. */
export async function loginCode(store: AdminStore, token: string, codeIn: unknown, trust: unknown, now: Date) {
  const { user, level } = await sessionOf(store, token, now);
  if (level !== "code" || !user.totp_secret) throw new AdminError(400, "Sign in again.");
  if (user.locked_until && new Date(user.locked_until) > now) {
    throw new AdminError(429, "Too many wrong tries. Try again later.");
  }
  const step = await verifyCode(user.totp_secret, codeIn, now, user.totp_last_step ?? null);
  let patch: Partial<AdminUser> = {};
  if (step !== null) patch = { totp_last_step: step };
  else {
    // A recovery code works once.
    const h = cleanRecovery(codeIn).length === 12 ? await hashToken(cleanRecovery(codeIn)) : "";
    const left = user.recovery_hashes ?? [];
    if (!h || !left.includes(h)) {
      throw (await wrongTry(store, user, now)) ?? new AdminError(401, "That code isn't right. Try the newest one.");
    }
    patch = { recovery_hashes: left.filter((x) => x !== h) };
  }
  await store.update(user.id, { ...patch, failed_count: 0, last_login_at: now.toISOString() });
  await store.dropSession(await hashToken(token));
  const out: { session: string; admin: ReturnType<typeof adminView>; hours: number; device?: string } = {
    session: await newSession(store, user.id, now, "full"),
    admin: adminView({ ...user, ...patch }),
    hours: SESSION_HOURS,
  };
  if (trust === true) {
    out.device = newToken();
    await store.saveDevice(
      await hashToken(out.device),
      user.id,
      new Date(now.getTime() + DEVICE_DAYS * 864e5).toISOString(),
    );
  }
  return out;
}

/** Starts setting up the authenticator: a new secret, shown as a QR code (and as text to type in). */
export async function totpStart(store: AdminStore, user: AdminUser) {
  const secret = newSecret();
  await store.update(user.id, { totp_pending: secret });
  return { secret, uri: otpauthUri(secret, user.email) };
}

/**
 * Confirms the new authenticator with its first code: it replaces any old one, trusted devices are forgotten and
 * ten recovery codes are made (shown once). A first-time setup also completes the sign-in (a new full session).
 */
export async function totpConfirm(store: AdminStore, token: string, codeIn: unknown, now: Date) {
  const { user, level } = await sessionOf(store, token, now);
  if (level === "code") throw new AdminError(400, "Sign in again.");
  if (!user.totp_pending) throw new AdminError(400, "Start the setup again.");
  const step = await verifyCode(user.totp_pending, codeIn, now);
  if (step === null) {
    throw (await wrongTry(store, user, now)) ??
      new AdminError(401, "That code isn't right. Check the phone's time and type the newest code.");
  }
  const recovery = newRecoveryCodes();
  await store.update(user.id, {
    totp_secret: user.totp_pending,
    totp_pending: null,
    totp_enabled_at: now.toISOString(),
    totp_last_step: step,
    recovery_hashes: await Promise.all(recovery.map((c) => hashToken(cleanRecovery(c)))),
    failed_count: 0,
    last_login_at: now.toISOString(),
  });
  await store.dropDevicesOf(user.id);
  if (level === "setup") {
    await store.dropSession(await hashToken(token));
    return { recovery, session: await newSession(store, user.id, now, "full"), hours: SESSION_HOURS };
  }
  return { recovery };
}

/** New recovery codes (the old ones stop working). */
export async function newRecovery(store: AdminStore, user: AdminUser) {
  const recovery = newRecoveryCodes();
  await store.update(user.id, { recovery_hashes: await Promise.all(recovery.map((c) => hashToken(cleanRecovery(c)))) });
  return { recovery };
}

/** Another admin lost their phone: their authenticator is cleared; they set it up at their next sign-in. */
export async function resetAuthenticator(store: AdminStore, me: AdminUser, id: string) {
  if (id === me.id) throw new AdminError(400, "Set up your own authenticator again from your security settings.");
  const target = await store.byId(id);
  if (!target) throw new AdminError(404, "No such admin.");
  await store.update(id, NO_TOTP);
  await store.dropSessionsOf(id);
  await store.dropDevicesOf(id);
  return adminView({ ...target, ...NO_TOTP });
}

/** Signs out every device of this admin (sessions and trusted devices) except this session. */
export async function signOutEverywhere(store: AdminStore, me: AdminUser, keepToken: string, now: Date) {
  await store.dropSessionsOf(me.id);
  await store.dropDevicesOf(me.id);
  if (TOKEN.test(keepToken)) {
    await store.saveSession(
      await hashToken(keepToken),
      me.id,
      new Date(now.getTime() + SESSION_HOURS * 3600e3).toISOString(),
      "full",
    );
  }
}

/** The signed-in admin for a fully signed-in session (password, then code). */
export async function sessionAdmin(store: AdminStore, token: string, now: Date): Promise<AdminUser> {
  const { user, level } = await sessionOf(store, token, now);
  if (level !== "full") throw new AdminError(401, "signed out");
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
  // Sign out other devices (and forget trusted ones), keep this one.
  await store.dropSessionsOf(me.id);
  await store.dropDevicesOf(me.id);
  if (TOKEN.test(keepToken)) {
    await store.saveSession(
      await hashToken(keepToken),
      me.id,
      new Date(now.getTime() + SESSION_HOURS * 3600e3).toISOString(),
      "full",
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
