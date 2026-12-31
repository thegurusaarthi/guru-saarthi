// Job worker, called every minute by pg_cron. Claims a few jobs and runs them.
// Each run stays well under the Edge Function wall-clock limit.

import { refreshConfig } from "../_shared/config.ts";
import { ensureChecked } from "../_shared/checked_store.ts";
import { type HeldRow, remindHeld } from "../_shared/report_release.ts";
import { env, services } from "../_shared/env.ts";
import { runJob } from "../_shared/jobs.ts";
import { archiveCopies, copyFileName } from "../_shared/archive.ts";
import { subjectName } from "../_shared/i18n.ts";
import type { Subject } from "../_shared/types.ts";

const BATCH = 3;
const MAX_ATTEMPTS = 5;

Deno.serve(async (req) => {
  if (req.headers.get("authorization") !== `Bearer ${env("WORKER_SECRET")}`) {
    return new Response("forbidden", { status: 403 });
  }
  const s = services();
  await refreshConfig(s.db); // prices, limits and switches from the Admin page
  const url = new URL(req.url);

  if (url.searchParams.get("task") === "cleanup") {
    // Delete page images after 30 days, or at the end of the academic year when a parent on a paid plan
    // chose to keep them (privacy promise in the consent notice and Privacy Policy).
    const { data, error: purgeError } = await s.db.rpc("copies_to_purge", { p_limit: 200 });
    if (purgeError) return new Response(purgeError.message, { status: 500 });
    for (
      const c of (data ?? []) as {
        id: string;
        page_paths: string[];
        drive_file_id: string | null;
        checked_path: string | null;
      }[]
    ) {
      // page_paths is empty when only a free taste's pen-checked copy is due (after 7 days).
      const gone = [...c.page_paths, ...(c.checked_path ? [c.checked_path] : [])];
      if (gone.length) await s.db.storage.from("copies").remove(gone);
      if (c.drive_file_id) {
        if (!s.drive) continue; // Drive switched off: try again when it is back
        try {
          await s.drive.remove(c.drive_file_id);
        } catch (e) {
          console.error("drive delete", c.id, e);
          continue;
        }
      }
      await s.db.from("copies").update({
        ...(c.page_paths.length ? { page_paths: [] } : {}),
        drive_file_id: null,
        checked_path: null,
      }).eq("id", c.id);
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

  if (url.searchParams.get("task") === "archive") {
    // A day after marking: paid students' copies go to Google Drive as a PDF; other photos are deleted.
    const { data, error: archiveError } = await s.db.rpc("copies_to_archive", { p_limit: 8 });
    if (archiveError) return new Response(archiveError.message, { status: 500 });
    const out = await archiveCopies(data ?? [], {
      read: (p) => s.media.read(p),
      removeFiles: async (paths) => {
        if (paths.length) await s.db.storage.from("copies").remove(paths);
      },
      drive: s.drive,
      nameOf: (id) => copyFileName(s.repo, id, (x) => subjectName("en", x as Subject)),
      // Kept copies are of students on a plan: the pen-checked copy is kept the normal time.
      ensureChecked: (id) => ensureChecked(id, s.checked, { taste: false }),
      update: async (id, patch) => {
        const { error: e } = await s.db.from("copies").update(patch).eq("id", id);
        if (e) throw new Error(e.message);
      },
    }, new Date());
    return Response.json(out);
  }

  if (url.searchParams.get("task") === "held") {
    // 8:31 am India time: teachers whose class-test reports are waiting for "Send to parents".
    const { data, error: heldError } = await s.db.rpc("held_reports");
    if (heldError) return new Response(heldError.message, { status: 500 });
    const sent = await remindHeld((data ?? []) as HeldRow[], {
      repo: s.repo,
      send: (m) => s.sender.send(m),
      template: s.templates.held,
      now: new Date(),
      siteUrl: s.siteUrl,
      siteLink: s.siteLink,
    });
    return Response.json({ reminded: sent });
  }

  const { data: jobs, error } = await s.db.rpc("claim_jobs", { n: BATCH });
  if (error) return new Response(error.message, { status: 500 });

  // The claimed jobs run side by side: they mostly wait on the checker, so a run ends sooner and a class's copies
  // come back faster, with the same work per run.
  type Job = { id: number; kind: string; payload: Record<string, unknown>; attempts: number };
  const results = await Promise.all(((jobs ?? []) as Job[]).map(async (job) => {
    try {
      await runJob(job.kind, job.payload, s);
      await s.db.from("jobs").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", job.id);
      return { id: job.id, ok: true };
    } catch (e) {
      const failed = job.attempts >= MAX_ATTEMPTS;
      await s.db.from("jobs").update({
        status: failed ? "failed" : "queued",
        last_error: String(e).slice(0, 500),
        run_after: new Date(Date.now() + 60_000 * job.attempts).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);
      return { id: job.id, ok: false, error: String(e) };
    }
  }));
  return Response.json({ ran: results.length, results });
});
