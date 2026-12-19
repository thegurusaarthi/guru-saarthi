// Free add-ons from the Admin page (dates, child, take away, undo) and deleting your own profile on the website.
// The database parts (apply_free_grants, cancel_free_grant, delete_profile) are SQL in the 2026-12-19 migration;
// here the rpc calls are stand-ins, and these tests cover the checks around them.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { adminAction, type AdminDeps } from "../supabase/functions/_shared/admin_api.ts";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import type { DeleteSummary, ProfileDeleter } from "../supabase/functions/_shared/profile_delete.ts";
import { viewOnlySession } from "../supabase/functions/_shared/user_auth.ts";
import { MemDb } from "./memory_db.ts";
import { MemAdmins, signedIn } from "./memory_admins.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";
import { MemoryParents } from "./memory_parents.ts";
import { MemoryStaff } from "./memory_staff.ts";

const NOW = new Date("2026-12-19T09:00:00Z"); // 14:30 in India
const T = "11111111-1111-4111-8111-111111111111"; // teacher's contact
const P = "22222222-2222-4222-8222-222222222222"; // parent's contact
const KID = "33333333-3333-4333-8333-333333333333";

async function adminWorld() {
  const mem = new MemDb();
  mem.table("contacts").push({ id: T, wa_id: "919800000001", role: "teacher" }, {
    id: P,
    wa_id: "919800000002",
    role: "parent",
  });
  mem.table("teachers").push({ id: "t1", contact_id: T, plan: "free" });
  mem.table("parents").push({ id: "p1", contact_id: P });
  mem.table("parent_students").push({ parent_id: "p1", student_id: KID });
  const applied: number[] = [];
  const cancelled: string[] = [];
  mem.rpcs.apply_free_grants = () => {
    // Stand-in for the SQL: switch on what has started.
    let n = 0;
    for (const g of mem.table("free_grants")) {
      if (g.status === "scheduled" && new Date(String(g.starts_at)) <= NOW) (g.status = "active", n++);
    }
    applied.push(n);
    return n;
  };
  mem.rpcs.cancel_free_grant = (a) => {
    const g = mem.table("free_grants").find((x) => x.id === a.p_id);
    if (!g) return "missing";
    g.status = "cancelled";
    cancelled.push(String(a.p_id));
    return "ok";
  };
  const admins = new MemAdmins();
  const { ensureBootstrapAdmin } = await import("../supabase/functions/_shared/admin_auth.ts");
  await ensureBootstrapAdmin(admins, "owner@flairbary.in", "Lagoon-Konkan-41");
  const tok = await signedIn(admins, "owner@flairbary.in", "Lagoon-Konkan-41", NOW);
  const deps = {
    db: mem as never,
    admins,
    now: NOW,
    trial: {} as never,
    drive: {} as never,
    driveClientId: "",
    supabaseUrl: "",
  } as AdminDeps;
  const call = (action: string, b: Record<string, unknown>) => adminAction(tok, action, b, deps);
  return { mem, call, applied, cancelled };
}

Deno.test("free add-ons: today switches on at once, a later start waits; dates and people are checked", async () => {
  const w = await adminWorld();
  const pro = await w.call("grant_give", { contact_id: T, kind: "teacher_pro", until: "2027-01-18" }) as {
    id: string;
    status: string;
  };
  assertEquals(pro.status, "active");
  const later = await w.call("grant_give", {
    contact_id: P,
    kind: "plan",
    plan: "s_all",
    student_id: KID,
    starts: "2027-01-01",
    until: "2027-01-31",
    tell: false,
  }) as { status: string; starts_at: string; ends_at: string };
  assertEquals(later.status, "scheduled");
  assertEquals(later.starts_at, "2026-12-31T18:30:00.000Z"); // 1 Jan, India time
  assertEquals(later.ends_at, "2027-01-31T18:29:59.000Z"); // the whole of 31 Jan
  const row = w.mem.table("free_grants").find((g) => g.kind === "plan")!;
  assertEquals([row.parent_id, row.student_id, row.plan, row.tell], ["p1", KID, "s_all", false]);

  await rejects(
    () => w.call("grant_give", { contact_id: T, kind: "teacher_pro", until: "2026-12-01" }),
    /after the start/,
  );
  await rejects(
    () => w.call("grant_give", { contact_id: T, kind: "teacher_pro", starts: "2027-02-01", until: "2027-01-15" }),
    /after the start/,
  );
  await rejects(() => w.call("grant_give", { contact_id: T, kind: "teacher_pro", until: "2031-01-01" }), /3 years/);
  await rejects(
    () => w.call("grant_give", { contact_id: P, kind: "paper_maker", until: "2027-01-15" }),
    /not a teacher/,
  );
  await rejects(
    () => w.call("grant_give", { contact_id: T, kind: "tests_addon", student_id: KID, until: "2027-01-15" }),
    /not a parent/,
  );
  await rejects(
    () =>
      w.call("grant_give", { contact_id: P, kind: "plan", plan: "teacher_pro", student_id: KID, until: "2027-01-15" }),
    /parent plan/,
  );
  await rejects(
    () => w.call("grant_give", { contact_id: P, kind: "tests_addon", student_id: T, until: "2027-01-15" }),
    /does not follow/,
  );
  await rejects(
    () => w.call("grant_give", { contact_id: T, kind: "free_lunch", until: "2027-01-15" }),
    /choose the add-on/,
  );

  // The person page lists them; taking one away goes through cancel_free_grant.
  const person = await w.call("person", { contact_id: T }) as { grants: { id: string }[] };
  assertEquals(person.grants.length, 1);
  await w.call("grant_cancel", { grant_id: pro.id, contact_id: T });
  assertEquals(w.cancelled, [pro.id]);
});

