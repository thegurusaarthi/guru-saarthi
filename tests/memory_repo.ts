// In-memory Repo and MediaStore for tests.

import type { Copy, Correction, MediaStore, Paper, ParentLink, Repo } from "../supabase/functions/_shared/repo.ts";
import type { Board, Contact, Parent, Student, Subject, Teacher } from "../supabase/functions/_shared/types.ts";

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
  }[] = [];
  papers = new Map<string, Paper>();
  copies = new Map<string, Copy & { created: number }>();
  corrections: Correction[] = [];
  jobs: { kind: string; payload: Record<string, unknown> }[] = [];
  activeSubs = new Set<string>(); // `${parentId}:${studentId}`

  async getOrCreateContact(waId: string, profileName?: string): Promise<Contact> {
    for (const c of this.contacts.values()) if (c.wa_id === waId) return structuredClone(c);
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
    };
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

  async upsertStudent(teacherId: string, rollNo: string, f: Partial<Student> = {}): Promise<Student> {
    const existing = await this.getStudent(teacherId, rollNo);
    if (existing) {
      const s = this.students.get(existing.id)!;
      for (const [k, v] of Object.entries(f)) {
        if (v !== undefined && v !== null) (s as unknown as Record<string, unknown>)[k] = v;
      }
      return structuredClone(s);
    }
    const s: Student = {
      id: id("s"),
      teacher_id: teacherId,
      roll_no: rollNo,
      display_name: f.display_name ?? null,
      board: (f.board as Board) ?? null,
      standard: f.standard ?? null,
      handwriting_notes: [],
    };
    this.students.set(s.id, s);
    return structuredClone(s);
  }
  async getStudent(teacherId: string, rollNo: string) {
    for (const s of this.students.values()) {
      if (s.teacher_id === teacherId && s.roll_no === rollNo) return structuredClone(s);
    }
    return null;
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
    const np: Parent = { id: id("p"), contact_id: contactId, report_lang: "en", voice_lang: "mr" };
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
  async linkParentStudent(parentId: string, studentId: string, f: { subjects?: Subject[]; consent_at?: string }) {
    this.links.push({
      parent_id: parentId,
      student_id: studentId,
      subjects: f.subjects ?? [],
      consent_at: f.consent_at,
      learning_opt_out: false,
    });
  }
  async getParentLinks(parentId: string): Promise<ParentLink[]> {
    return this.links.filter((l) => l.parent_id === parentId).map((l) => ({
      student: structuredClone(this.students.get(l.student_id)!),
      subjects: [...l.subjects],
      learning_opt_out: l.learning_opt_out,
    }));
  }
  async updateParentLink(
    parentId: string,
    studentId: string,
    patch: { subjects?: Subject[]; learning_opt_out?: boolean },
  ) {
    const l = this.links.find((x) => x.parent_id === parentId && x.student_id === studentId);
    if (l) Object.assign(l, patch);
  }
  async getParentsOfStudent(studentId: string) {
    return this.links.filter((l) => l.student_id === studentId).map((l) => {
      const parent = this.parents.get(l.parent_id)!;
      return {
        parent: structuredClone(parent),
        wa_id: this.contacts.get(parent.contact_id)!.wa_id,
        subjects: [...l.subjects],
        subscribed: this.activeSubs.has(`${l.parent_id}:${studentId}`),
        learning_opt_out: l.learning_opt_out,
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
  async latestPaper(teacherId: string) {
    const all = [...this.papers.values()].filter((p) => p.teacher_id === teacherId);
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
      created: ++counter,
    } as Copy & { created: number };
    this.copies.set(c.id, c);
    return structuredClone(c);
  }
  async getCopy(cid: string) {
    const c = this.copies.get(cid);
    return c ? structuredClone(c) : null;
  }
  async updateCopy(cid: string, patch: Partial<Copy>) {
    Object.assign(this.copies.get(cid)!, structuredClone(patch));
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
  async enqueue(kind: string, payload: Record<string, unknown>) {
    this.jobs.push({ kind, payload });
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
