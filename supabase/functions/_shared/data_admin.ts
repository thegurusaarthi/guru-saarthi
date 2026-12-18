// The Admin page's "All data": browse, search and change any record of Flairbary's tables. Records can't be
// deleted from here. Secrets never leave the database: tables of sign-in sessions and links are not listed, and
// columns that hold passwords, hashes, tokens or secrets are hidden and can't be changed. Every change is logged with
// what was there before, so it can be undone from the activity log.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export class DataError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Tables shown, with their key columns. */
export const TABLES: Record<string, { pk: string[]; label: string; note?: string }> = {
  contacts: { pk: ["id"], label: "People (WhatsApp contacts)" },
  teachers: { pk: ["id"], label: "Teachers and classes" },
  batches: { pk: ["id"], label: "Batches" },
  students: { pk: ["id"], label: "Students" },
  parents: { pk: ["id"], label: "Parents" },
  parent_students: { pk: ["parent_id", "student_id"], label: "Parents' children" },
  child_details: { pk: ["student_id"], label: "Children's details" },
  user_logins: { pk: ["contact_id"], label: "Website sign-ins (no passwords)" },
  institutions: { pk: ["id"], label: "Schools and colleges" },
  institution_standards: { pk: ["id"], label: "Schools' standards" },
  divisions: { pk: ["id"], label: "Divisions" },
  staff_seats: { pk: ["teacher_id"], label: "Staff access" },
  support_tickets: { pk: ["id"], label: "Tickets" },
  trials: { pk: ["id"], label: "Free trials" },
  subscriptions: { pk: ["id"], label: "Plans (subscriptions)" },
  plan_requests: { pk: ["id"], label: "Plan requests" },
  link_requests: { pk: ["id"], label: "Link requests" },
  commissions: { pk: ["id"], label: "Commissions" },
  referral_credits: { pk: ["id"], label: "Referral credits" },
  papers: { pk: ["id"], label: "Question papers" },
  copies: { pk: ["id"], label: "Copies (answer sheets)" },
  corrections: { pk: ["id"], label: "Teachers' corrections" },
  scan_sessions: { pk: ["id"], label: "Scans" },
  scan_pages: { pk: ["id"], label: "Scanned pages" },
  taught_topics: { pk: ["id"], label: "Chapters taught" },
  upcoming_tests: { pk: ["id"], label: "Tests coming up" },
  practice_items: { pk: ["id"], label: "Practice questions" },
  practice_sets: { pk: ["id"], label: "Practice sets" },
  practice_state: { pk: ["student_id"], label: "Practice progress" },
  practice_papers: { pk: ["id"], label: "Practice papers" },
  practice_requests: { pk: ["id"], label: "Practice paper requests" },
  practice_given: { pk: ["practice_paper_id", "student_id"], label: "Practice papers given" },
  mini_tests: { pk: ["id"], label: "Mini tests" },
  question_bank: { pk: ["id"], label: "Question bank" },
  paper_drafts: { pk: ["id"], label: "Paper Maker drafts" },
  lesson_outlines: { pk: ["id"], label: "Lesson outlines" },
  syllabus_topics: { pk: ["board", "standard", "subject"], label: "Syllabus chapters" },
  jobs: { pk: ["id"], label: "Jobs (work queue)" },
  ai_batch_items: { pk: ["id"], label: "Checking batches" },
  ai_usage: { pk: ["id"], label: "Checking usage and cost" },
  assistant_usage: { pk: ["contact_id", "day"], label: "Study helper use" },
  message_log: { pk: ["id"], label: "WhatsApp messages sent and received" },
  auth_events: { pk: ["id"], label: "Sign-in events" },
  app_settings: { pk: ["key"], label: "Settings" },
  site_edits: { pk: ["id"], label: "Website edits" },
  site_settings: { pk: ["key"], label: "Website settings" },
  site_releases: { pk: ["id"], label: "Website releases" },
  admin_log: { pk: ["id"], label: "Activity log", note: "read only" },
};

/** Columns that are never shown or changed. */
const SECRET = /hash|secret|password|token|totp|recovery|embedding|refresh|api_key|private/i;
/** Settings rows that hold secrets. */
const SECRET_SETTING = /token|secret|refresh|bootstrap|key|password/i;
const READ_ONLY = new Set(["id", "created_at"]);
const COL = /^[a-z_][a-z0-9_]{0,62}$/;

function table(nameIn: unknown) {
  const name = String(nameIn ?? "");
  const t = TABLES[name];
  if (!t) throw new DataError(400, "No such table.");
  return { name, ...t };
}
const clean = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !SECRET.test(k)));
const hiddenRow = (name: string, row: Record<string, unknown>) =>
  name === "app_settings" && SECRET_SETTING.test(String(row.key ?? ""));

