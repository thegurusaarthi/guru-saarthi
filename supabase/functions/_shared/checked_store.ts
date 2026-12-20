// Making, keeping and linking pen-checked copies.
//   - Made once a copy is checked (and again when a teacher's correction changes the marks).
//   - Kept in Flairbary's Google Drive; until Drive is connected, in Supabase storage (checked/<copy id>.pdf).
//   - Opened from a short link, https://flairbary.in/c/<code>, that works as long as the copy is kept.
// Families on a plan get it with every report; parents without a plan once, with their first full report.

import type { DriveStore } from "./drive.ts";
import type { Copy, MediaStore, Repo } from "./repo.ts";
import { checkedCopyPdf } from "./checked_copy.ts";
import type { MarkingResult } from "./types.ts";
import { fileName } from "./files.ts";
import { subjectName } from "./i18n.ts";

/** Short link codes: no look-alike letters (0/O, 1/l/I), 10 letters, about 10^17 possibilities. */
const ALPHABET = "23456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
export function newCode(len = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}
export const CODE_RE = /^[2-9a-km-zA-HJ-NP-Z]{8,16}$/;

/** Which marks a pen-checked copy shows: it is redrawn when they change. */
export async function resultHash(r: MarkingResult): Promise<string> {
  const key = JSON.stringify([r.total, r.max_total, r.marks.map((m) => [m.q, m.awarded, m.max, m.counted ?? true])]);
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return [...d.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface CopyLinks {
  /** The copy's code, made on first use. */
  codeFor(copyId: string): Promise<string>;
  copyOf(code: string): Promise<string | null>;
}

/** Private files in Supabase storage (the "copies" bucket). */
export interface CheckedFiles {
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  remove(paths: string[]): Promise<void>;
  signedUrl(path: string, seconds: number): Promise<string>;
}

export interface CheckedDeps {
  repo: Repo;
  media: MediaStore;
  drive: DriveStore | null;
  files: CheckedFiles;
  links: CopyLinks;
  siteUrl: string;
  /** Child, subject and date for the copy's heading, and the school or class name for its footer. */
  describe(copy: Copy): Promise<{ child: string; subject: string; date: string; brand: string | null; file: string }>;
}

/** True when the copy can be drawn with red-pen notes (families on a plan, free tastes, trials). */
export function hasPens(copy: Copy): boolean {
  return Boolean(copy.result && copy.reading_a?.some((r) => r.where));
}

/**
 * Makes (or remakes) the pen-checked PDF when it is missing or shows old marks. Returns false when it can't be
 * made: no red-pen positions, or the photos are already gone.
 */
export async function ensureChecked(copyId: string, d: CheckedDeps, opts: { taste?: boolean } = {}): Promise<boolean> {
  const copy = await d.repo.getCopy(copyId);
  if (!copy?.result || !hasPens(copy)) return false;
  const hash = await resultHash(copy.result);
  const have = Boolean(copy.drive_file_id || copy.checked_path);
  const driveOn = d.drive ? await d.drive.connected().catch(() => false) : false;
  // Made before Drive was connected: drawn again into Drive while the photos are still here.
  const moveToDrive = driveOn && !copy.drive_file_id && copy.page_paths.length > 0;
  if (have && copy.checked_for === hash && !moveToDrive) {
    // Already made for a free taste, and now a family on a plan gets it too: keep it the normal time.
    if (copy.checked_taste && !opts.taste) await d.repo.updateCopy(copyId, { checked_taste: false });
    return true;
  }
  if (!copy.page_paths.length) return have; // photos gone: the last copy made stays
  const pages = await Promise.all(copy.page_paths.map((p) => d.media.read(p)));
  const about = await d.describe(copy);
  const pdf = await checkedCopyPdf({
    pages,
    result: copy.result,
    reading: copy.reading_a,
    child: about.child,
    subject: about.subject,
    date: about.date,
    brand: about.brand,
  });
  const at = new Date().toISOString();
  const patch: Partial<Copy> = { checked_at: at, checked_for: hash, checked_taste: Boolean(opts.taste) };
  if (driveOn && d.drive) {
    const id = await d.drive.upload(about.file, pdf, "application/pdf");
    if (copy.drive_file_id && copy.drive_file_id !== id) {
      await d.drive.remove(copy.drive_file_id).catch((e) => console.error("old checked copy not removed", copyId, e));
    }
    if (copy.checked_path) await d.files.remove([copy.checked_path]).catch(() => {});
    Object.assign(patch, { drive_file_id: id, drive_name: about.file, checked_path: null });
  } else {
    const path = `checked/${copyId}.pdf`;
    await d.files.put(path, pdf, "application/pdf");
    Object.assign(patch, { checked_path: path });
  }
  await d.repo.updateCopy(copyId, patch);
  return true;
}

/** A teacher or parent opening the pen-checked copy on the website: made now if needed. */
export async function linkForView(copyId: string, d: CheckedDeps): Promise<string | null> {
  const copy = await d.repo.getCopy(copyId);
  if (!copy?.student_id) return null;
  const planned = (await d.repo.getParentsOfStudent(copy.student_id)).some((p) => p.subscribed);
  return (await ensureChecked(copyId, d, { taste: !planned })) ? await checkedLink(copyId, d) : null;
}

/** The short link to a copy's pen-checked PDF. */
export async function checkedLink(copyId: string, d: Pick<CheckedDeps, "links" | "siteUrl">): Promise<string> {
  return `${d.siteUrl.replace(/\/$/, "")}/c/${await d.links.codeFor(copyId)}`;
}

/** What a short link opens: a file in Drive, a file in Supabase storage, or nothing (no longer kept). */
export async function resolveCode(
  code: string,
  d: Pick<CheckedDeps, "repo" | "links" | "files" | "describe">,
): Promise<{ drive: string; name: string } | { url: string; name: string } | null> {
  if (!CODE_RE.test(code)) return null;
  const copyId = await d.links.copyOf(code);
  const copy = copyId ? await d.repo.getCopy(copyId) : null;
  if (!copy) return null;
  const name = copy.drive_name ?? (await d.describe(copy)).file;
  if (copy.drive_file_id) return { drive: copy.drive_file_id, name };
  if (copy.checked_path) return { url: await d.files.signedUrl(copy.checked_path, 120), name };
  return null;
}

/** Heading, footer and file name of a pen-checked copy. */
export async function describeCopy(
  copy: Copy,
  repo: Pick<Repo, "getStudentById" | "getPaper" | "getTeacher">,
  institutionName: (divisionId: string) => Promise<string | null>,
): Promise<{ child: string; subject: string; date: string; brand: string | null; file: string }> {
  const st = copy.student_id ? await repo.getStudentById(copy.student_id) : null;
  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const lang = copy.result?.pen_lang ?? "en";
  const subj = paper?.subject ?? copy.subject ?? null;
  const subject = paper?.subject_name ?? copy.subject_name ?? (subj ? subjectName(lang, subj) : "");
  const when = new Date(new Date(copy.created_at ?? Date.now()).getTime() + 5.5 * 3600e3);
  const date = `${when.getUTCDate()} ${
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][when.getUTCMonth()]
  } ${when.getUTCFullYear()}`;
  let brand: string | null = null;
  if (st?.division_id) brand = await institutionName(st.division_id);
  else if (paper?.teacher_id) brand = (await repo.getTeacher(paper.teacher_id))?.display_name ?? null;
  const child = st ? [st.display_name, `Roll ${st.roll_no}`].filter(Boolean).join(", ") : "";
  const file = fileName([
    st?.display_name ?? (st ? `Roll ${st.roll_no}` : ""),
    paper?.subject_name ?? copy.subject_name ?? (subj ? subjectName("en", subj) : ""),
    (copy.created_at ?? "").slice(0, 10),
    "checked",
  ]);
  return { child, subject, date, brand, file };
}
