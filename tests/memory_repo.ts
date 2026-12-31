// In-memory Repo and MediaStore for tests.

import type {
  Copy,
  Correction,
  LinkFields,
  LinkPatch,
  MediaStore,
  Paper,
  ParentLink,
  ParentOfStudent,
  Repo,
} from "../supabase/functions/_shared/repo.ts";
import type { Batch, Board, Contact, Parent, Student, Subject, Teacher } from "../supabase/functions/_shared/types.ts";

let counter = 0;
const id = (p: string) => `${p}_${++counter}`;

export class MemoryRepo implements Repo {
  contacts = new Map<string, Contact>();
  teachers = new Map<string, Teacher>();
  students = new Map<string, Student>();
  parents = new Map<string, Parent>();
  links: {
    parent_id: string;
    student_id: string;
    subjects: Subject[];
    consent_at?: string;
    learning_opt_out: boolean;
    course_subjects: string[];
    keep_year: boolean;
    free_report_used: boolean;
    child_ref: string | null;
    referred_by_parent: string | null;
    joined_via?: "link" | "request" | "own";
    joined_at?: string;
  }[] = [];
  papers = new Map<string, Paper>();
  copies = new Map<string, Copy & { created: number; created_at: string }>();
  corrections: Correction[] = [];
  jobs: { kind: string; payload: Record<string, unknown>; delay?: number }[] = [];
  activeSubs = new Set<string>(); // `${parentId}:${childKey}`, childKey = first student record of the child

  async getOrCreateContact(waId: string, profileName?: string): Promise<Contact> {
    for (const c of this.contacts.values()) if (c.wa_id === waId) return structuredClone(c);
    if (/^\d{10,15}$/.test(waId)) {
      for (const c of this.contacts.values()) {
        if (c.wa_id === `web:${waId}`) {
          c.wa_id = waId;
          return structuredClone(c);
        }
      }
    }
    const c: Contact = {
      id: id("c"),
      wa_id: waId,
      role: null,
      name: profileName ?? null,
      ui_lang: "en",
      state: "new",
      state_data: {},
    };
    this.contacts.set(c.id, c);
    return structuredClone(c);
  }
  async findContactByWaId(waId: string) {
    for (const c of this.contacts.values()) if (c.wa_id === waId) return structuredClone(c);
    return null;
  }
  async getContact(cid: string) {
    const c = this.contacts.get(cid);
    return c ? structuredClone(c) : null;
  }
  async updateContact(cid: string, patch: Partial<Contact>) {
    Object.assign(this.contacts.get(cid)!, structuredClone(patch));
  }

  async createTeacher(contactId: string, f: Partial<Teacher>): Promise<Teacher> {
    const t: Teacher = {
      id: id("t"),
      contact_id: contactId,
      town: f.town ?? null,
      boards: f.boards ?? [],
      standards: f.standards ?? [],
      subjects: f.subjects ?? [],
      referral_code: `REF${counter}`,
      consent_link_code: `code${String(counter).padStart(4, "0")}`,
      plan: "free",
      rules: [],
      institution_id: f.institution_id ?? null,
      current_division_id: null,
      plan_until: null,
      logo_path: null,
      display_name: null,
    };
    // Like the database: given fields win over the defaults.
    for (const [k, v] of Object.entries(f)) {
      if (v !== undefined && k !== "id" && k !== "contact_id") (t as unknown as Record<string, unknown>)[k] = v;
    }
    this.teachers.set(t.id, t);
    return structuredClone(t);
  }
  async getTeacherByContact(contactId: string) {
    for (const t of this.teachers.values()) if (t.contact_id === contactId) return structuredClone(t);
    return null;
  }
  async getTeacher(tid: string) {
    const t = this.teachers.get(tid);
    return t ? structuredClone(t) : null;
  }
  async getTeacherByConsentCode(code: string) {
    for (const t of this.teachers.values()) if (t.consent_link_code === code) return structuredClone(t);
    return null;
  }
  async updateTeacher(tid: string, patch: Partial<Teacher>) {
    Object.assign(this.teachers.get(tid)!, structuredClone(patch));
  }

