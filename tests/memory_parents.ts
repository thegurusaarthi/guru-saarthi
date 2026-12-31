// In-memory ParentStore for tests and the local stand-in server.

import type {
  ChildDetails,
  LinkRequest,
  OwnChild,
  ParentStore,
  UploadRow,
  WaitingPaper,
} from "../supabase/functions/_shared/parent_api.ts";
import type { Board, Subject } from "../supabase/functions/_shared/types.ts";
import type { MemoryRepo } from "./memory_repo.ts";

export class MemoryParents implements ParentStore {
  details = new Map<string, ChildDetails & { parent_id: string }>();
  plans = new Map<string, string>(); // `${parentId}:${studentId}` -> plan code
  coveredBy = new Map<string, string>(); // `${parentId}:${studentId}` -> own student id
  requests: LinkRequest[] = [];
  planRequests: { parent_id: string; student_id: string; plan: string; handled?: boolean }[] = [];
  classes = new Map<string, { kind: "teacher" | "division"; id: string; label: string }>();
  constructor(private repo: MemoryRepo, private now: () => Date = () => new Date()) {}
  async createChild(
    parentId: string,
    f: {
      display_name: string;
      standard: number | null;
      standard_label: string | null;
      board: Board | null;
      track: "school" | "degree";
    },
  ) {
    const s = await this.repo.upsertStudent(`own:${crypto.randomUUID()}`, "self", { ...f } as never);
    const row = this.repo.students.get(s.id)!;
    Object.assign(row, f, { parent_id: parentId, teacher_id: null });
    return { id: s.id };
  }
  async ownChildren(parentId: string) {
    return [...this.repo.students.values()].filter((s) =>
      (s as unknown as { parent_id?: string }).parent_id === parentId
    )
      .map((s): OwnChild => ({
        id: s.id,
        display_name: s.display_name,
        standard: s.standard,
        standard_label: s.standard_label ?? null,
        board: s.board,
        track: s.track ?? "school",
        details: this.details.get(s.id) ?? null,
      }));
  }
  async saveDetails(studentId: string, parentId: string, d: ChildDetails) {
    this.details.set(studentId, { ...d, parent_id: parentId });
  }
  async planOf(parentId: string, studentId: string) {
    return this.plans.get(`${parentId}:${studentId}`) ??
      this.plans.get(`${parentId}:${this.coveredBy.get(`${parentId}:${studentId}`) ?? ""}`) ?? null;
  }
  async createPaper(
    parentId: string,
    f: { board: Board | null; standard: number | null; subject: Subject | null; subject_name: string | null },
  ) {
    const p = await this.repo.createPaper(null as unknown as string, { ...f, parent_id: parentId });
    return { id: p.id };
  }
  async papersWaiting(parentId: string, sinceIso: string) {
    return [...this.repo.papers.values()].filter((p) => {
      const at = (p as { created_at?: string }).created_at ?? this.now().toISOString();
      return p.parent_id === parentId && at >= sinceIso && p.question_image_paths.length &&
        ![...this.repo.copies.values()].some((c) => c.paper_id === p.id && c.status !== "cancelled");
    }).map((p): WaitingPaper => ({
      paper_id: p.id,
      subject: p.subject_name ?? p.subject,
      created_at: (p as { created_at?: string }).created_at ?? this.now().toISOString(),
      question_pages: p.question_image_paths.length,
      key_pages: p.key_image_paths.length,
      read: Boolean(p.scheme?.length),
    }));
  }
  async pulse(parentId: string) {
    const kids = new Set([
      ...this.repo.links.filter((l) => l.parent_id === parentId).map((l) => l.student_id),
      ...[...this.repo.students.values()].filter((s) => (s as unknown as { parent_id?: string }).parent_id === parentId)
        .map((s) => s.id),
    ]);
    const papers = [...this.repo.papers.values()].filter((p) => p.parent_id === parentId);
    const ids = new Set(papers.map((p) => p.id));
    const copies = [...this.repo.copies.values()].filter((c) =>
      (c.student_id && kids.has(c.student_id)) || (c.paper_id && ids.has(c.paper_id))
    );
    return {
      stamp: shortHash(JSON.stringify([
        papers.map((p) => [p.id, p.question_image_paths.length, p.key_image_paths.length, Boolean(p.scheme)]),
        copies.map((c) => [c.id, c.status, c.total, c.report_hold ?? null]),
        kids.size,
        [...this.plans.entries()].filter(([k]) => k.startsWith(`${parentId}:`)),
      ])),
    };
  }
  async uploads(parentId: string, sinceIso: string) {
    return [...this.repo.copies.values()].filter((c) => {
      const p = c.paper_id ? this.repo.papers.get(c.paper_id) : null;
      return p?.parent_id === parentId && (c.created_at ?? "") >= sinceIso && c.status !== "cancelled";
    }).map((c): UploadRow => ({
      copy_id: c.id,
      paper_id: c.paper_id!,
      student_id: c.student_id,
      subject: c.subject_name ?? c.subject ?? null,
      status: c.status,
      total: c.total,
      max_total: c.max_total,
      created_at: c.created_at ?? this.now().toISOString(),
    })).reverse();
  }
  async classByCode(code: string) {
    return this.classes.get(code) ?? null;
  }
  async addLinkRequest(r: Omit<LinkRequest, "id" | "status" | "note" | "created_at">) {
    const row: LinkRequest = {
      ...r,
      id: crypto.randomUUID(),
      status: "pending",
      note: null,
      created_at: this.now().toISOString(),
    };
    this.requests.push(row);
    return { id: row.id };
  }
  async linkRequests(parentId: string) {
    return this.requests.filter((r) => r.parent_id === parentId);
  }
  async addPlanRequest(parent_id: string, student_id: string, plan: string) {
    this.planRequests.push({ parent_id, student_id, plan });
  }
  async openPlanRequests(parentId: string) {
    return this.planRequests.filter((r) => r.parent_id === parentId && !r.handled)
      .map(({ student_id, plan }) => ({ student_id, plan }));
  }
}

/** A short fingerprint, like the database's md5, so pages can send it back. */
function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(16)}${s.length.toString(16)}`;
}
