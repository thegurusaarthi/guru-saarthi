// 17 Dec (second round): first password for people already on Flairbary, one account for the website and WhatsApp,
// password recovery by email, and staff access for schools and classes (₹49 a year, 2 subjects).

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import { handleMessage } from "../supabase/functions/_shared/conversation.ts";
import { activateSeats } from "../supabase/functions/_shared/staff.ts";
import type { InMsg, OutMsg } from "../supabase/functions/_shared/types.ts";
import { AuthError } from "../supabase/functions/_shared/user_auth.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryParents } from "./memory_parents.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryStaff } from "./memory_staff.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";

const NOW = new Date("2026-12-17T10:00:00Z");
const assertRejects = (fn: () => Promise<unknown>) => rejects(fn, AuthError) as Promise<void>;
const errOf = (p: Promise<unknown>) => p.then(() => null, (e) => e as AuthError);

function setup() {
  const clock = { now: NOW };
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const scans = new MemoryScans(repo, () => clock.now);
  const trials = new MemTrials(repo, scans, () => clock.now);
  const users = new MemoryUsers(repo, () => clock.now);
  const staff = new MemoryStaff(repo, () => clock.now);
  const mails: { to: string; subject: string; link: string }[] = [];
  const sendMail = async (to: string, subject: string, html: string) => {
    mails.push({ to, subject, link: html.match(/href="([^"]+login\.html#[kc]=[0-9a-f]+)"/)?.[1] ?? "" });
  };
  let mailOn = true;
  const d = (ip = "1.2.3.4"): AccountDeps => ({
    repo,
    accounts,
    scans,
    trials,
    users,
    parents: new MemoryParents(repo, () => clock.now),
    practice: new MemoryPractice(repo),
    staff,
    sendMail: mailOn ? sendMail : undefined,
    ip,
    now: clock.now,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
  });
  return { repo, accounts, users, staff, mails, d, clock, mailOff: () => (mailOn = false) };
}

const TEACHER = {
  name: "Asha Patil",
  class_name: "Patil Classes",
  phone: "9820011111",
  email: "asha@example.com",
  password: "chalk and board",
  agree: true,
  board: "STATE",
  standards: [8, 9],
};
const tokenOf = (link: string) => link.split("=")[1];

Deno.test("someone already on WhatsApp is sent to sign in and sets their first password", async () => {
  const { repo, users, mails, d } = setup();
  // A parent who uses Flairbary on WhatsApp.
  const c = await repo.getOrCreateContact("919820022222", "Meera");
  await repo.updateContact(c.id, { role: "parent", state: "p_ready" });
  await repo.getOrCreateParent(c.id);

  const PARENT = {
    name: "Meera",
    phone: "9820022222",
    email: "meera@example.com",
    password: "mango season",
    agree: true,
    child: { child_name: "Riya", standard: 8, board: "STATE", medium: "English", school_name: "Vidya Mandir" },
  };
  let e = await errOf(accountAction("signup_parent", PARENT, d()));
  assertEquals([e?.status, e?.extra?.code], [409, "first_time"]);
  e = await errOf(accountAction("signup", { ...TEACHER, phone: "9820022222" }, d()));
  assertEquals(e?.extra?.code, "first_time");
  assertEquals(repo.contacts.size, 1); // no second account

  // No email on file: WhatsApp is the way to prove the number.
  let ft = await accountAction("first_time", { phone: "9820022222" }, d()) as {
    email_hint: string | null;
    whatsapp: boolean;
  };
  assertEquals(ft, { email_hint: null, whatsapp: true });
  await assertRejects(() => accountAction("first_time_email", { phone: "9820022222" }, d()));

  // With an email on file: a link to it.
  users.contactEmails.set(c.id, "meera@example.com");
  ft = await accountAction("first_time", { phone: "9820022222" }, d()) as typeof ft;
  assertEquals(ft.email_hint, "m•••a@example.com");
  const sent = await accountAction("first_time_email", { phone: "9820022222" }, d()) as { sent_to: string };
  assertEquals(sent.sent_to, "m•••a@example.com");
  assertEquals(mails.at(-1)!.to, "meera@example.com");
  const info = await accountAction("link_info", { k: tokenOf(mails.at(-1)!.link) }, d()) as { has_password: boolean };
  assertEquals(info.has_password, false);
  await accountAction("link_set", { k: tokenOf(mails.at(-1)!.link), password: "mango season" }, d());
  // The email was proven by the link: it is confirmed, and signing in by phone works.
  assert((await users.loginOf(c.id))!.email_confirmed_at);
  await accountAction("signin", { id: "9820022222", password: "mango season" }, d());
  // Now signing up again says "you have a password".
  e = await errOf(accountAction("signup_parent", PARENT, d()));
  assertEquals(e?.extra?.code, "has_password");
  // Unknown numbers are told to create an account.
  e = await errOf(accountAction("first_time", { phone: "9820099999" }, d()));
  assertEquals(e?.extra?.code, "unknown");
});

Deno.test("signing up on the website and then writing on WhatsApp is one account", async () => {
  const { repo, d } = setup();
  await accountAction("signup", TEACHER, d());
  const web = [...repo.contacts.values()][0];
  assertEquals(web.wa_id, "web:919820011111");
  const media = new MemoryMedia();
  const out: OutMsg[] = await handleMessage(
    { from: "919820011111", id: "m1", type: "text", text: "help" } as InMsg,
    { repo, media, accounts: new MemoryAccounts(repo), businessNumber: "1555", now: () => NOW },
  );
  assertEquals(repo.contacts.size, 1);
  assertEquals((await repo.getContact(web.id))!.wa_id, "919820011111");
  assert(out.length > 0);
  // Signing in on the website still works with the same number.
  await accountAction("signin", { id: "9820011111", password: TEACHER.password }, d());
});

Deno.test("forgotten passwords are reset by email, only to a confirmed address", async () => {
  const { users, mails, d, mailOff } = setup();
  const s = await accountAction("signup", TEACHER, d()) as { token: string };
  // Sign-up sends a link to confirm the email.
  assertEquals([mails.length, mails[0].subject], [1, "Confirm your email for Flairbary"]);
  assert(mails[0].link.includes("#c="));

  // Not confirmed yet: the same answer, but no email goes out.
  const a = await accountAction("forgot", { email: TEACHER.email }, d()) as { ok: boolean };
  assert(a.ok);
  assertEquals(mails.length, 1);
  // Unknown addresses get the same answer.
  assertEquals(await accountAction("forgot", { email: "nobody@example.com" }, d()), a);

  await accountAction("confirm_email", { c: tokenOf(mails[0].link) }, d());
  const me = await accountAction("me", { s: s.token }, d()) as { email_confirmed: boolean };
  assert(me.email_confirmed);

  await accountAction("forgot", { email: TEACHER.email }, d());
  assertEquals(mails.length, 2);
  assert(mails[1].subject.startsWith("Reset"));
  const k = tokenOf(mails[1].link);
  const info = await accountAction("link_info", { k }, d()) as { reset: boolean };
  assert(info.reset);
  await accountAction("link_set", { k, password: "new long password" }, d());
  // The old session ended, the old password no longer works, the link can't be used again.
  await assertRejects(() => accountAction("me", { s: s.token }, d()));
  await assertRejects(() => accountAction("signin", { id: TEACHER.email, password: TEACHER.password }, d()));
  await accountAction("signin", { id: TEACHER.email, password: "new long password" }, d());
  await assertRejects(() => accountAction("link_set", { k, password: "another long one" }, d()));

  // Changing the email needs confirming again.
  const s2 = await accountAction("signin", { id: TEACHER.email, password: "new long password" }, d()) as {
    token: string;
  };
  await accountAction("email_change", { s: s2.token, email: "asha.patil@example.com" }, d());
  const contactId = [...users.logins.keys()][0];
  assertEquals((await users.loginOf(contactId))!.email_confirmed_at, null);
  assertEquals(mails.at(-1)!.to, "asha.patil@example.com");

  // Without email set up, recovery says so plainly.
  mailOff();
  const e = await errOf(accountAction("forgot", { email: TEACHER.email }, d()));
  assertEquals(e?.status, 503);
});

Deno.test("tuition class staff: ₹49 a year each, 2 subjects, changes by ticket", async () => {
  const { repo, users, staff, d } = setup();
  const s = await accountAction("signup", TEACHER, d()) as { token: string };
  const owner = (a: string, b: Record<string, unknown> = {}) => accountAction(a, { ...b, s: s.token }, d());
  const ownerTeacher = [...repo.teachers.values()][0];
  // A paper of each subject in the class.
  const pm = await repo.createPaper(ownerTeacher.id, { subject: "maths" });
  const ps = await repo.createPaper(ownerTeacher.id, { subject: "science" });
  await repo.createPaper(ownerTeacher.id, { subject: "english" });

  const added = await owner("t_staff_add", { name: "Ravi Kale", phone: "9820033333" }) as {
    teacher_id: string;
    link: string;
  };
  assert(added.link.includes("login.html#k="));
  await assertRejects(() => owner("t_staff_add", { name: "Ravi", phone: "9820033333" })); // already added
  let list = await owner("t_staff") as { staff: { name: string; active: boolean }[]; price_rupees: number };
  assertEquals([list.staff.length, list.staff[0].name, list.staff[0].active, list.price_rupees], [
    1,
    "Ravi Kale",
    false,
    49,
  ]);

  // The staff member sets a password from the link; nothing works until access is paid for.
  const st = await accountAction("link_set", { k: tokenOf(added.link), password: "red pen green pen" }, d()) as {
    token: string;
  };
  const staffCall = (a: string, b: Record<string, unknown> = {}) => accountAction(a, { ...b, s: st.token }, d());
  const home = await staffCall("t_home") as { staff_gate?: boolean; class: { class_name: string } };
  assertEquals([home.staff_gate, home.class.class_name], [true, "Patil Classes"]);
  assertEquals((await errOf(staffCall("info")))?.extra?.code, "staff_access");

  // The owner asks us to switch it on (a ticket); we do after payment.
  const req = await owner("t_staff_request", { teacher_ids: [added.teacher_id] }) as { rupees: number };
  assertEquals(req.rupees, 49);
  assertEquals(staff.tickets.map((t) => t.kind), ["staff_access"]);
  const act = await activateSeats(staff, { owner_teacher_id: ownerTeacher.id }, [added.teacher_id], NOW);
  assertEquals(act[0].paid_until, "2027-12-17");

  // Before choosing subjects, no paper is theirs; then 2 subjects, kept for the paid year.
  let info = await staffCall("info") as { papers: { id: string }[] };
  assertEquals(info.papers.length, 0);
  await assertRejects(() => staffCall("staff_subjects", { subjects: ["maths", "science", "english"] }));
  await staffCall("staff_subjects", { subjects: ["maths"] });
  await staffCall("staff_subjects", { subjects: ["maths", "science"] }); // filling the second place is fine
  const locked = await errOf(staffCall("staff_subjects", { subjects: ["maths", "english"] }));
  assertEquals(locked?.extra?.code, "subjects_locked");
  info = await staffCall("info") as typeof info;
  assertEquals(info.papers.map((p) => p.id).sort(), [pm.id, ps.id].sort());

  // Papers in other subjects can't be added; their own subjects can.
  await assertRejects(() => staffCall("paper_new", { subject: "english", question_pages: 1 }));
  const np = await staffCall("paper_new", { subject: "maths", question_pages: 1 }) as { paper_id: string };
  assertEquals((await repo.getPaper(np.paper_id))!.teacher_id, ownerTeacher.id); // the class's paper
  await assertRejects(() => staffCall("t_class_save", { class_name: "Mine now" }));
  await assertRejects(() => staffCall("t_staff"));

  // Wrong subjects: a ticket for us.
  await staffCall("staff_ticket", { subjects: ["maths", "english"], note: "I teach English, not Science" });
  await assertRejects(() => staffCall("staff_ticket", { subjects: ["maths", "english"] })); // one open at a time
  const me = await staffCall("me") as { teacher: { staff: { open_ticket: boolean; subjects: string[] } } };
  assertEquals([me.teacher.staff.open_ticket, me.teacher.staff.subjects], [true, ["maths", "science"]]);

  // The owner sees them active; removing them ends their access.
  list = await owner("t_staff") as typeof list;
  assertEquals(list.staff[0].active, true);
  await owner("t_staff_remove", { teacher_id: added.teacher_id });
  await assertRejects(() => staffCall("t_home"));
  void users;
});

Deno.test("school staff: Principal adds staff, access per year, WhatsApp asks for the 2 subjects", async () => {
  const { repo, accounts, staff, d } = setup();
  const pc = await repo.getOrCreateContact("919820044444", "Principal");
  const inst = accounts.addInstitution("school", "Sunrise School", pc.id);
  accounts.addDivision(inst.id, "8", "A");
  // Principal on the website.
  const link = await (await import("../supabase/functions/_shared/user_auth.ts")).newLoginLink(
    d().users,
    pc.id,
    "test",
    "https://flairbary.in",
    NOW,
  );
  const ps = await accountAction("link_set", { k: tokenOf(link.link), password: "principal pass" }, d()) as {
    token: string;
  };
  const p = (a: string, b: Record<string, unknown> = {}) => accountAction(a, { ...b, s: ps.token }, d());
  const added = await p("i_staff_add", { name: "Neha Shah", phone: "9820055555" }) as { teacher_id: string };
  let view = await p("i_staff") as { staff: { name: string; active: boolean; requested: boolean }[] };
  assertEquals([view.staff[0].name, view.staff[0].active], ["Neha Shah", false]);
  await p("i_staff_request", { teacher_ids: [added.teacher_id] });
  view = await p("i_staff") as typeof view;
  assertEquals(view.staff[0].requested, true);

  // On WhatsApp, the same number (added on the website) is the same person; inactive access is explained.
  const media = new MemoryMedia();
  const send = async (m: Partial<InMsg>) =>
    await handleMessage({ from: "919820055555", id: `m${Math.random()}`, type: "text", ...m } as InMsg, {
      repo,
      media,
      accounts,
      staff,
      businessNumber: "1555",
      now: () => NOW,
    });
  let out = await send({ type: "image", mediaId: "x1", text: "paper" });
  assert(out.map((o) => o.body).join(" ").includes("isn't active yet"));
  await activateSeats(staff, { institution_id: inst.id }, [added.teacher_id], NOW);
  out = await send({ type: "image", mediaId: "x1", text: "paper" });
  assert(out.map((o) => o.body).join(" ").includes("Choose the 2 subjects"));
  out = await send({ text: "subjects 1 3" });
  assert(out.map((o) => o.body).join(" ").includes("Your subjects for this year"));
  assertEquals((await staff.seatOf(added.teacher_id))!.subjects.length, 2);
  out = await send({ text: "subjects 2 4" });
  assert(out.map((o) => o.body).join(" ").includes("can't be changed here"));
});
