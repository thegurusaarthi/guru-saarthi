// The Admin page's "All data" (secrets hidden, no deleting, undo), operations, and opening someone's dashboard view
// only.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { dataRestore, dataRows, dataUpdate } from "../supabase/functions/_shared/data_admin.ts";
import { copyFind, jobCancel, jobRetry, opsOverview } from "../supabase/functions/_shared/ops_admin.ts";
import { viewOnlySession } from "../supabase/functions/_shared/user_auth.ts";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import { MemDb } from "./memory_db.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";
import { MemoryParents } from "./memory_parents.ts";
import { MemoryStaff } from "./memory_staff.ts";

const NOW = new Date("2026-12-18T10:00:00Z");
const C = "11111111-1111-4111-8111-111111111111";

Deno.test("all data: secrets hidden, settings rows with secrets hidden, changes logged and undone, no deleting", async () => {
  const mem = new MemDb();
  mem.table("contacts").push({ id: C, name: "Sunita", wa_id: "919820011111", created_at: "2026-12-01" });
  mem.table("user_logins").push({ contact_id: C, email: "s@x.in", password_hash: "pbkdf2$x" });
  mem.table("app_settings").push({ key: "config", value: "{}" }, { key: "drive_refresh_token", value: "secret!" });
  const db = mem as never;
  const logins = await dataRows(db, { table: "user_logins" });
  assertEquals(logins.rows, [{ contact_id: C, email: "s@x.in" }]);
  assertEquals((await dataRows(db, { table: "app_settings" })).rows.map((r) => r.key), ["config"]);
  await rejects(() => dataRows(db, { table: "user_sessions" }), /No such table/);
  await rejects(() => dataRows(db, { table: "contacts", col: "password_hash", val: "x" }), /bad column/);
  assertEquals((await dataRows(db, { table: "contacts", col: "name", op: "contains", val: "uni" })).rows.length, 1);

  const out = await dataUpdate(db, { table: "contacts", key: { id: C }, patch: { name: "Sunita Patil" } });
  assertEquals([out.before, out.after], [{ name: "Sunita" }, { name: "Sunita Patil" }]);
  await rejects(
    () => dataUpdate(db, { table: "contacts", key: { id: C }, patch: { id: "x" } }),
    /identifies the record/,
  );
  await rejects(
    () => dataUpdate(db, { table: "user_logins", key: { contact_id: C }, patch: { password_hash: "x" } }),
    /can't be changed/,
  );
  await rejects(
    () => dataUpdate(db, { table: "app_settings", key: { key: "drive_refresh_token" }, patch: { value: "y" } }),
    /No such record/,
  );
  await rejects(
    () => dataUpdate(db, { table: "admin_log", key: { id: 1 }, patch: { action: "x" } }),
    /can't be changed/,
  );
  await dataRestore(db, out.table, out.key, out.before);
  assertEquals(mem.table("contacts")[0].name, "Sunita");
});

Deno.test("operations: jobs retried or cancelled, copies found", async () => {
  const mem = new MemDb();
  mem.table("jobs").push(
    {
      id: 1,
      kind: "send_report",
      payload: {},
      status: "failed",
      attempts: 3,
      last_error: "boom",
      run_after: "2026-12-18",
    },
    { id: 2, kind: "mark_copy", payload: {}, status: "queued", attempts: 0, run_after: "2026-12-18" },
  );
  const db = mem as never;
  const o = await opsOverview(db, NOW);
  assertEquals([o.jobs.failed, o.jobs.queued, o.failed?.length], [1, 1, 1]);
  await jobRetry(db, 1, NOW);
  await jobCancel(db, 2, NOW);
  assertEquals(mem.table("jobs").map((j) => j.status), ["queued", "cancelled"]);
  await rejects(() => copyFind(db, "nope"), /Paste the copy/);
  mem.table("copies").push({ id: C, status: "done", paper_id: null, student_id: null });
  assertEquals((await copyFind(db, C)).copy.status, "done");
});

Deno.test("open as a user: the view-only session reads and can't change anything", async () => {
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
  }, d()) as { token: string };
  const me = await accountAction("me", { s: s.token }, d()) as { contact_id?: string; id?: string };
  const contactId = [...repo.contacts.values()][0].id;
  const view = await viewOnlySession(users, contactId, "admin-1", NOW);
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: view }, d());
  assert(await call("me") && me);
  await call("t_home");
  await call("info");
  await rejects(() => call("students_save", { text: "1 Aarav" }), /View only/);
  await rejects(() => call("t_class_save", { class_name: "X" }), /View only/);
  await rejects(() => call("password_change", { old: "x", password: "y" }), /View only/);
  // The teacher's own session is unaffected.
  await accountAction("students_save", { s: s.token, text: "1 Aarav" }, d());
});
