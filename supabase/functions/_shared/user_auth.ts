// Flairbary accounts on the website: teachers, parents, Principals and Heads of Department.
// - Sign in with email or phone number and a password; 30-day sessions; 5 wrong passwords lock the account for
//   15 minutes, and too many failures from one network address are slowed down too.
// - Tuition teachers can sign up by themselves (free plan). A phone number that already belongs to someone on
//   Flairbary can't be claimed this way, because the website can't check who owns a phone.
// - Everyone else sets a password from a one-time link (7 days), made by an admin, the trial class page or the bot.

import { hashToken, newToken } from "./accounts.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import type { Repo } from "./repo.ts";
import { type Board, BOARDS } from "./types.ts";

export class AuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface UserLogin {
  contact_id: string;
  email: string | null;
  phone: string | null;
  password_hash: string;
  failed_count: number;
  locked_until: string | null;
  last_login_at: string | null;
}

export interface UserStore {
  loginByEmail(email: string): Promise<UserLogin | null>;
  loginByPhone(phone: string): Promise<UserLogin | null>;
  loginOf(contactId: string): Promise<UserLogin | null>;
  /** Creates or replaces the login of a contact. */
  saveLogin(
    l: { contact_id: string; email: string | null; phone: string | null; password_hash: string },
  ): Promise<void>;
  updateLogin(contactId: string, patch: Partial<UserLogin>): Promise<void>;
  saveSession(tokenHash: string, contactId: string, expiresAt: string): Promise<void>;
  findSession(tokenHash: string): Promise<{ contact_id: string; expires_at: string } | null>;
  dropSession(tokenHash: string): Promise<void>;
  dropSessionsOf(contactId: string): Promise<void>;
  saveLink(tokenHash: string, contactId: string, expiresAt: string, createdBy: string): Promise<void>;
  findLink(tokenHash: string): Promise<{ contact_id: string; expires_at: string; used_at: string | null } | null>;
  useLink(tokenHash: string, at: string): Promise<void>;
  countEvents(kind: string, keyHash: string, sinceIso: string): Promise<number>;
  addEvent(kind: string, keyHash: string): Promise<void>;
  /** Any contact with one of these WhatsApp ids (a real number, or "web:<number>" for website-only people). */
  contactByWaIds(waIds: string[]): Promise<{ id: string } | null>;
}

export const USER_SESSION_DAYS = 30;
export const LINK_DAYS = 7;
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
export const SIGNUPS_PER_HOUR = 5;
export const FAILS_PER_QUARTER_HOUR = 25;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_HASH = "pbkdf2$150000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export function cleanEmail(v: unknown, required = true): string | null {
  const e = String(v ?? "").trim().toLowerCase();
  if (!e && !required) return null;
  if (!EMAIL.test(e) || e.length > 120) throw new AuthError(400, "Enter a valid email address.");
  return e;
}

/** Indian mobile numbers as 91XXXXXXXXXX; other numbers with their country code. */
export function cleanUserPhone(v: unknown, required = true): string | null {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d && !required) return null;
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.slice(2))) return d;
  if (d.length >= 11 && d.length <= 15 && !d.startsWith("91")) return d;
  throw new AuthError(400, "Enter a valid mobile number.");
}

