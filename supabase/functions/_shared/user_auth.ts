// Flairbary accounts on the website: teachers, parents, Principals and Heads of Department.
// - Sign in with email or phone number and a password; 30-day sessions; 5 wrong passwords lock the account for
//   15 minutes, and too many failures from one network address are slowed down too.
// - Tuition teachers can sign up by themselves (free plan). A phone number that already belongs to someone on
//   Flairbary can't be claimed this way, because the website can't check who owns a phone.
// - Everyone else sets a password from a one-time link (7 days), made by an admin, the trial class page or the bot.
// - Someone already on Flairbary (for example through WhatsApp) who signs up again is sent to Sign in, where they
//   set their first password from a link: sent to the email we have for them, or by sending "login" to Flairbary on
//   WhatsApp from that number. The website can't tell who owns a phone, so one of those two always proves it.
// - Forgotten passwords are reset by email only (no WhatsApp cost), and only to a confirmed email address, so a
//   mistyped address can never receive someone else's reset link.

import { hashToken, newToken } from "./accounts.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import type { Repo } from "./repo.ts";
import { type Board, BOARDS } from "./types.ts";

export class AuthError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

/** Sends one email (Brevo). Undefined while email isn't set up. */
export type SendMail = (to: string, subject: string, html: string) => Promise<void>;

/**
 * password: choose (or change) a password; reset: a forgotten one (by email); confirm: an email address;
 * first: only for someone without a password yet (links in WhatsApp notices; once a password exists, they sign in).
 */
export type LinkPurpose = "password" | "reset" | "confirm" | "first";

export interface UserLogin {
  contact_id: string;
  email: string | null;
  phone: string | null;
  password_hash: string;
  failed_count: number;
  locked_until: string | null;
  last_login_at: string | null;
  email_confirmed_at?: string | null;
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
  /** `viewOnly`: an admin looking at the account (Admin page → Open as a user); nothing can be changed with it. */
  saveSession(tokenHash: string, contactId: string, expiresAt: string, viewOnly?: { admin_id: string }): Promise<void>;
  findSession(
    tokenHash: string,
  ): Promise<{ contact_id: string; expires_at: string; view_only?: boolean } | null>;
  dropSession(tokenHash: string): Promise<void>;
  dropSessionsOf(contactId: string): Promise<void>;
  saveLink(
    tokenHash: string,
    contactId: string,
    expiresAt: string,
    createdBy: string,
    purpose?: LinkPurpose,
    email?: string | null,
  ): Promise<void>;
  findLink(tokenHash: string): Promise<
    {
      contact_id: string;
      expires_at: string;
      used_at: string | null;
      purpose?: LinkPurpose | null;
      email?: string | null;
    } | null
  >;
  useLink(tokenHash: string, at: string): Promise<void>;
  countEvents(kind: string, keyHash: string, sinceIso: string): Promise<number>;
  addEvent(kind: string, keyHash: string): Promise<void>;
  /** Any contact with one of these WhatsApp ids (a real number, or "web:<number>" for website-only people). */
  contactByWaIds(waIds: string[]): Promise<{ id: string; wa_id: string; email?: string | null } | null>;
}

export const USER_SESSION_DAYS = 30;
export const LINK_DAYS = 7;
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
export const SIGNUPS_PER_HOUR = 5;
export const FAILS_PER_QUARTER_HOUR = 25;
export const RESET_MINUTES = 60;
export const FIRST_LINK_HOURS = 24;
export const CONFIRM_DAYS = 7;
export const MAILS_PER_HOUR = 3; // per person: reset, first-password and confirm emails
export const LOOKUPS_PER_HOUR = 20; // per network address: "is this number on Flairbary?" and "forgot password"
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
  return (await sessionOfUser(store, token, now)).contact_id;
}

/** The signed-in person, and whether it's an admin's view-only look at their account. */
export async function sessionOfUser(store: UserStore, token: string, now: Date) {
  if (!/^[0-9a-f]{48}$/.test(token)) throw new AuthError(401, "signin");
  const hash = await hashToken(token);
  const s = await store.findSession(hash);
  if (!s || new Date(s.expires_at) < now) {
    if (s) await store.dropSession(hash);
    throw new AuthError(401, "signin");
  }
  return { contact_id: s.contact_id, view_only: Boolean(s.view_only) };
}

