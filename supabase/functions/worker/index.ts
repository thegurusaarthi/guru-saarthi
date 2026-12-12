// Job worker, called every minute by pg_cron. Claims a few jobs and runs them.
// Each run stays well under the Edge Function wall-clock limit.

import { env, services } from "../_shared/env.ts";
import { runJob } from "../_shared/jobs.ts";

const BATCH = 3;
const MAX_ATTEMPTS = 5;

Deno.serve(async (req) => {
  if (req.headers.get("authorization") !== `Bearer ${env("WORKER_SECRET")}`) {
    return new Response("forbidden", { status: 403 });
  }
  const s = services();
  const url = new URL(req.url);

  if (url.searchParams.get("task") === "cleanup") {
    // Delete page images after 30 days, or at the end of the academic year when a parent on a paid plan
    // chose to keep them (privacy promise in the consent notice and Privacy Policy).
    const { data, error: purgeError } = await s.db.rpc("copies_to_purge", { p_limit: 200 });
    if (purgeError) return new Response(purgeError.message, { status: 500 });
    for (const c of (data ?? []) as { id: string; page_paths: string[] }[]) {
      if (c.page_paths.length) await s.db.storage.from("copies").remove(c.page_paths);
      await s.db.from("copies").update({ page_paths: [] }).eq("id", c.id);
    }
    // Scans older than 30 days: files of pages that never became part of a copy, and every preview.
    const { data: scans, error: scanError } = await s.db.rpc("scan_files_to_purge", { p_limit: 50 });
    if (scanError) return new Response(scanError.message, { status: 500 });
    for (const sc of (scans ?? []) as { session_id: string; paths: string[] }[]) {
      for (let i = 0; i < sc.paths.length; i += 500) {
        await s.db.storage.from("copies").remove(sc.paths.slice(i, i + 500));
      }
      await s.db.from("scan_sessions").delete().eq("id", sc.session_id);
    }
    return Response.json({ cleaned: data?.length ?? 0, scans: scans?.length ?? 0 });
  }

  const { data: jobs, error } = await s.db.rpc("claim_jobs", { n: BATCH });
  if (error) return new Response(error.message, { status: 500 });

  const results = [];
  for (const job of jobs ?? []) {
    try {
      await runJob(job.kind, job.payload, s);
      await s.db.from("jobs").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", job.id);
      results.push({ id: job.id, ok: true });
    } catch (e) {
      const failed = job.attempts >= MAX_ATTEMPTS;
      await s.db.from("jobs").update({
        status: failed ? "failed" : "queued",
        last_error: String(e).slice(0, 500),
        run_after: new Date(Date.now() + 60_000 * job.attempts).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);
      results.push({ id: job.id, ok: false, error: String(e) });
    }
  }
  return Response.json({ ran: results.length, results });
});