export async function dataTables(db: SupabaseClient) {
  const out = await Promise.all(
    Object.entries(TABLES).map(async ([name, t]) => {
      const { count } = await db.from(name).select("*", { count: "exact", head: true });
      return { name, label: t.label, pk: t.pk, note: t.note ?? null, count: count ?? 0 };
    }),
  );
  return { tables: out };
}

/** A page of records: newest first where possible, filtered by one column (is / contains / empty). */
export async function dataRows(
  db: SupabaseClient,
  b: { table?: unknown; col?: unknown; op?: unknown; val?: unknown; order?: unknown; desc?: unknown; offset?: unknown },
) {
  const t = table(b.table);
  const limit = 50;
  const offset = Math.max(0, Math.min(100000, Number(b.offset) || 0));
  let q = db.from(t.name).select("*");
  const col = b.col ? String(b.col) : "";
  if (col) {
    if (!COL.test(col) || SECRET.test(col)) throw new DataError(400, "bad column");
    const val = String(b.val ?? "");
    const op = String(b.op ?? "is");
    if (op === "contains") q = q.ilike(col, `%${val.replace(/[%_]/g, "\\$&")}%`);
    else if (op === "empty") q = q.is(col, null);
    else if (op === "after") q = q.gte(col, val);
    else if (op === "before") q = q.lte(col, val);
    else q = q.eq(col, val);
  }
  const order = b.order ? String(b.order) : "";
  if (order && COL.test(order) && !SECRET.test(order)) q = q.order(order, { ascending: b.desc !== true });
  else if (t.pk[0] === "id" || t.name === "admin_log") {
    q = q.order(t.pk[0] === "id" ? "created_at" : "at", { ascending: false });
  }
  const { data, error } = await q.range(offset, offset + limit - 1);
  if (error) {
    // e.g. "contains" on a number or an id column, or ordering a table without created_at
    if (/created_at|at does not exist/.test(error.message) && !order) {
      const r = await db.from(t.name).select("*").range(offset, offset + limit - 1);
      if (r.error) throw new DataError(400, r.error.message);
      return {
        rows: (r.data as Record<string, unknown>[]).filter((x) => !hiddenRow(t.name, x)).map(clean),
        more: r.data.length === limit,
      };
    }
    throw new DataError(
      400,
      /operator does not exist/.test(error.message) ? "Use “is” for this column (it isn't text)." : error.message,
    );
  }
  const rows = (data as Record<string, unknown>[]).filter((x) => !hiddenRow(t.name, x)).map(clean);
  return { rows, more: data.length === limit };
}

function matchPk(
  q: ReturnType<ReturnType<SupabaseClient["from"]>["select"]>,
  pk: string[],
  key: Record<string, unknown>,
) {
  for (const k of pk) {
    if (key[k] === undefined || key[k] === null) throw new DataError(400, `Missing ${k}.`);
    q = q.eq(k, key[k] as string);
  }
  return q;
}

/** Changes some columns of one record. Returns what they were before and after (for the log and undo). */
export async function dataUpdate(
  db: SupabaseClient,
  b: { table?: unknown; key?: unknown; patch?: unknown },
) {
  const t = table(b.table);
  if (t.note === "read only") throw new DataError(403, "The activity log can't be changed.");
  const key = (b.key ?? {}) as Record<string, unknown>;
  const patch = (b.patch ?? {}) as Record<string, unknown>;
  const cols = Object.keys(patch);
  if (!cols.length) throw new DataError(400, "Nothing to change.");
  for (const c of cols) {
    if (!COL.test(c) || SECRET.test(c)) throw new DataError(400, `${c} can't be changed here.`);
    if (READ_ONLY.has(c) || t.pk.includes(c)) {
      throw new DataError(400, `${c} can't be changed (it identifies the record).`);
    }
  }
  const found = await matchPk(db.from(t.name).select("*"), t.pk, key).maybeSingle();
  if (found.error) throw new DataError(400, found.error.message);
  const row = found.data as Record<string, unknown> | null;
  if (!row || hiddenRow(t.name, row)) throw new DataError(404, "No such record.");
  for (const c of cols) if (!(c in row)) throw new DataError(400, `No column ${c}.`);
  const before = Object.fromEntries(cols.map((c) => [c, row[c]]));
  let u = db.from(t.name).update(patch);
  for (const k of t.pk) u = u.eq(k, key[k] as string);
  const res = await u;
  if (res.error) throw new DataError(400, res.error.message);
  return { table: t.name, key: Object.fromEntries(t.pk.map((k) => [k, key[k]])), before, after: patch };
}

/** Puts columns back as they were (undo from the activity log). */
export async function dataRestore(
  db: SupabaseClient,
  tableName: string,
  key: Record<string, unknown>,
  before: Record<string, unknown>,
) {
  const t = table(tableName);
  let u = db.from(t.name).update(before);
  for (const k of t.pk) u = u.eq(k, key[k] as string);
  const res = await u;
  if (res.error) throw new DataError(400, res.error.message);
}