/** A 30-minute view-only session for an admin to see someone's dashboard as they do. */
export async function viewOnlySession(store: UserStore, contactId: string, adminId: string, now: Date) {
  const token = newToken();
  await store.saveSession(await hashToken(token), contactId, new Date(now.getTime() + 30 * 60e3).toISOString(), {
    admin_id: adminId,
  });
  return token;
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

export async function changeEmail(
  store: UserStore,
  contactId: string,
  emailIn: unknown,
  mail?: { send?: SendMail; siteUrl: string; now: Date },
) {
  const login = await store.loginOf(contactId);
  if (!login) throw new AuthError(404, "No password is set yet.");
  const email = cleanEmail(emailIn, false);
  if (email && email !== login.email) {
    const other = await store.loginByEmail(email);
    if (other && other.contact_id !== contactId) throw new AuthError(409, "That email is used by another account.");
  }
  if (email === login.email) return { email, confirmed: Boolean(login.email_confirmed_at) };
  await store.updateLogin(contactId, { email, email_confirmed_at: null });
  let sent = false;
  if (email && mail) sent = await sendConfirm(store, contactId, mail.send, mail.siteUrl, mail.now).catch(() => false);
  return { email, confirmed: false, confirm_sent: sent };
}

// ---------- one-time links ----------

export async function newLoginLink(
  store: UserStore,
  contactId: string,
  createdBy: string,
  siteUrl: string,
  now: Date,
  days = LINK_DAYS,
  purpose: LinkPurpose = "password",
  email: string | null = null,
  next = "",
): Promise<{ link: string; expires_at: string }> {
  const token = newToken();
  const expires_at = new Date(now.getTime() + days * 864e5).toISOString();
  await store.saveLink(await hashToken(token), contactId, expires_at, createdBy, purpose, email);
  // next ("#/check/<id>"): the page of the website that opens once the password is set.
  const q = next.startsWith("#/") ? `?next=${encodeURIComponent(next)}` : "";
  return { link: `${siteUrl}/login.html${q}#${purpose === "confirm" ? "c" : "k"}=${token}`, expires_at };
}

/**
 * A page of the website for someone told about it on WhatsApp ("/check/<copy id>"): the page itself when they have a
 * password; otherwise a one-time link to choose one, which then opens the page.
 */
export async function dashboardLink(
  store: UserStore,
  contactId: string,
  route: string,
  siteUrl: string,
  now: Date,
): Promise<string> {
  // flairbary.in/go/... (cloudflare/golink.ts): plain addresses, as WhatsApp's link buttons need.
  if (await store.loginOf(contactId)) return `${siteUrl}/go${route}`;
  const token = newToken();
  const expires = new Date(now.getTime() + LINK_DAYS * 864e5).toISOString();
  await store.saveLink(await hashToken(token), contactId, expires, "whatsapp", "first", null);
  return `${siteUrl}/go/k/${token}${route}`;
}

/** A link meant for a first password, opened when there is one already: they sign in instead. */
const HAS_PASSWORD = () =>
  new AuthError(409, "You already have a password for Flairbary. Sign in with it.", { code: "has_password" });

async function openLink(store: UserStore, token: string, now: Date) {
  if (!/^[0-9a-f]{48}$/.test(token)) {
    throw new AuthError(400, "This link is not complete. Open it again from the message.");
  }
  const hash = await hashToken(token);
  const l = await store.findLink(hash);
  if (!l || l.used_at || new Date(l.expires_at) < now) {
    // A first-password link from a WhatsApp message, opened again once the password is set: they sign in instead.
    if (l && l.purpose === "first" && (await store.loginOf(l.contact_id))) throw HAS_PASSWORD();
    throw new AuthError(410, "This link has expired or was already used. Ask for a new one.");
  }
  return { hash, contact_id: l.contact_id, purpose: (l.purpose ?? "password") as LinkPurpose, email: l.email ?? null };
}

export async function linkInfo(store: UserStore, repo: Repo, token: string, now: Date) {
  const { contact_id, purpose } = await openLink(store, token, now);
  if (purpose === "confirm") throw new AuthError(400, "This link confirms an email address.");
  const contact = await repo.getContact(contact_id);
  const login = await store.loginOf(contact_id);
  if (purpose === "first" && login) throw HAS_PASSWORD();
  return {
    name: contact?.name ?? null,
    email: login?.email ?? null,
    phone: login?.phone ?? (contact ? phoneOfWaId(contact.wa_id) : null),
    has_password: Boolean(login),
    reset: purpose === "reset",
  };
}

export async function setPasswordFromLink(
  store: UserStore,
  repo: Repo,
  token: string,
  b: { password?: unknown; email?: unknown },
  now: Date,
) {
  const { hash, contact_id, purpose, email: linkEmail } = await openLink(store, token, now);
  if (purpose === "confirm") throw new AuthError(400, "This link confirms an email address.");
  const password = String(b.password ?? "");
  const problem = userPasswordProblem(password);
  if (problem) throw new AuthError(400, problem);
  const contact = await repo.getContact(contact_id);
  if (!contact) throw new AuthError(410, "This account no longer exists.");
  const existing = await store.loginOf(contact_id);
  if (purpose === "reset" && !existing) throw new AuthError(410, "This account has no password to reset.");
  if (purpose === "first" && existing) throw HAS_PASSWORD();
  const email = b.email === undefined || purpose === "reset"
    ? existing?.email ?? linkEmail ?? null
    : cleanEmail(b.email, false);
  if (email) {
    const other = await store.loginByEmail(email);
    if (other && other.contact_id !== contact_id) throw new AuthError(409, "That email is used by another account.");
  }
  let phone = existing?.phone ?? phoneOfWaId(contact.wa_id);
  if (phone) {
    const other = await store.loginByPhone(phone);
    if (other && other.contact_id !== contact_id) phone = null; // the same number on two records: sign in by email
  }
  // The link came to this address, so opening it confirms the address.
  const confirmed = email && linkEmail && email === linkEmail
    ? now.toISOString()
    : email && existing?.email === email
    ? existing.email_confirmed_at ?? null
    : null;
  await store.saveLogin({ contact_id, email, phone, password_hash: await hashPassword(password) });
  await store.useLink(hash, now.toISOString());
  await store.dropSessionsOf(contact_id);
  await store.updateLogin(contact_id, {
    failed_count: 0,
    locked_until: null,
    last_login_at: now.toISOString(),
    email_confirmed_at: confirmed,
  });
  return { ...(await newSession(store, contact_id, now)), has_phone: Boolean(phone) };
}

// ---------- emails: confirming an address, first password, forgotten password ----------

/** "a•••@gmail.com" */
export function maskEmail(e: string): string {
  const [user, domain] = e.split("@");
  return `${user.slice(0, 1)}•••${user.length > 4 ? user.slice(-1) : ""}@${domain}`;
}

function mailHtml(title: string, lines: string[], button: string, url: string, after: string) {
  const esc = (x: string) =>
    x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return `<!doctype html><html><body style="margin:0;background:#eef7f8;font-family:Arial,Helvetica,sans-serif;color:#0b2f3a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:14px;border:1px solid #cfe6ea">
<tr><td style="background:#08313f;border-radius:14px 14px 0 0;padding:18px 24px;color:#fff;font-size:20px;font-weight:bold">Flairbary</td></tr>
<tr><td style="padding:24px"><h1 style="font-size:21px;margin:0 0 12px">${esc(title)}</h1>
${lines.map((l) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px">${esc(l)}</p>`).join("")}
<p style="margin:20px 0"><a href="${
    esc(url)
  }" style="background:#0b7c8c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold;display:inline-block">${
    esc(button)
  }</a></p>
