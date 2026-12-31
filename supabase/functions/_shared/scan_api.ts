// Flairbary Scan API, used by website/scan.html (scan link, can be forwarded to a helper) and
// website/review.html (check-and-fix link, teacher only). POST {t: token, action, ...}.

import type { Accounts } from "./accounts.ts";
import type { AIProvider } from "./ai.ts";
import type { Repo } from "./repo.ts";
import {
  cleanRoll,
  matchHeader,
  readTops,
  type RosterEntry,
  type ScanPage,
  type ScanSession,
  sortPages,
} from "./scan.ts";

export interface ScanStore {
  createSession(s: {
    teacher_id: string | null;
    parent_id?: string | null;
    student_id?: string | null; // a parent's scan: every page is this child's
    contact_id: string;
    paper_id: string;
    division_id: string | null;
    batch_id?: string | null;
    label: string;
    scan_token_hash: string;
    expires_at: string;
  }): Promise<ScanSession>;
  findByToken(hash: string): Promise<{ session: ScanSession; role: "scan" | "review" } | null>;
  getSession(id: string): Promise<ScanSession | null>;
  updateSession(id: string, patch: Partial<ScanSession> & { review_token_hash?: string }): Promise<void>;
  pages(sessionId: string): Promise<ScanPage[]>;
  /** Adds pages; a seq that already exists is left as it is (the scanner may retry). */
  addPages(
    sessionId: string,
    rows: { seq: number; path: string; thumb_path: string; new_copy: boolean }[],
  ): Promise<void>;
  updatePage(sessionId: string, seq: number, patch: Partial<ScanPage>): Promise<void>;
  /** The class's students: a division's, a tuition batch's, or (no batch) all the teacher's. */
  roster(teacherId: string, divisionId: string | null, batchId?: string | null): Promise<RosterEntry[]>;
  /** One-time upload links to the private bucket. */
  uploadUrls(paths: string[]): Promise<string[]>;
  /** Short-lived links to view files. */
  viewUrls(paths: string[], seconds: number): Promise<string[]>;
}

export class ScanError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface ScanApiDeps {
  scans: ScanStore;
  repo: Repo;
  accounts: Accounts;
  ai: AIProvider;
  now: Date;
}

export const SCAN_LINK_DAYS = 3;
const REVIEW_DAYS = 14;
const MAX_PAGES = 2500;
const MAX_IMAGE_BASE64 = 1_200_000;

function seqOf(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PAGES) throw new ScanError(400, "bad page number");
  return n;
}

function seqList(v: unknown, max: number): number[] {
  if (!Array.isArray(v) || !v.length || v.length > max) throw new ScanError(400, "bad page list");
  return [...new Set(v.map(seqOf))];
}

function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function pagePaths(session: ScanSession, seq: number) {
  const owner = session.teacher_id ? `t/${session.teacher_id}` : `p/${session.parent_id}`;
  const base = `${owner}/scan/${session.id}/${String(seq).padStart(4, "0")}`;
  return { path: `${base}.jpg`, thumb_path: `${base}_t.jpg` };
}

/** The students pages can belong to: the class's roll list, or for a parent's scan, their one child. */
export async function rosterOf(
  session: ScanSession,
  deps: Pick<ScanApiDeps, "scans" | "repo">,
): Promise<RosterEntry[]> {
  if (session.student_id) {
    const st = await deps.repo.getStudentById(session.student_id);
    return st ? [{ id: st.id, roll: st.roll_no, name: st.display_name ?? null } as RosterEntry] : [];
  }
  return await deps.scans.roster(session.teacher_id ?? "", session.division_id, session.batch_id ?? null);
}

async function reviewData(session: ScanSession, deps: ScanApiDeps) {
  const [pages, roster, paper] = await Promise.all([
    deps.scans.pages(session.id),
    rosterOf(session, deps),
    deps.repo.getPaper(session.paper_id),
  ]);
  const live = pages.filter((p) => p.uploaded);
  const thumbs = live.length ? await deps.scans.viewUrls(live.map((p) => p.thumb_path), 3600) : [];
  return {
    label: session.label,
    status: session.status,
    pages: live.map((p, i) => ({
      seq: p.seq,
      thumb: thumbs[i],
      first_page: p.first_page,
      read_roll: p.read_roll,
      read_name: p.read_name,
      not_page: p.not_page,
      removed: p.removed,
      student_id: p.student_id,
      assigned_by: p.assigned_by,
      in_copy: Boolean(p.copy_id),
    })),
    roster: roster.map((r) => ({ id: r.id, roll: r.roll, name: r.name })),
    sort: sortPages(pages, roster, session.division_id ? null : paper?.standard ?? null),
  };
}

