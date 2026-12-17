// Worker job for Flairbary Scan: sort a finished scan into copies and send them for marking.

import { hashToken, newToken } from "./accounts.ts";
import { checkCopyLimit } from "./conversation.ts";
import { t } from "./i18n.ts";
import type { JobDeps } from "./jobs.ts";
import { readPages, sortPages } from "./scan.ts";

const STARTED = new Set(["received", "queued", "over_limit"]);

export async function jobScanSort(sessionId: string, final: boolean, deps: JobDeps): Promise<void> {
  const { repo, accounts, ai, media, sender } = deps;
  const scans = deps.scans;
  if (!scans) throw new Error("scan store missing");
  const session = await scans.getSession(sessionId);
  if (!session) return;
  const teacher = await repo.getTeacher(session.teacher_id);
  if (!teacher) return;
  const paper = await repo.getPaper(session.paper_id);
  const now = (deps.now ?? (() => new Date()))();

  // Pages that were uploaded but never read on the phone (no signal until the end): read them here.
  let pages = await scans.pages(session.id);
  const unread = pages.filter((p) => p.uploaded && !p.read_at && !p.removed && !p.assigned_by);
  if (unread.length) {
    const images = await Promise.all(unread.map((p) => media.read(p.path)));
    const tops = await readPages(ai, images);
    for (let i = 0; i < unread.length; i++) {
      await scans.updatePage(session.id, unread[i].seq, { ...tops[i], read_at: now.toISOString() });
    }
    pages = await scans.pages(session.id);
  }

  const roster = await scans.roster(teacher.id, session.division_id, session.batch_id ?? null);
  const res = sortPages(pages, roster, session.division_id ? null : paper?.standard ?? null);
  const bySeq = new Map(pages.map((p) => [p.seq, p]));
  const used = new Set<string>();
  let sent = 0;
  const blocked: { roll: string; msg: string }[] = [];

  for (const c of res.copies) {
    let studentId = c.student_id;
    if (!studentId && c.new_student && c.roll) {
      // Roll number read clearly but not in the class list yet: create the student, as captions do.
      const fields = { board: paper?.board ?? null, standard: paper?.standard ?? null };
      const st = session.division_id
        ? await accounts.upsertDivisionStudent(session.division_id, c.roll, fields)
        : await repo.upsertStudent(teacher.id, c.roll, session.batch_id ?? null, fields);
      if (c.read_name && !st.display_name) await repo.updateStudent(st.id, { display_name: c.read_name });
      studentId = st.id;
    }
    if (!studentId) continue;
    const cp = c.seqs.map((s) => bySeq.get(s)!).filter((p) => p.uploaded);
    if (!cp.length) continue;
    const paths = cp.map((p) => p.path);

    // The copy this student already has from an earlier sort of this scan, if any.
    let copyId: string | null = null;
    for (const id of new Set(cp.map((p) => p.copy_id).filter((x): x is string => Boolean(x)))) {
      const existing = await repo.getCopy(id);
      if (existing?.student_id === studentId) {
        copyId = existing.id;
        const same = existing.page_paths.length === paths.length &&
          existing.page_paths.every((x, i) => x === paths[i]);
        if (!same) {
          // Pages moved after marking started: mark the copy again with the right pages.
          const restart = !STARTED.has(existing.status);
          await repo.updateCopy(existing.id, { page_paths: paths, ...(restart ? { status: "queued" } : {}) });
          if (restart) await repo.enqueue("mark_copy", { copy_id: existing.id });
        }
        break;
      }
    }
    if (!copyId) {
      const copy = await repo.createCopy({
        uploaded_by: session.contact_id,
        source: "teacher",
        paper_id: session.paper_id,
        student_id: studentId,
        page_paths: paths,
      });
      copyId = copy.id;
      const msg = await checkCopyLimit(
        teacher,
        copy.id,
        c.roll ?? "",
        { repo, accounts, now: deps.now, businessNumber: deps.businessNumber },
        session.division_id,
      );
      if (msg) blocked.push({ roll: c.roll ?? "", msg });
      else {
        await repo.updateCopy(copy.id, { status: "queued" });
        await repo.enqueue("mark_copy", { copy_id: copy.id });
        sent++;
      }
    }
    used.add(copyId);
    for (const p of cp) {
      if (p.student_id !== studentId || p.copy_id !== copyId || !p.assigned_by) {
        await scans.updatePage(session.id, p.seq, {
          student_id: studentId,
          assigned_by: p.assigned_by ?? "auto",
          copy_id: copyId,
        });
      }
    }
  }

  // Copies whose pages were all moved away or removed by the teacher.
  for (const id of new Set(pages.map((p) => p.copy_id).filter((x): x is string => Boolean(x)))) {
    if (used.has(id)) continue;
    await repo.updateCopy(id, { page_paths: [], status: "cancelled" });
    for (const p of pages) if (p.copy_id === id) await scans.updatePage(session.id, p.seq, { copy_id: null });
  }

  await scans.updateSession(session.id, { status: "sorted", sorted_at: now.toISOString() });

  const contact = await repo.getContact(session.contact_id);
  if (!contact) return;
  const lang = contact.ui_lang;
  const lines: string[] = [];
  if (!final) {
    // The check-and-fix link is made once, after the first sort, and only sent to the teacher.
    const token = newToken();
    await scans.updateSession(session.id, { review_token_hash: await hashToken(token) });
    const link = `${deps.siteUrl ?? "https://flairbary.in"}/review.html#t=${token}&api=${
      encodeURIComponent(deps.apiBase ?? "")
    }`;
    const count = pages.filter((p) => p.uploaded && !p.removed && !p.not_page).length;
    lines.push(t(lang, "scan_sorted", { label: session.label, pages: count, copies: res.copies.length, sent }));
    if (res.doubts.length) lines.push(t(lang, "scan_doubts", { n: res.doubts.length }));
    if (res.missing.length) {
      const rolls = res.missing.slice(0, 15).map((m) => m.roll).join(", ") + (res.missing.length > 15 ? " …" : "");
      lines.push(t(lang, "scan_missing", { rolls }));
    }
    lines.push(t(lang, "scan_check", { link }));
  }
  if (blocked.length) {
    lines.push(t(lang, "scan_over_limit", { rolls: blocked.map((b) => b.roll).join(", ") }));
    lines.push(blocked[0].msg);
  }
  if (lines.length) await sender.send({ kind: "text", to: contact.wa_id, body: lines.join("\n\n") });
}