  async upsertStudent(
    teacherId: string,
    rollNo: string,
    batchId: string | null = null,
    f: Partial<Student> = {},
  ): Promise<Student> {
    const existing = await this.getStudent(teacherId, rollNo, batchId);
    if (existing) {
      const s = this.students.get(existing.id)!;
      for (const [k, v] of Object.entries(f)) {
        if (v !== undefined && v !== null) (s as unknown as Record<string, unknown>)[k] = v;
      }
      return structuredClone(s);
    }
    return this.newStudent({ teacher_id: teacherId, roll_no: rollNo, ...f, batch_id: batchId });
  }
  newStudent(f: Partial<Student> & { roll_no: string }): Student {
    const s: Student = {
      id: id("s"),
      teacher_id: f.teacher_id ?? null,
      division_id: f.division_id ?? null,
      batch_id: f.batch_id ?? null,
      track: f.track ?? "school",
      standard_label: f.standard_label ?? null,
      roll_no: f.roll_no,
      display_name: f.display_name ?? null,
      board: (f.board as Board) ?? null,
      standard: f.standard ?? null,
      handwriting_notes: [],
    };
    this.students.set(s.id, s);
    return structuredClone(s);
  }
  async getStudent(teacherId: string, rollNo: string, batchId: string | null = null) {
    for (const s of this.students.values()) {
      if (s.teacher_id === teacherId && s.roll_no === rollNo && (s.batch_id ?? null) === batchId) {
        return structuredClone(s);
      }
    }
    return null;
  }
  batches = new Map<string, Batch>();
  async listBatches(teacherId: string) {
    return [...this.batches.values()].filter((b) => b.teacher_id === teacherId && !b.archived_at).map((b) => ({
      ...b,
    }));
  }
  async getBatch(bid: string) {
    const b = this.batches.get(bid);
    return b ? { ...b } : null;
  }
  async getBatchByJoinCode(code: string) {
    const b = [...this.batches.values()].find((x) => x.join_code === code && !x.archived_at);
    return b ? { ...b } : null;
  }
  async createBatch(teacherId: string, f: { name: string; standard: number | null; board: Board | null }) {
    const b: Batch = {
      id: id("batch"),
      teacher_id: teacherId,
      ...f,
      join_code: `b${(this.batches.size + 1).toString().padStart(6, "0")}`,
      archived_at: null,
      created_at: new Date(Date.now() + this.batches.size).toISOString(),
    };
    this.batches.set(b.id, b);
    return { ...b };
  }
  async updateBatch(bid: string, patch: Partial<Pick<Batch, "name" | "standard" | "board" | "archived_at">>) {
    Object.assign(this.batches.get(bid)!, patch);
  }
  async adoptIntoBatch(teacherId: string, batchId: string, standard: number | null) {
    for (
      const x of [...this.students.values(), ...this.papers.values()] as {
        teacher_id?: string | null;
        batch_id?: string | null;
        division_id?: string | null;
        standard?: number | null;
      }[]
    ) {
      if (
        x.teacher_id === teacherId && !x.batch_id && !x.division_id && (standard === null || x.standard === standard)
      ) {
        x.batch_id = batchId;
      }
    }
  }
  async getStudentById(sid: string) {
    const s = this.students.get(sid);
    return s ? structuredClone(s) : null;
  }
  async updateStudent(sid: string, patch: Partial<Student>) {
    Object.assign(this.students.get(sid)!, structuredClone(patch));
  }
  async getOrCreateParent(contactId: string): Promise<Parent> {
    const p = await this.getParentByContact(contactId);
    if (p) return p;
    const np: Parent = {
      id: id("p"),
      contact_id: contactId,
      report_lang: "en",
      voice_lang: "mr",
      referral_code: `R${String(counter).padStart(5, "0")}`,
    };
    this.parents.set(np.id, np);
    return structuredClone(np);
  }
  async getParentByContact(contactId: string) {
    for (const p of this.parents.values()) if (p.contact_id === contactId) return structuredClone(p);
    return null;
  }
  async updateParent(pid: string, patch: Partial<Parent>) {
    Object.assign(this.parents.get(pid)!, patch);
  }
  async linkParentStudent(parentId: string, studentId: string, f: LinkFields) {
    this.links.push({
      parent_id: parentId,
      student_id: studentId,
      subjects: f.subjects ?? [],
      consent_at: f.consent_at,
      learning_opt_out: false,
      course_subjects: f.course_subjects ?? [],
      keep_year: false,
      free_report_used: false,
      child_ref: f.child_ref ?? null,
      referred_by_parent: f.referred_by_parent ?? null,
      joined_via: f.joined_via,
      joined_at: new Date().toISOString(),
    });
  }
  async getParentLinks(parentId: string): Promise<ParentLink[]> {
    return this.links.filter((l) => l.parent_id === parentId).map((l) => ({
      student: structuredClone(this.students.get(l.student_id)!),
      subjects: [...l.subjects],
      learning_opt_out: l.learning_opt_out,
      course_subjects: [...l.course_subjects],
      keep_year: l.keep_year,
      free_report_used: l.free_report_used,
      child_ref: l.child_ref,
      referred_by_parent: l.referred_by_parent,
      tests_addon_until: (l as { tests_addon_until?: string | null }).tests_addon_until ?? null,
    }));
  }
  async updateParentLink(parentId: string, studentId: string, patch: LinkPatch) {
    const l = this.links.find((x) => x.parent_id === parentId && x.student_id === studentId);
    if (l) Object.assign(l, structuredClone(patch));
  }
  childKey(parentId: string, studentId: string): string {
    const l = this.links.find((x) => x.parent_id === parentId && x.student_id === studentId);
    return l?.child_ref ?? studentId;
  }
  async getParentsOfStudent(studentId: string): Promise<ParentOfStudent[]> {
    return this.links.filter((l) => l.student_id === studentId).map((l) => {
      const parent = this.parents.get(l.parent_id)!;
      return {
        parent: structuredClone(parent),
        wa_id: this.contacts.get(parent.contact_id)!.wa_id,
        subjects: [...l.subjects],
        subscribed: this.activeSubs.has(`${l.parent_id}:${studentId}`),
        learning_opt_out: l.learning_opt_out,
        course_subjects: [...l.course_subjects],
        keep_year: l.keep_year,
        free_report_used: l.free_report_used,
        last_inbound_at: this.contacts.get(parent.contact_id)!.last_inbound_at ?? null,
      };
    });
  }

