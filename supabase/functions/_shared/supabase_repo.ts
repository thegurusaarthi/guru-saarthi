// Supabase implementation of Repo and MediaStore (server-side, service role key).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Copy, Correction, MediaStore, Paper, ParentLink, Repo } from "./repo.ts";
import type { Board, Contact, Parent, Student, Subject, Teacher } from "./types.ts";
import type { WhatsAppClient } from "./whatsapp.ts";

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export class SupabaseRepo implements Repo {
  constructor(private db: SupabaseClient) {}

  async getOrCreateContact(waId: string, profileName?: string): Promise<Contact> {
    const found = must(await this.db.from("contacts").select("*").eq("wa_id", waId).maybeSingle());
    if (found) return found as Contact;
    return must(
      await this.db.from("contacts").upsert({ wa_id: waId, name: profileName ?? null }, { onConflict: "wa_id" })
        .select("*").single(),
    ) as Contact;
  }
  async getContact(id: string) {
    return must(await this.db.from("contacts").select("*").eq("id", id).maybeSingle()) as Contact | null;
  }
  async updateContact(id: string, patch: Partial<Contact>) {
    must(await this.db.from("contacts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id));
  }

  async createTeacher(contactId: string, f: Partial<Teacher>) {
    return must(await this.db.from("teachers").insert({ contact_id: contactId, ...f }).select("*").single()) as Teacher;
  }
  async getTeacherByContact(contactId: string) {
    return must(await this.db.from("teachers").select("*").eq("contact_id", contactId).maybeSingle()) as Teacher | null;
  }
  async getTeacher(id: string) {
    return must(await this.db.from("teachers").select("*").eq("id", id).maybeSingle()) as Teacher | null;
  }
  async getTeacherByConsentCode(code: string) {
    return must(await this.db.from("teachers").select("*").eq("consent_link_code", code).maybeSingle()) as
      | Teacher
      | null;
  }
  async updateTeacher(id: string, patch: Partial<Teacher>) {
    must(await this.db.from("teachers").update(patch).eq("id", id));
  }

  async upsertStudent(teacherId: string, rollNo: string, f: Partial<Student> = {}) {
    const existing = await this.getStudent(teacherId, rollNo);
    const clean = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null));
    if (existing) {
      if (Object.keys(clean).length) must(await this.db.from("students").update(clean).eq("id", existing.id));
      return { ...existing, ...clean } as Student;
    }
    return must(
      await this.db.from("students").insert({ teacher_id: teacherId, roll_no: rollNo, ...clean }).select("*").single(),
    ) as Student;
  }
  async getStudent(teacherId: string, rollNo: string) {
    return must(
      await this.db.from("students").select("*").eq("teacher_id", teacherId).eq("roll_no", rollNo).maybeSingle(),
    ) as Student | null;
  }
  async getStudentById(id: string) {
    return must(await this.db.from("students").select("*").eq("id", id).maybeSingle()) as Student | null;
  }
  async updateStudent(id: string, patch: Partial<Student>) {
    must(await this.db.from("students").update(patch).eq("id", id));
  }
  async getOrCreateParent(contactId: string) {
    const p = await this.getParentByContact(contactId);
    if (p) return p;
    return must(
      await this.db.from("parents").upsert({ contact_id: contactId }, { onConflict: "contact_id" }).select("*")
        .single(),
    ) as Parent;
  }
  async getParentByContact(contactId: string) {
    return must(await this.db.from("parents").select("*").eq("contact_id", contactId).maybeSingle()) as Parent | null;
  }
  async updateParent(id: string, patch: Partial<Parent>) {
    must(await this.db.from("parents").update(patch).eq("id", id));
  }
  async linkParentStudent(
    parentId: string,
    studentId: string,
    f: { subjects?: Subject[]; consent_at?: string; consent_text_version?: string },
  ) {
    must(
      await this.db.from("parent_students").upsert(
        { parent_id: parentId, student_id: studentId, ...f },
        { onConflict: "parent_id,student_id" },
      ),
    );
  }
  async getParentLinks(parentId: string): Promise<ParentLink[]> {
    const rows = must(
      await this.db.from("parent_students").select("subjects, learning_opt_out, students(*)").eq("parent_id", parentId),
    ) as unknown as { subjects: Subject[]; learning_opt_out: boolean; students: Student }[];
    return rows.map((r) => ({ student: r.students, subjects: r.subjects, learning_opt_out: r.learning_opt_out }));
  }
  async updateParentLink(
    parentId: string,
    studentId: string,
    patch: { subjects?: Subject[]; learning_opt_out?: boolean },
  ) {
    must(await this.db.from("parent_students").update(patch).eq("parent_id", parentId).eq("student_id", studentId));
  }
  async getParentsOfStudent(studentId: string) {
    const rows = must(
      await this.db.from("parent_students")
        .select("subjects, learning_opt_out, parents(*, contacts(wa_id))")
        .eq("student_id", studentId),
    ) as unknown as {
      subjects: Subject[];
      learning_opt_out: boolean;
      parents: Parent & { contacts: { wa_id: string } };
    }[];
    const out = [];
    for (const r of rows) {
      const { contacts, ...parent } = r.parents;
      out.push({
        parent,
        wa_id: contacts.wa_id,
        subjects: r.subjects,
        subscribed: await this.hasActiveSubscription(parent.id, studentId),
        learning_opt_out: r.learning_opt_out,
      });
    }
    return out;
  }

  async createPaper(teacherId: string, f: Partial<Paper>) {
    return must(await this.db.from("papers").insert({ teacher_id: teacherId, ...f }).select("*").single()) as Paper;
  }
  async getPaper(id: string) {
    return must(await this.db.from("papers").select("*").eq("id", id).maybeSingle()) as Paper | null;
  }
  async updatePaper(id: string, patch: Partial<Paper>) {
    must(await this.db.from("papers").update(patch).eq("id", id));
  }
  async latestPaper(teacherId: string) {
    return must(
      await this.db.from("papers").select("*").eq("teacher_id", teacherId).order("created_at", { ascending: false })
        .limit(1).maybeSingle(),
    ) as Paper | null;
  }
  async createCopy(f: Partial<Copy> & { uploaded_by: string }) {
    return must(await this.db.from("copies").insert(f).select("*").single()) as Copy;
  }
  async getCopy(id: string) {
    return must(await this.db.from("copies").select("*").eq("id", id).maybeSingle()) as Copy | null;
  }
  async updateCopy(id: string, patch: Partial<Copy>) {
    must(await this.db.from("copies").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id));
  }
  async latestCopyForStudent(studentId: string) {
    return must(
      await this.db.from("copies").select("*").eq("student_id", studentId).order("created_at", { ascending: false })
        .limit(1).maybeSingle(),
    ) as Copy | null;
  }

  async saveCorrection(c: Correction) {
    must(await this.db.from("corrections").insert(c));
  }
  /** v1: most recent corrections for the same board, standard band, subject and question type.
   *  The `embedding` column is ready for similarity search once enough data exists. */
  async findSimilarCorrections(
    q: { board: Board | null; standard: number | null; subject: Subject | null; question_type: string },
    limit: number,
  ) {
    let query = this.db.from("corrections").select("*").eq("question_type", q.question_type);
    if (q.subject) query = query.eq("subject", q.subject);
    if (q.board) query = query.eq("board", q.board);
    if (q.standard) query = query.gte("standard", q.standard - 1).lte("standard", q.standard + 1);
    return must(await query.order("created_at", { ascending: false }).limit(limit)) as Correction[];
  }

  async hasActiveSubscription(parentId: string, studentId: string) {
    const rows = must(
      await this.db.from("subscriptions").select("id").eq("parent_id", parentId).eq("student_id", studentId)
        .in("status", ["active", "cancelled"]).gt("current_period_end", new Date().toISOString()).limit(1),
    ) as unknown[];
    return rows.length > 0;
  }

  async enqueue(kind: string, payload: Record<string, unknown>, delaySeconds = 0) {
    must(
      await this.db.from("jobs").insert({
        kind,
        payload,
        run_after: new Date(Date.now() + delaySeconds * 1000).toISOString(),
      }),
    );
  }
}

export class SupabaseMedia implements MediaStore {
  constructor(private db: SupabaseClient, private wa: WhatsAppClient) {}

  async saveWhatsAppMedia(mediaId: string, folder: string): Promise<string> {
    const { bytes, mime } = await this.wa.downloadMedia(mediaId);
    const ext = mime.includes("pdf") ? "pdf" : mime.includes("png") ? "png" : "jpg";
    const path = `${folder}/${crypto.randomUUID()}.${ext}`;
    must(await this.db.storage.from("copies").upload(path, bytes, { contentType: mime }));
    return path;
  }

  async read(path: string) {
    const { data, error } = await this.db.storage.from("copies").download(path);
    if (error || !data) throw new Error(`storage read ${path}: ${error?.message}`);
    return { bytes: new Uint8Array(await data.arrayBuffer()), mime: data.type || "image/jpeg" };
  }
}