<p style="font-size:13px;color:#5b7480;line-height:1.5;margin:0">${esc(after)}</p></td></tr>
<tr><td style="padding:0 24px 20px;font-size:12px;color:#7d939c">Flairbary Industries Pvt. Ltd. · help@flairbary.in</td></tr>
</table></td></tr></table></body></html>`;
}

async function underMailLimit(store: UserStore, contactId: string, now: Date) {
  const key = await hashToken(`mail:${contactId}`);
  const since = new Date(now.getTime() - 3600e3).toISOString();
  if ((await store.countEvents("mail", key, since)) >= MAILS_PER_HOUR) return false;
  await store.addEvent("mail", key);
  return true;
}

/** Sends a link that confirms the account's email address. Returns false when it wasn't sent. */
export async function sendConfirm(
  store: UserStore,
  contactId: string,
  send: SendMail | undefined,
  siteUrl: string,
  now: Date,
): Promise<boolean> {
  const login = await store.loginOf(contactId);
  if (!send || !login?.email || login.email_confirmed_at) return false;
  if (!(await underMailLimit(store, contactId, now))) return false;
  const { link } = await newLoginLink(store, contactId, "confirm", siteUrl, now, CONFIRM_DAYS, "confirm", login.email);
  await send(
    login.email,
    "Confirm your email for Flairbary",
    mailHtml(
      "Confirm your email",
      [
        "Please confirm that this is your email address for Flairbary.",
        "If you ever forget your password, we send the link to reset it here.",
      ],
      "Confirm my email",
      link,
      `This link works for ${CONFIRM_DAYS} days. If you didn't create a Flairbary account, ignore this email.`,
    ),
  );
  return true;
}