Deno.test("free add-ons: undo in the Activity log takes it away", async () => {
  const w = await adminWorld();
  const g = await w.call("grant_give", { contact_id: T, kind: "lesson_planner", until: "2027-03-18" }) as {
    id: string;
  };
  const log = w.mem.table("admin_log").find((r) => r.action === "grant_give")!;
  assert(
    !("given_by" in (log.details as Record<string, unknown>)) ||
      (log.details as { given_by?: string }).given_by === undefined,
  );
  await w.call("log_undo", { id: log.id });
  assertEquals(w.cancelled, [g.id]);
});

function accountWorld(profiles: ProfileDeleter) {
  const repo = new MemoryRepo();
  const scans = new MemoryScans(repo, () => NOW);
  const users = new MemoryUsers(repo, () => NOW);
  const d = (): AccountDeps => ({
    repo,
    scans,
    accounts: new MemoryAccounts(repo),
    trials: new MemTrials(repo, scans, () => NOW),
    users,
    parents: new MemoryParents(repo, () => NOW),
    staff: new MemoryStaff(repo),
    ip: "1.2.3.4",
    now: NOW,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
    profiles,
  });
  return { repo, users, d };
}

const summary = (over: Partial<DeleteSummary> = {}): DeleteSummary => ({
  role: "teacher",
  children: 0,
  students: 12,
  papers: 3,
  copies: 40,
  staff: 0,
  paid_plans: 0,
  paid_families: 0,
  principal: false,
  blocked: null,
  deleted: false,
  ...over,
});

Deno.test("delete your profile: shows what goes, needs the password and DELETE, and says why when it can't", async () => {
  let blocked: DeleteSummary["blocked"] = null;
  const ran: string[] = [];
  const w = accountWorld({
    preview: async () => summary({ blocked }),
    run: async (id) => {
      if (blocked) return summary({ blocked });
      ran.push(id);
      return summary({ deleted: true });
    },
  });
  const s = await accountAction("signup", {
    name: "Sunita Patil",
    class_name: "Patil Classes",
    phone: "98200 11111",
    email: "sunita@example.com",
    password: "chalk and board",
    board: "STATE",
    standards: [8],
    agree: true,
  }, w.d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, w.d());
  const contactId = [...w.repo.contacts.values()][0].id;

  const p = await call("delete_preview") as DeleteSummary & { blocked_text: string | null };
  assertEquals([p.students, p.copies, p.blocked_text], [12, 40, null]);

  // An admin's view-only look can't delete.
  const view = await viewOnlySession(w.users, contactId, "admin-1", NOW);
  await rejects(
    () => accountAction("delete_profile", { s: view, password: "x", confirm: "DELETE" }, w.d()),
    /View only/,
  );
  await rejects(() => call("delete_profile", { password: "chalk and board", confirm: "yes" }), /Type DELETE/);
  await rejects(() => call("delete_profile", { password: "wrong one", confirm: "DELETE" }), /password is not right/);

  blocked = "paid_families";
  assert(((await call("delete_preview")) as { blocked_text: string }).blocked_text.includes("paid plans"));
  await rejects(() => call("delete_profile", { password: "chalk and board", confirm: "delete" }), /paid plans/);
  assertEquals(ran, []);

  blocked = null;
  assertEquals(await call("delete_profile", { password: "chalk and board", confirm: " delete " }), { deleted: true });
  assertEquals(ran, [contactId]);
});

Deno.test("Paper Maker from the website app: a fresh private link when allowed, the reason when not", async () => {
  let access = { allowed: true, used: 4, limit: 30 } as {
    allowed: boolean;
    reason?: string;
    used: number;
    limit: number;
  };
  const w = accountWorld({ preview: async () => summary(), run: async () => summary() });
  const d = () => ({ ...w.d(), paperMaker: async () => access });
  const s = await accountAction("signup", {
    name: "Sunita Patil",
    class_name: "Patil Classes",
    phone: "98200 11111",
    email: "sunita@example.com",
    password: "chalk and board",
    board: "STATE",
    standards: [8],
    agree: true,
  }, d()) as { token: string };
  let r = await accountAction("paper_maker_open", { s: s.token }, d()) as { url?: string; who: string };
  assert(
    /^https:\/\/flairbary\.in\/paper-maker\.html#t=[0-9a-f]{48}&api=https%3A%2F%2Fapi&from=app$/.test(r.url!),
    r.url,
  );
  assertEquals(r.who, "owner");
  access = { allowed: false, reason: "need_addon", used: 0, limit: 30 };
  r = await accountAction("paper_maker_open", { s: s.token }, d()) as { url?: string; who: string };
  assertEquals([r.url, (r as { reason?: string }).reason], [undefined, "need_addon"]);
  access = { allowed: false, reason: "limit", used: 30, limit: 30 }; // still opens, to see and print
  assert((await accountAction("paper_maker_open", { s: s.token }, d()) as { url?: string }).url);
});