/** The phone number behind a WhatsApp id ("919820543299" or "web:919820543299"), if it is one. */
export function phoneOfWaId(waId: string): string | null {
  const d = waId.replace(/^web:/, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

export function userPasswordProblem(p: string): string | null {
  if (p.length < 8) return "Use at least 8 characters.";
  if (p.length > 200) return "That password is too long.";
  if (/^(.)\1+$/.test(p) || /^(12345678\d*|0123456789|password\d*|qwerty\w*|flairbary\d*)$/i.test(p)) {
    return "Choose a less common password.";
  }
  return null;
}

function str(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
}

async function newSession(store: UserStore, contactId: string, now: Date) {
  const token = newToken();
  const expires_at = new Date(now.getTime() + USER_SESSION_DAYS * 864e5).toISOString();
  await store.saveSession(await hashToken(token), contactId, expires_at);
  return { token, expires_at };
}

async function limited(store: UserStore, kind: string, ip: string, max: number, minutes: number, now: Date) {
  if (!ip) return false;
  const since = new Date(now.getTime() - minutes * 60_000).toISOString();
  return (await store.countEvents(kind, await hashToken(`${kind}:${ip}`), since)) >= max;
}

async function note(store: UserStore, kind: string, ip: string) {
  if (ip) await store.addEvent(kind, await hashToken(`${kind}:${ip}`));
}

// ---------- signing in ----------

export async function signIn(
  store: UserStore,
  b: { id?: unknown; password?: unknown },
  ip: string,
  now: Date,
): Promise<{ token: string; expires_at: string }> {
  const id = String(b.id ?? "").trim();
  const password = String(b.password ?? "");
  if (!id || !password) throw new AuthError(400, "Enter your email or mobile number, and your password.");
  if (await limited(store, "signin_fail", ip, FAILS_PER_QUARTER_HOUR, 15, now)) {
    throw new AuthError(429, "Too many tries. Please wait 15 minutes and try again.");
  }
  let login: UserLogin | null = null;
  try {
    login = id.includes("@")
      ? await store.loginByEmail(cleanEmail(id)!)
      : await store.loginByPhone(cleanUserPhone(id)!);
  } catch {
    login = null;
  }
  const wrong = new AuthError(401, "That email or mobile number and password don't match.");
  if (!login) {
    await verifyPassword(password, DUMMY_HASH); // same time as a real check
    await note(store, "signin_fail", ip);
    throw wrong;
  }
  if (login.locked_until && new Date(login.locked_until) > now) {
    throw new AuthError(429, `Too many wrong passwords. Try again after ${LOCK_MINUTES} minutes.`);
  }
  if (!(await verifyPassword(password, login.password_hash))) {
    const failed = login.failed_count + 1;
    await store.updateLogin(login.contact_id, {
      failed_count: failed >= MAX_TRIES ? 0 : failed,
      locked_until: failed >= MAX_TRIES ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() : null,
    });
    await note(store, "signin_fail", ip);
    throw wrong;
  }
  await store.updateLogin(login.contact_id, { failed_count: 0, locked_until: null, last_login_at: now.toISOString() });
  return await newSession(store, login.contact_id, now);
}

export async function sessionContact(store: UserStore, token: string, now: Date): Promise<string> {
  if (!/^[0-9a-f]{48}$/.test(token)) throw new AuthError(401, "signin");
  const hash = await hashToken(token);
  const s = await store.findSession(hash);
  if (!s || new Date(s.expires_at) < now) {
    if (s) await store.dropSession(hash);
    throw new AuthError(401, "signin");
  }
  return s.contact_id;
}

export async function signOut(store: UserStore, token: string, everywhere: boolean, contactId: string) {
  if (everywhere) await store.dropSessionsOf(contactId);
  else if (/^[0-9a-f]{48}$/.test(token)) await store.dropSession(await hashToken(token));
}

export async function changePassword(store: UserStore, contactId: string, b: { old?: unknown; password?: unknown }) {
  const login = await store.loginOf(contactId);
  if (!login) throw new AuthError(404, "No password is set yet.");
  if (!(await verifyPassword(String(b.old ?? ""), login.password_hash))) {
    throw new AuthError(400, "Your current password is not right.");
  }
  const password = String(b.password ?? "");
  const problem = userPasswordProblem(password);
  if (problem) throw new AuthError(400, problem);
  await store.updateLogin(contactId, { password_hash: await hashPassword(password) });
  return { ok: true };
}

export async function changeEmail(store: UserStore, contactId: string, emailIn: unknown) {
  const login = await store.loginOf(contactId);
  if (!login) throw new AuthError(404, "No password is set yet.");
  const email = cleanEmail(emailIn, false);
  if (email && email !== login.email) {
    const other = await store.loginByEmail(email);
    if (other && other.contact_id !== contactId) throw new AuthError(409, "That email is used by another account.");
  }
  await store.updateLogin(contactId, { email });
  return { email };
}

// ---------- one-time links to set a password ----------

export async function newLoginLink(
  store: UserStore,
  contactId: string,
  createdBy: string,
  siteUrl: string,
  now: Date,
  days = LINK_DAYS,
): Promise<{ link: string; expires_at: string }> {
  const token = newToken();
  const expires_at = new Date(now.getTime() + days * 864e5).toISOString();
  await store.saveLink(await hashToken(token), contactId, expires_at, createdBy);
  return { link: `${siteUrl}/login.html#k=${token}`, expires_at };
}

async function openLink(store: UserStore, token: string, now: Date) {
  if (!/^[0-9a-f]{48}$/.test(token)) {
    throw new AuthError(400, "This link is not complete. Open it again from the message.");
  }
  const hash = await hashToken(token);
  const l = await store.findLink(hash);
  if (!l || l.used_at || new Date(l.expires_at) < now) {
    throw new AuthError(410, "This link has expired or was already used. Ask for a new one.");
  }
  return { hash, contact_id: l.contact_id };
}

export async function linkInfo(store: UserStore, repo: Repo, token: string, now: Date) {
  const { contact_id } = await openLink(store, token, now);
  const contact = await repo.getContact(contact_id);
  const login = await store.loginOf(contact_id);
  return {
    name: contact?.name ?? null,
    email: login?.email ?? null,
    phone: login?.phone ?? (contact ? phoneOfWaId(contact.wa_id) : null),
    has_password: Boolean(login),
  };
}

export async function setPasswordFromLink(
  store: UserStore,
  repo: Repo,
  token: string,
  b: { password?: unknown; email?: unknown },
  now: Date,
) {
  const { hash, contact_id } = await openLink(store, token, now);
  const password = String(b.password ?? "");
  const problem = userPasswordProblem(password);
  if (problem) throw new AuthError(400, problem);
  const contact = await repo.getContact(contact_id);
  if (!contact) throw new AuthError(410, "This account no longer exists.");
  const existing = await store.loginOf(contact_id);
  const email = b.email === undefined ? existing?.email ?? null : cleanEmail(b.email, false);
  if (email) {
    const other = await store.loginByEmail(email);
    if (other && other.contact_id !== contact_id) throw new AuthError(409, "That email is used by another account.");
  }
  let phone = existing?.phone ?? phoneOfWaId(contact.wa_id);
  if (phone) {
    const other = await store.loginByPhone(phone);
    if (other && other.contact_id !== contact_id) phone = null; // the same number on two records: sign in by email
  }
  await store.saveLogin({ contact_id, email, phone, password_hash: await hashPassword(password) });
  await store.useLink(hash, now.toISOString());
  await store.dropSessionsOf(contact_id);
  await store.updateLogin(contact_id, { failed_count: 0, locked_until: null, last_login_at: now.toISOString() });
  return { ...(await newSession(store, contact_id, now)), has_phone: Boolean(phone) };
}

// ---------- teachers sign up by themselves ----------

export async function signUpTeacher(
  store: UserStore,
  repo: Repo,
  b: Record<string, unknown>,
  ip: string,
  now: Date,
) {
  const name = str(b.name, 60);
  const className = str(b.class_name, 60);
  if (!name) throw new AuthError(400, "Enter your name.");
  if (!className) throw new AuthError(400, "Enter your class name, for example “Sharma Tutorials”.");
  const phone = cleanUserPhone(b.phone)!;
  const email = cleanEmail(b.email)!;
  const password = String(b.password ?? "");
  const problem = userPasswordProblem(password);
  if (problem) throw new AuthError(400, problem);
  if (b.agree !== true) throw new AuthError(400, "Please accept the Terms and the Privacy Policy.");
  const board = BOARDS.includes(String(b.board) as Board) ? String(b.board) as Board : null;
  const standards = (Array.isArray(b.standards) ? b.standards : [b.standard])
    .map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 5 && n <= 12);
  const uniqueStd = [...new Set(standards)].sort((x, y) => x - y).slice(0, 8);

  if (await limited(store, "signup", ip, SIGNUPS_PER_HOUR, 60, now)) {
    throw new AuthError(429, "Too many new accounts from this network. Please try again in an hour.");
  }
  if (await store.loginByEmail(email)) {
    throw new AuthError(409, "This email already has a Flairbary account. Sign in instead.");
  }
  if ((await store.loginByPhone(phone)) || (await store.contactByWaIds([phone, `web:${phone}`]))) {
    throw new AuthError(
      409,
      "This mobile number is already on Flairbary. Ask us for a sign-in link (help@flairbary.in), or sign in if you have set a password.",
    );
  }
  await note(store, "signup", ip);

  // Website-only contact: "web:" ids are never messaged on WhatsApp.
  const contact = await repo.getOrCreateContact(`web:${phone}`, name);
  await repo.updateContact(contact.id, { name, role: "teacher", state: "t_ready", state_data: {} });
  await repo.createTeacher(contact.id, {
    display_name: className,
    town: str(b.town, 60),
    boards: board ? [board] : [],
    standards: uniqueStd,
    plan: "free",
  });
  await store.saveLogin({ contact_id: contact.id, email, phone, password_hash: await hashPassword(password) });
  await store.updateLogin(contact.id, { last_login_at: now.toISOString() });
  return await newSession(store, contact.id, now);
}
