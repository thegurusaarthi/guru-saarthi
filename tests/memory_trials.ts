// In-memory TrialStore for tests and the local stand-in server.

import type { Trial, TrialStore } from "../supabase/functions/_shared/trials.ts";
import type { MemoryRepo } from "./memory_repo.ts";
import type { MemoryScans } from "./memory_scan.ts";
import type { MemoryAccounts } from "./memory_accounts.ts";

export class MemTrials implements TrialStore {
  rows = new Map<string, Trial>();
  links = new Map<string, { trial_id: string; expires_at: string }>();
  /** created_at of papers made without one (tests use a fixed clock). */
  paperDates = new Map<string, string>();
  /** Trial plans given to families: like subscriptions with provider 'trial'. */
  subs: { trial_id: string; parent_id: string; student_id: string; until: string; ended: boolean }[] = [];
  constructor(
    private repo: MemoryRepo,
    private scans: MemoryScans,
    private now: () => Date = () => new Date(),
    private accounts?: MemoryAccounts,
  ) {}
  async create(t: Parameters<TrialStore["create"]>[0]) {
    const row: Trial = { ...t, id: crypto.randomUUID(), created_at: t.starts_at, ended_at: null };
    this.rows.set(row.id, row);
    return row;
  }
  async get(id: string) {
    return this.rows.get(id) ?? null;
  }
  async list() {
    return [...this.rows.values()];
  }
  async update(id: string, p: Partial<Trial>) {
    Object.assign(this.rows.get(id)!, p);
  }
  async saveLink(h: string, trial_id: string, _c: string, expires_at: string) {
    this.links.set(h, { trial_id, expires_at });
  }
  async findLink(h: string) {
    return this.links.get(h) ?? null;
  }
  async setLinksExpiry(id: string, e: string) {
    for (const l of this.links.values()) if (l.trial_id === id) l.expires_at = e;
  }
  async dropLinks(id: string) {
    for (const [k, l] of this.links) if (l.trial_id === id) this.links.delete(k);
  }
  async students(tid: string, divisionId?: string | null, batchId?: string | null) {
    return [...this.repo.students.values()]
      .filter((s) =>
        divisionId ? s.division_id === divisionId : s.teacher_id === tid && (!batchId || s.batch_id === batchId)
      )
      .map((s) => ({ id: s.id, roll_no: s.roll_no, display_name: s.display_name }));
  }
  async parentsOf(studentIds: string[]) {
    const ids = new Set(studentIds);
    return this.repo.links.filter((l) => ids.has(l.student_id)).map((l) => {
      const parent = [...this.repo.parents.values()].find((p) => p.id === l.parent_id)!;
      const c = this.repo.contacts.get(parent.contact_id)!;
      return {
        student_id: l.student_id,
        name: c.name,
        wa_id: c.wa_id,
        joined_at: l.joined_at ?? "2027-01-01T00:00:00Z",
        joined_via: l.joined_via ?? null,
      };
    });
  }
  async papers(tid: string, limit = 20, cls?: { division_id?: string | null; batch_id?: string | null }) {
    return [...this.repo.papers.values()].filter((p) =>
      p.teacher_id === tid &&
      (cls?.division_id ? p.division_id === cls.division_id : !cls?.batch_id || p.batch_id === cls.batch_id)
    )
      .map((p) => {
        const created = (p as { created_at?: string }).created_at ?? this.paperDates.get(p.id) ??
          this.now().toISOString();
        this.paperDates.set(p.id, created);
        return { ...p, created_at: created };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
  }
  async copies(pid: string) {
    return [...this.repo.copies.values()].filter((c) => c.paper_id === pid).map((c) => ({
      id: c.id,
      student_id: c.student_id,
      status: c.status,
      total: c.total,
      max_total: c.max_total,
      result: c.result,
      page_paths: c.page_paths,
      created_at: c.created_at ?? this.now().toISOString(),
      report_hold: c.report_hold ?? null,
      checked_at: c.checked_at ?? null,
    }));
  }
  async sessions(tid: string, _limit = 20, cls?: { division_id?: string | null; batch_id?: string | null }) {
    return [...this.scans.sessions.values()].filter((s) =>
      s.teacher_id === tid &&
      (cls?.division_id ? s.division_id === cls.division_id : !cls?.batch_id || s.batch_id === cls.batch_id)
    );
  }
  async scanCounts(sessionIds: string[]) {
    const out = new Map<string, { pages: number; copies: number }>();
    for (const id of sessionIds) {
      const rows = this.scans.pageRows.get(id) ?? [];
      out.set(id, {
        pages: rows.filter((p) => p.uploaded && !p.removed && !p.not_page).length,
        copies: new Set(rows.filter((p) => p.copy_id && !p.removed).map((p) => p.copy_id)).size,
      });
    }
    return out;
  }
  async classPulse(tid: string, divisionId: string | null, batchId: string | null) {
    const cls = { division_id: divisionId, batch_id: batchId };
    const papers = await this.papers(tid, 30, cls);
    const ids = new Set(papers.map((p) => p.id));
    const copies = [...this.repo.copies.values()].filter((c) => c.paper_id && ids.has(c.paper_id));
    const sessions = await this.sessions(tid, 20, cls);
    const pages = sessions.flatMap((x) => this.scans.pageRows.get(x.id) ?? []);
    const roll = new Set((await this.students(tid, divisionId, batchId)).map((x) => x.id));
    const stamp = shortHash(JSON.stringify([
      papers.map((p) => [
        p.id,
        p.scheme,
        p.scheme_approved,
        p.question_image_paths.length,
        p.key_image_paths.length,
        p.subject,
        p.subject_name,
      ]),
      copies.map((c) => [c.id, c.status, c.total, c.report_hold ?? null, c.checked_at ?? null]),
      sessions.map((x) => [x.id, x.status]),
      pages.map((x) => [x.seq, x.uploaded, x.removed, x.copy_id, x.student_id]),
      roll.size,
      this.repo.links.filter((l) => roll.has(l.student_id)).length,
    ]));
    return {
      stamp,
      to_confirm: copies.filter((c) => c.status === "needs_teacher").length,
      checking: copies.filter((c) => ["received", "queued", "reading", "marking", "batch_wait"].includes(c.status))
        .length,
    };
  }
  async copyCount(tid: string) {
    const ids = new Set((await this.papers(tid)).map((p) => p.id));
    return [...this.repo.copies.values()].filter((c) => c.paper_id && ids.has(c.paper_id)).length;
  }
  async cover(trialId: string) {
    const t = this.rows.get(trialId);
    if (!t || t.ended_at || new Date(t.ends_at) <= this.now()) return 0;
    let n = 0;
    for (const l of this.repo.links) {
      const st = this.repo.students.get(l.student_id);
      const div = st?.division_id ? this.accounts?.divisions.get(st.division_id) : null;
      const covered = (t.kind === "class" && st?.teacher_id === t.teacher_id) ||
        (t.kind === "school" && div?.institution_id === t.institution_id) ||
        (t.kind === "parent" && l.parent_id === t.parent_id);
      if (!covered) continue;
      if (this.subs.some((x) => x.trial_id === t.id && x.parent_id === l.parent_id && x.student_id === l.student_id)) {
        continue;
      }
      this.subs.push({
        trial_id: t.id,
        parent_id: l.parent_id,
        student_id: l.student_id,
        until: t.ends_at,
        ended: false,
      });
      this.repo.activeSubs.add(`${l.parent_id}:${l.student_id}`);
      n++;
    }
    return n;
  }
  async setCover(trialId: string, until: string, ended: boolean) {
    for (const x of this.subs.filter((x) => x.trial_id === trialId)) {
      x.until = until;
      x.ended = ended;
      if (ended) this.repo.activeSubs.delete(`${x.parent_id}:${x.student_id}`);
      else this.repo.activeSubs.add(`${x.parent_id}:${x.student_id}`);
    }
  }
  async coveredCount(trialId: string) {
    return this.subs.filter((x) => x.trial_id === trialId).length;
  }
  async institution(id: string) {
    const i = this.accounts?.institutions.get(id);
    return i
      ? {
        id: i.id,
        name: i.name,
        kind: i.kind,
        admin_contact_id: i.admin_contact_id,
        trial_until: i.trial_until ?? null,
      }
      : null;
  }
  async setInstitutionTrial(id: string, until: string | null) {
    const i = this.accounts?.institutions.get(id);
    if (i) i.trial_until = until;
  }
  async institutions() {
    return [...(this.accounts?.institutions.values() ?? [])].map((i) => ({
      id: i.id,
      name: i.name,
      town: null,
      kind: i.kind,
    }));
  }
  async findParent(v: string) {
    const d = v.replace(/\D/g, "");
    const phone = d.length === 10 ? `91${d}` : d;
    const c = [...this.repo.contacts.values()].find((c) => c.wa_id === phone || c.wa_id === `web:${phone}`);
    const p = c ? [...this.repo.parents.values()].find((p) => p.contact_id === c.id) : null;
    return p && c ? { parent_id: p.id, contact_id: c.id, name: c.name ?? null } : null;
  }
}

/** A short fingerprint, like the database's md5, so pages can send it back. */
function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(16)}${s.length.toString(16)}`;
}
