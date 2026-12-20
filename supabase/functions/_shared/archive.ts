// After marking: photos of students on a paid plan become one PDF in Google Drive (kept 30 days or the school year,
// as the parent chose): the pen-checked copy when it can be drawn, otherwise the photos as they are. Photos of
// everyone else are deleted, keeping only the marks, the reports and (for a free taste, 7 days) the pen-checked copy.
// Runs a day after a copy is marked (or after the teacher sent the reports), so corrections can still redraw it.

import { PDFDocument } from "npm:pdf-lib@1.17.1";
import type { DriveStore } from "./drive.ts";
import { fileName } from "./files.ts";

export interface ArchiveRow {
  id: string;
  page_paths: string[];
  keep: boolean;
  drive_file_id?: string | null;
}

export interface ArchiveDeps {
  read(path: string): Promise<{ bytes: Uint8Array; mime: string }>;
  removeFiles(paths: string[]): Promise<void>;
  drive: DriveStore | null;
  /** File name for a copy, e.g. "Roll 12 Science 2026-12-13.pdf". */
  nameOf(copyId: string): Promise<string>;
  /** Makes sure the pen-checked copy with the current marks is in Drive; false when it can't be drawn. */
  ensureChecked?(copyId: string): Promise<boolean>;
  update(
    copyId: string,
    patch: { page_paths: string[]; archived_at: string; drive_file_id?: string; drive_name?: string },
  ): Promise<void>;
}

/** One PDF page per photo, A4 width, keeping each photo's shape. A single PDF upload is kept as it is. */
export async function makePdf(pages: { bytes: Uint8Array; mime: string }[]): Promise<Uint8Array> {
  if (pages.length === 1 && pages[0].mime.includes("pdf")) return pages[0].bytes;
  const doc = await PDFDocument.create();
  for (const p of pages) {
    if (p.mime.includes("pdf")) {
      const src = await PDFDocument.load(p.bytes);
      for (const pg of await doc.copyPages(src, src.getPageIndices())) doc.addPage(pg);
      continue;
    }
    const img = p.mime.includes("png") ? await doc.embedPng(p.bytes) : await doc.embedJpg(p.bytes);
    const w = 595, h = Math.round((img.height / img.width) * w);
    const page = doc.addPage([w, h]);
    page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  return await doc.save();
}

export async function archiveCopies(rows: ArchiveRow[], deps: ArchiveDeps, now: Date) {
  const out = { kept: 0, deleted: 0, waiting: 0, failed: 0 };
  const driveOn = deps.drive ? await deps.drive.connected().catch(() => false) : false;
  for (const row of rows) {
    try {
      const at = now.toISOString();
      if (row.keep) {
        // Drive not connected yet: the photos stay in Supabase and the normal 30-day rule applies.
        if (!driveOn || !deps.drive) {
          out.waiting++;
          continue;
        }
        // The pen-checked copy (made with the report, or now): it is the copy kept.
        if (deps.ensureChecked && (await deps.ensureChecked(row.id))) {
          await deps.update(row.id, { page_paths: [], archived_at: at });
          await deps.removeFiles(row.page_paths);
          out.kept++;
          continue;
        }
        const pages = await Promise.all(row.page_paths.map((p) => deps.read(p)));
        const name = await deps.nameOf(row.id);
        const id = await deps.drive.upload(name, await makePdf(pages), "application/pdf");
        await deps.update(row.id, { page_paths: [], archived_at: at, drive_file_id: id, drive_name: name });
        await deps.removeFiles(row.page_paths);
        out.kept++;
      } else {
        await deps.update(row.id, { page_paths: [], archived_at: at });
        await deps.removeFiles(row.page_paths);
        out.deleted++;
      }
    } catch (e) {
      console.error("archive", row.id, e);
      out.failed++;
    }
  }
  return out;
}

/** "Roll 12 Riya Patil Science 2026-12-13.pdf" */
export async function copyFileName(
  repo: {
    getCopy(
      id: string,
    ): Promise<
      { student_id: string | null; subject: string | null; subject_name?: string | null; created_at?: string } | null
    >;
    getStudentById(id: string): Promise<{ roll_no: string; display_name: string | null } | null>;
  },
  copyId: string,
  subjectLabel: (s: string) => string,
): Promise<string> {
  const c = await repo.getCopy(copyId);
  const st = c?.student_id ? await repo.getStudentById(c.student_id) : null;
  return fileName([
    st ? `Roll ${st.roll_no}` : "",
    st?.display_name,
    c?.subject_name ?? (c?.subject ? subjectLabel(c.subject) : ""),
    (c?.created_at ?? "").slice(0, 10),
  ]);
}
