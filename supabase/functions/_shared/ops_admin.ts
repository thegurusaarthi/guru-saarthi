// The Admin page's "Jobs, copies and messages": the work queue (retry or cancel a job), any copy (check its state,
// mark it again, send its report again), a WhatsApp message to one person, and usage at a glance.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export class OpsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new OpsError(400, r.error.message);
  return r.data;
}

export async function opsOverview(db: SupabaseClient, now: Date) {
  const count = async (status: string) => {
    const { count: n } = await db.from("jobs").select("id", { count: "exact", head: true }).eq("status", status);
    return n ?? 0;
  };
  const day = new Date(now.getTime() - 864e5).toISOString();
  const month = new Date(now.getTime() - 30 * 864e5).toISOString();
  const [queued, running, failed, recentFailed, waiting, usage, copies] = await Promise.all([
    count("queued"),
    count("running"),
    count("failed"),
    db.from("jobs").select("id, kind, payload, status, attempts, last_error, run_after, updated_at").eq(
      "status",
      "failed",
    )
      .order("id", { ascending: false }).limit(50),
    db.from("jobs").select("id, kind, payload, status, attempts, run_after, created_at").eq("status", "queued")
      .order("run_after", { ascending: true }).limit(30),
    db.from("ai_usage").select("purpose, model, input_tokens, output_tokens, created_at").gte("created_at", month)
      .limit(20000),
    db.from("copies").select("status, created_at").gte("created_at", day).limit(20000),
  ]);
  const use = must(usage) as {
    purpose: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    created_at: string;
  }[];
  const byPurpose: Record<string, { calls: number; tokens: number; today: number }> = {};
  for (const u of use) {
    const e = byPurpose[u.purpose ?? "other"] ??= { calls: 0, tokens: 0, today: 0 };
    e.calls++;
    e.tokens += (u.input_tokens ?? 0) + (u.output_tokens ?? 0);
    if (u.created_at >= day) e.today++;
  }
  const byStatus: Record<string, number> = {};
  for (const c of must(copies) as { status: string }[]) byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
  return {
    jobs: { queued, running, failed },
    failed: must(recentFailed),
    waiting: must(waiting),
    usage: byPurpose,
    copies_24h: byStatus,
  };
}

export async function jobRetry(db: SupabaseClient, idIn: unknown, now: Date) {
  const id = Number(idIn);
  if (!Number.isInteger(id)) throw new OpsError(400, "bad job");
  must(
    await db.from("jobs").update({ status: "queued", run_after: now.toISOString(), last_error: null, attempts: 0 })
      .eq("id", id),
  );
  return { ok: true };
}

export async function jobCancel(db: SupabaseClient, idIn: unknown, now: Date) {
  const id = Number(idIn);
  if (!Number.isInteger(id)) throw new OpsError(400, "bad job");
  must(
    await db.from("jobs").update({ status: "cancelled", updated_at: now.toISOString() }).eq("id", id).neq(
      "status",
      "running",
    ),
  );
  return { ok: true };
}

/** A copy by its id, with its paper and student; and what an admin can do with it. */
export async function copyFind(db: SupabaseClient, idIn: unknown) {
  const id = String(idIn ?? "").trim();
  if (!UUID.test(id)) throw new OpsError(400, "Paste the copy's id (from All data → Copies, or a job).");
  const copy = must(
    await db.from("copies").select(
      "id, paper_id, student_id, source, status, total, max_total, result, page_paths, created_at, uploaded_by",
    ).eq("id", id).maybeSingle(),
  ) as Record<string, unknown> | null;
  if (!copy) throw new OpsError(404, "No such copy.");
  const [paper, student] = await Promise.all([
    copy.paper_id
      ? db.from("papers").select("id, subject, subject_name, standard, teacher_id, created_at").eq(
        "id",
        String(copy.paper_id),
      ).maybeSingle()
      : null,
    copy.student_id
      ? db.from("students").select("id, roll_no, display_name, standard, teacher_id, division_id").eq(
        "id",
        String(copy.student_id),
      ).maybeSingle()
      : null,
  ]);
  return { copy, paper: paper?.data ?? null, student: student?.data ?? null };
}

export async function enqueue(db: SupabaseClient, kind: string, payload: Record<string, unknown>) {
  must(await db.from("jobs").insert({ kind, payload, run_after: new Date().toISOString() }));
}