  async createPaper(teacherId: string, f: Partial<Paper>): Promise<Paper> {
    const p: Paper = {
      id: id("paper"),
      teacher_id: teacherId,
      board: f.board ?? null,
      standard: f.standard ?? null,
      subject: f.subject ?? null,
      question_image_paths: f.question_image_paths ?? [],
      key_image_paths: f.key_image_paths ?? [],
      scheme: f.scheme ?? null,
      scheme_approved: false,
      division_id: f.division_id ?? null,
      batch_id: f.batch_id ?? null,
      subject_name: f.subject_name ?? null,
      title: f.title ?? null,
      ...(f.parent_id ? { parent_id: f.parent_id } : {}),
    };
    this.papers.set(p.id, p);
    return structuredClone(p);
  }
  async getPaper(pid: string) {
    const p = this.papers.get(pid);
    return p ? structuredClone(p) : null;
  }
  async updatePaper(pid: string, patch: Partial<Paper>) {
    Object.assign(this.papers.get(pid)!, structuredClone(patch));
  }
  async deleteStudent(sid: string) {
    this.students.delete(sid);
  }
  async deletePaper(pid: string) {
    this.papers.delete(pid);
  }
  async latestPaper(teacherId: string, batchId?: string | null) {
    const all = [...this.papers.values()].filter((p) =>
      p.teacher_id === teacherId && (!batchId || p.batch_id === batchId)
    );
    return all.length ? structuredClone(all[all.length - 1]) : null;
  }
  async createCopy(f: Partial<Copy> & { uploaded_by: string }): Promise<Copy> {
    const c = {
      id: id("copy"),
      paper_id: f.paper_id ?? null,
      student_id: f.student_id ?? null,
      uploaded_by: f.uploaded_by,
      source: f.source ?? "teacher",
      subject: f.subject ?? null,
      page_paths: f.page_paths ?? [],
      status: "received",
      reading_a: null,
      reading_b: null,
      disagreements: null,
      result: null,
      total: null,
      max_total: null,
      subject_name: f.subject_name ?? null,
      quota_scope: null,
      priority: "instant",
      mini_test_id: f.mini_test_id ?? null,
      created: ++counter,
      created_at: f.created_at ?? new Date(Date.UTC(2026, 11, 1) + counter * 60_000).toISOString(),
    } as Copy & { created: number; created_at: string };
    this.copies.set(c.id, c);
    return structuredClone(c);
  }
  async heldCopies(paperId: string) {
    return [...this.copies.values()].filter((c) => c.paper_id === paperId && c.report_hold === "teacher" && c.result);
  }
  async getCopy(cid: string) {
    const c = this.copies.get(cid);
    return c ? structuredClone(c) : null;
  }
  async updateCopy(cid: string, patch: Partial<Copy>) {
    Object.assign(this.copies.get(cid)!, structuredClone(patch), { updated_at: this.copyClock() });
  }
  /** When copies were last changed: a test can set the clock; otherwise a time that moves on with every change. */
  clock: (() => Date) | null = null;
  private ticks = 0;
  private copyClock() {
    return (this.clock ? this.clock() : new Date(Date.UTC(2027, 0, 1) + ++this.ticks * 1000)).toISOString();
  }
  async copiesOfPaper(paperId: string) {
    return [...this.copies.values()].filter((c) => c.paper_id === paperId).sort((a, b) => a.created - b.created)
      .map((c) => structuredClone(c));
  }
  async claimUntold(paperId: string, at: string) {
    const out = [];
    for (const c of this.copies.values()) {
      if (c.paper_id !== paperId || c.teacher_told_at || !c.result || !["done", "needs_teacher"].includes(c.status)) {
        continue;
      }
      c.teacher_told_at = at;
      out.push(structuredClone(c));
    }
    return out;
  }
  async latestCopyForStudent(studentId: string) {
    const all = [...this.copies.values()].filter((c) => c.student_id === studentId).sort((a, b) =>
      a.created - b.created
    );
    return all.length ? structuredClone(all[all.length - 1]) : null;
  }

  async saveCorrection(c: Correction) {
    this.corrections.push(structuredClone(c));
  }
  async findSimilarCorrections(q: { subject: Subject | null; question_type: string }, limit: number) {
    return this.corrections.filter((c) => c.subject === q.subject && c.question_type === q.question_type).slice(-limit);
  }
  async hasActiveSubscription(parentId: string, studentId: string) {
    return this.activeSubs.has(`${parentId}:${studentId}`);
  }
  async enqueue(kind: string, payload: Record<string, unknown>, delaySeconds = 0) {
    this.jobs.push({ kind, payload, ...(delaySeconds ? { delay: delaySeconds } : {}) });
  }
}

export class MemoryMedia implements MediaStore {
  files = new Map<string, { bytes: Uint8Array; mime: string }>();
  async saveWhatsAppMedia(mediaId: string, folder: string) {
    const path = `${folder}/${mediaId}.jpg`;
    this.files.set(path, { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg" });
    return path;
  }
  async read(path: string) {
    const f = this.files.get(path);
    if (!f) throw new Error(`no file ${path}`);
    return f;
  }
}