export async function confirmEmail(store: UserStore, token: string, now: Date) {
  const { hash, contact_id, purpose, email } = await openLink(store, token, now);
  if (purpose !== "confirm") throw new AuthError(400, "This link is not for confirming an email.");
  const login = await store.loginOf(contact_id);
  if (!login || !email || login.email !== email) {
    throw new AuthError(410, "This account now uses another email. Confirm that one from Settings.");
  }
  await store.updateLogin(contact_id, { email_confirmed_at: now.toISOString() });
  await store.useLink(hash, now.toISOString());
  return { email };
}

/**
 * Sign-up with a number already on Flairbary: says whether the person already has a password, or needs to set
 * their first one (and how they can prove the number is theirs).
 */
export async function alreadyOnFlairbary(store: UserStore, phone: string): Promise<AuthError | null> {
  if (await store.loginByPhone(phone)) {
    return new AuthError(409, "You already have a Flairbary account with this number. Sign in instead.", {
      code: "has_password",
      phone,
    });
  }
  const c = await store.contactByWaIds([phone, `web:${phone}`]);
  if (c) {
    return new AuthError(
      409,
      "You already use Flairbary with this number. Sign in instead: the first time, you set your password.",
      { code: "first_time", phone },
    );
  }
  return null;
}

async function firstTimeContact(store: UserStore, b: { phone?: unknown }, ip: string, now: Date) {
  if (await limited(store, "lookup", ip, LOOKUPS_PER_HOUR, 60, now)) {
    throw new AuthError(429, "Too many tries. Please wait an hour and try again.");
  }
  await note(store, "lookup", ip);
  const phone = cleanUserPhone(b.phone)!;
  if (await store.loginByPhone(phone)) {
    throw new AuthError(409, "This number already has a password. Sign in, or use “Forgot password”.", {
      code: "has_password",
    });
  }
  const c = await store.contactByWaIds([phone, `web:${phone}`]);
  if (!c) {
    throw new AuthError(404, "This number isn't on Flairbary yet. Create an account instead.", { code: "unknown" });
  }
  const login = await store.loginOf(c.id);
  return { phone, contact: c, email: login?.email ?? c.email ?? null };
}

/** First time on the website: how this number can get a link to set its password. */
export async function firstTimeStart(
  store: UserStore,
  b: { phone?: unknown },
  ip: string,
  now: Date,
  canMail: boolean,
) {
  const { contact, email } = await firstTimeContact(store, b, ip, now);
  return {
    email_hint: email && canMail ? maskEmail(email) : null,
    whatsapp: !contact.wa_id.startsWith("web:"),
  };
}