/** Runs one API action for the session the token belongs to. */
export async function scanAction(
  found: { session: ScanSession; role: "scan" | "review" },
  action: string,
  body: Record<string, unknown>,
  deps: ScanApiDeps,
): Promise<unknown> {
  const { session, role } = found;
  const { scans } = deps;
  const created = new Date(session.created_at).getTime();

  if (role === "scan") {
    if (new Date(session.expires_at) < deps.now) throw new ScanError(401, "expired");
    const open = session.status === "open";
    switch (action) {
      case "info": {
        const pages = await scans.pages(session.id);
        return {
          label: session.label,
          status: session.status,
          single: Boolean(session.student_id), // a parent scanning one child's pages
          pages: pages.filter((p) => !p.removed).length,
          next_seq: pages.reduce((m, p) => Math.max(m, p.seq), 0) + 1,
        };
      }
      case "prepare": {
        if (!open) throw new ScanError(409, "finished");
        const items = body.items;
        if (!Array.isArray(items) || !items.length || items.length > 30) throw new ScanError(400, "bad page list");
        const rows = items.map((it: { seq?: unknown; new_copy?: unknown }) => ({
          seq: seqOf(it.seq),
          new_copy: Boolean(it.new_copy),
          ...pagePaths(session, seqOf(it.seq)),
        }));
        await scans.addPages(session.id, rows);
        const urls = await scans.uploadUrls(rows.flatMap((r) => [r.path, r.thumb_path]));
        return { urls: Object.fromEntries(rows.map((r, i) => [r.seq, { full: urls[2 * i], thumb: urls[2 * i + 1] }])) };
      }
      case "uploaded": {
        const seqs = seqList(body.seqs, 30);
        const have = new Set((await scans.pages(session.id)).map((p) => p.seq));
        for (const s of seqs) if (have.has(s)) await scans.updatePage(session.id, s, { uploaded: true });
        return { ok: true };
      }
      case "read": {
        if (!open) throw new ScanError(409, "finished");
        const seqs = Array.isArray(body.seqs) ? body.seqs.map(seqOf) : [];
        if (!seqs.length || seqs.length > 4) throw new ScanError(400, "bad page list");
        const image = String(body.image ?? "");
        if (!image || image.length > MAX_IMAGE_BASE64) throw new ScanError(400, "bad image");
        const pages = new Map((await scans.pages(session.id)).map((p) => [p.seq, p]));
        // Each page is read once; this also stops a forwarded link from being used to run up AI costs.
        if (seqs.some((s) => !pages.has(s) || pages.get(s)!.read_at)) throw new ScanError(409, "already read");
        if (session.student_id) {
          // One child's pages: nothing to read at the top; every page is theirs.
          const at = deps.now.toISOString();
          for (const s of seqs) {
            await scans.updatePage(session.id, s, { student_id: session.student_id, assigned_by: "auto", read_at: at });
          }
          return {
            results: seqs.map((s) => ({
              seq: s,
              first_page: false,
              not_page: false,
              read_roll: null,
              read_name: null,
              match: null,
            })),
          };
        }
        const tops = await readTops(deps.ai, { bytes: b64ToBytes(image), mime: "image/jpeg" }, seqs.length);
        const roster = await rosterOf(session, deps);
        const at = deps.now.toISOString();
        const results = [];
        for (let i = 0; i < seqs.length; i++) {
          const r = tops[i];
          await scans.updatePage(session.id, seqs[i], { ...r, read_at: at });
          const m = r.first_page ? matchHeader({ ...pages.get(seqs[i])!, ...r }, roster) : null;
          results.push({
            seq: seqs[i],
            first_page: r.first_page,
            not_page: r.not_page,
            read_roll: r.read_roll,
            read_name: r.read_name,
            match: m ? { ok: m.ok, roll: m.roll, name: m.name, new_student: m.new_student } : null,
          });
        }
        return { results };
      }
      case "undo": {
        if (!open) throw new ScanError(409, "finished");
        await scans.updatePage(session.id, seqOf(body.seq), { removed: true });
        return { ok: true };
      }
      case "done": {
        if (open) {
          await scans.updateSession(session.id, { status: "sorting" });
          await deps.repo.enqueue("scan_sort", { session_id: session.id });
        }
        return { ok: true };
      }
    }
    throw new ScanError(400, "unknown action");
  }

  // Check-and-fix link.
  if (deps.now.getTime() > created + REVIEW_DAYS * 864e5) throw new ScanError(401, "expired");
  switch (action) {
    case "review":
      return await reviewData(session, deps);
    case "full": {
      const seq = seqOf(body.seq);
      const page = (await scans.pages(session.id)).find((p) => p.seq === seq);
      if (!page) throw new ScanError(404, "no such page");
      return { url: (await scans.viewUrls([page.path], 600))[0] };
    }
    case "assign": {
      const seqs = seqList(body.seqs, 200);
      const have = new Set((await scans.pages(session.id)).map((p) => p.seq));
      if (seqs.some((s) => !have.has(s))) throw new ScanError(404, "no such page");
      let patch: Partial<ScanPage>;
      if (body.remove) patch = { removed: true };
      else if (body.restore) patch = { removed: false, not_page: false };
      else {
        let studentId = typeof body.student_id === "string" ? body.student_id : "";
        const roster = await rosterOf(session, deps);
        if (studentId && !roster.some((r) => r.id === studentId)) throw new ScanError(400, "not in this class");
        if (!studentId) {
          const roll = cleanRoll(String(body.roll ?? ""));
          if (!roll) throw new ScanError(400, "Type the roll number.");
          const paper = await deps.repo.getPaper(session.paper_id);
          const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : null;
          const fields = { board: paper?.board ?? null, standard: paper?.standard ?? null };
          if (!session.teacher_id) throw new ScanError(400, "not in this class");
          const st = session.division_id
            ? await deps.accounts.upsertDivisionStudent(session.division_id, roll, fields)
            : await deps.repo.upsertStudent(session.teacher_id, roll, session.batch_id ?? null, fields);
          if (name && !st.display_name) await deps.repo.updateStudent(st.id, { display_name: name });
          studentId = st.id;
        }
        patch = { student_id: studentId, assigned_by: "teacher", removed: false, not_page: false };
      }
      for (const s of seqs) await scans.updatePage(session.id, s, patch);
      return await reviewData(session, deps);
    }
    case "send": {
      await scans.updateSession(session.id, { status: "sorting" });
      await deps.repo.enqueue("scan_sort", { session_id: session.id, final: true });
      return { ok: true };
    }
  }
  throw new ScanError(400, "unknown action");
}