/** Sends the first-password link to the email we already have for this number. */
export async function firstTimeEmail(
  store: UserStore,
  b: { phone?: unknown },
  ip: string,
  now: Date,
  send: SendMail | undefined,
  siteUrl: string,
) {
  const { contact, email } = await firstTimeContact(store, b, ip, now);
  if (!send) throw new AuthError(503, "Email isn't working yet. Use WhatsApp, or write to help@flairbary.in.");
  if (!email) throw new AuthError(400, "We don't have an email for this number. Use WhatsApp instead.");
  if (!(await underMailLimit(store, contact.id, now))) {
    throw new AuthError(429, "We've just sent a link. Check your inbox and spam folder, or try again in an hour.");
  }
  const { link } = await newLoginLink(
    store,
    contact.id,
    "first_time",
    siteUrl,
    now,
    FIRST_LINK_HOURS / 24,
    "password",
    email,
  );
  await send(
    email,
    "Set your Flairbary password",
    mailHtml(
      "Set your password",
      [
        "You asked to sign in to flairbary.in for the first time.",
        "Set a password and you can sign in with your mobile number or this email from now on.",
      ],
      "Set my password",
      link,
      `This link works for ${FIRST_LINK_HOURS} hours and only once. If you didn't ask for it, ignore this email.`,
    ),
  );
  return { sent_to: maskEmail(email) };
}

/**
 * Forgot password: sends a reset link (1 hour, once) to the account's confirmed email. The answer is the same whether
 * or not the address has an account, so this can't be used to find out who uses Flairbary.
 */
export async function forgotPassword(
  store: UserStore,
  b: { email?: unknown },
  ip: string,
  now: Date,
  send: SendMail | undefined,
  siteUrl: string,
) {
  if (!send) {
    throw new AuthError(503, "Password recovery by email isn't switched on yet. Write to help@flairbary.in.");
  }
  if (await limited(store, "lookup", ip, LOOKUPS_PER_HOUR, 60, now)) {
    throw new AuthError(429, "Too many tries. Please wait an hour and try again.");
  }
  await note(store, "lookup", ip);
  const email = cleanEmail(b.email)!;
  const answer = {
    ok: true,
    message:
      "If this email belongs to a Flairbary account and has been confirmed, we've sent a link to reset the password. It works for 1 hour. Check your spam folder too.",
  };
  const login = await store.loginByEmail(email);
  if (!login || !login.email_confirmed_at) return answer;
  if (!(await underMailLimit(store, login.contact_id, now))) return answer;
  const { link } = await newLoginLink(
    store,
    login.contact_id,
    "forgot",
    siteUrl,
    now,
    RESET_MINUTES / 1440,
    "reset",
    email,
  );
  await send(
    email,
    "Reset your Flairbary password",
    mailHtml(
      "Reset your password",
      ["Someone asked to reset the password of your Flairbary account.", "If it was you, choose a new password here."],
      "Choose a new password",
      link,
      `This link works for ${RESET_MINUTES} minutes and only once. If you didn't ask, ignore this email: your password stays the same.`,
    ),
  );
  return answer;
}

// ---------- teachers sign up by themselves ----------

export async function signUpTeacher(
  store: UserStore,
  repo: Repo,
  b: Record<string, unknown>,
  ip: string,
  now: Date,
  mail?: { send?: SendMail; siteUrl: string },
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
  const exists = await alreadyOnFlairbary(store, phone);
  if (exists) throw exists;
  if (await store.loginByEmail(email)) {
    throw new AuthError(409, "This email already has a Flairbary account. Sign in instead.", { code: "email_taken" });
  }
  await note(store, "signup", ip);

  // Website-only contact until the same number writes to Flairbary on WhatsApp (repo.getOrCreateContact).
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
  if (mail) await sendConfirm(store, contact.id, mail.send, mail.siteUrl, now).catch(() => false);
  return await newSession(store, contact.id, now);
}
