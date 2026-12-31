// Supabase implementation of Repo and MediaStore (server-side, service role key).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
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
} from "./repo.ts";
import type { Batch, Board, Contact, Parent, Student, Subject, Teacher } from "./types.ts";
import type { WhatsAppClient } from "./whatsapp.ts";
import { newCode } from "./checked_store.ts";

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

/** A copy without its readings (large), for lists of a paper's copies. */
const COPY_LIST_COLS =
  "id, paper_id, student_id, uploaded_by, source, subject, subject_name, page_paths, status, result, total, max_total, " +
  "priority, mini_test_id, report_hold, report_released_at, teacher_told_at, created_at, updated_at";

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export class SupabaseRepo implements Repo {
  constructor(private db: SupabaseClient) {}

  async getOrCreateContact(waId: string, profileName?: string): Promise<Contact> {
    const found = must(await this.db.from("contacts").select("*").eq("wa_id", waId).maybeSingle());
    if (found) return found as Contact;
    if (/^\d{10,15}$/.test(waId)) {
      // Signed up on the website with this number, now writing on WhatsApp: the same person.
      const web = await this.findContactByWaId(`web:${waId}`);
      if (web) {
        const moved = must(
          await this.db.from("contacts").update({ wa_id: waId, updated_at: new Date().toISOString() }).eq("id", web.id)
            .eq("wa_id", `web:${waId}`).select("*"),
        ) as Contact[];
        if (moved[0]) return moved[0];
      }
    }
    return must(
      await this.db.from("contacts").upsert({ wa_id: waId, name: profileName ?? null }, { onConflict: "wa_id" })
        .select("*").single(),
    ) as Contact;
  }
  async findContactByWaId(waId: string) {
    return must(await this.db.from("contacts").select("*").eq("wa_id", waId).maybeSingle()) as Contact | null;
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

  async upsertStudent(teacherId: string, rollNo: string, batchId: string | null, f: Partial<Student> = {}) {
    const existing = await this.getStudent(teacherId, rollNo, batchId);
    const clean = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null));
    delete (clean as Record<string, unknown>).batch_id;
    if (existing) {
      if (Object.keys(clean).length) must(await this.db.from("students").update(clean).eq("id", existing.id));
      return { ...existing, ...clean } as Student;
    }
    return must(
      await this.db.from("students").insert({ teacher_id: teacherId, roll_no: rollNo, batch_id: batchId, ...clean })
        .select("*").single(),
    ) as Student;
  }
  async getStudent(teacherId: string, rollNo: string, batchId: string | null) {
    const q = this.db.from("students").select("*").eq("teacher_id", teacherId).eq("roll_no", rollNo);
    return must(await (batchId ? q.eq("batch_id", batchId) : q.is("batch_id", null)).maybeSingle()) as Student | null;
  }
  async listBatches(teacherId: string) {
    return must(
      await this.db.from("batches").select("*").eq("teacher_id", teacherId).is("archived_at", null).order("created_at"),
    ) as Batch[];
  }
  async getBatch(id: string) {
    return must(await this.db.from("batches").select("*").eq("id", id).maybeSingle()) as Batch | null;
  }
  async getBatchByJoinCode(code: string) {
    return must(
      await this.db.from("batches").select("*").eq("join_code", code).is("archived_at", null).maybeSingle(),
    ) as Batch | null;
  }
  async createBatch(teacherId: string, f: { name: string; standard: number | null; board: Board | null }) {
    return must(await this.db.from("batches").insert({ teacher_id: teacherId, ...f }).select("*").single()) as Batch;
  }
  async updateBatch(id: string, patch: Partial<Pick<Batch, "name" | "standard" | "board" | "archived_at">>) {
    must(await this.db.from("batches").update(patch).eq("id", id));
  }
  async adoptIntoBatch(teacherId: string, batchId: string, standard: number | null) {
    for (const table of ["students", "papers"]) {
      let q = this.db.from(table).update({ batch_id: batchId }).eq("teacher_id", teacherId).is("batch_id", null);
      if (table === "students") q = q.is("division_id", null);
      if (standard !== null) q = q.eq("standard", standard);
      must(await q);
    }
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
  async linkParentStudent(parentId: string, studentId: string, f: LinkFields) {
    must(
      await this.db.from("parent_students").upsert(
        { parent_id: parentId, student_id: studentId, ...f },
        { onConflict: "parent_id,student_id" },
      ),
    );
  }
  async getParentLinks(parentId: string): Promise<ParentLink[]> {
    const rows = must(
      await this.db.from("parent_students")
        .select(
          "subjects, learning_opt_out, course_subjects, keep_year, free_report_used, child_ref, referred_by_parent, joined_at, tests_addon_until, students!parent_students_student_id_fkey(*)",
        )
        .eq("parent_id", parentId).order("joined_at", { ascending: true }),
    ) as unknown as (Omit<ParentLink, "student"> & { students: Student })[];
    return rows.map(({ students, ...r }) => ({ ...r, student: students }));
  }
  async updateParentLink(parentId: string, studentId: string, patch: LinkPatch) {
    must(await this.db.from("parent_students").update(patch).eq("parent_id", parentId).eq("student_id", studentId));
  }
  async getParentsOfStudent(studentId: string): Promise<ParentOfStudent[]> {
    const rows = must(
      await this.db.from("parent_students")
        .select(
          "subjects, learning_opt_out, course_subjects, keep_year, free_report_used, parents!parent_students_parent_id_fkey(*, contacts(wa_id, last_inbound_at))",
        )
        .eq("student_id", studentId),
    ) as unknown as {
      subjects: Subject[];
      learning_opt_out: boolean;
      course_subjects: string[];
      keep_year: boolean;
      free_report_used: boolean;
      parents: Parent & { contacts: { wa_id: string; last_inbound_at: string | null } };
    }[];
    const out: ParentOfStudent[] = [];
    for (const r of rows) {
      const { contacts, ...parent } = r.parents;
      out.push({
        parent,
        wa_id: contacts.wa_id,
        subjects: r.subjects,
        subscribed: await this.hasActiveSubscription(parent.id, studentId),
        learning_opt_out: r.learning_opt_out,
        course_subjects: r.course_subjects,
        keep_year: r.keep_year,
        free_report_used: r.free_report_used,
        last_inbound_at: contacts.last_inbound_at ?? null,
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
  async deleteStudent(id: string) {
    must(await this.db.from("students").delete().eq("id", id));
  }
  async deletePaper(id: string) {
    must(await this.db.from("papers").delete().eq("id", id));
  }
  async latestPaper(teacherId: string, batchId?: string | null) {
    const q = this.db.from("papers").select("*").eq("teacher_id", teacherId);
    return must(
      await (batchId ? q.eq("batch_id", batchId) : q).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ) as Paper | null;
  }
  async createCopy(f: Partial<Copy> & { uploaded_by: string }) {
    return must(await this.db.from("copies").insert(f).select("*").single()) as Copy;
  }
  async getCopy(id: string) {
    return must(await this.db.from("copies").select("*").eq("id", id).maybeSingle()) as Copy | null;
  }
  async heldCopies(paperId: string) {
    return must(
      await this.db.from("copies").select("*").eq("paper_id", paperId).eq("report_hold", "teacher").not(
        "result",
        "is",
        null,
      )
        .order("created_at").limit(2000),
    ) as Copy[];
  }
  async copiesOfPaper(paperId: string) {
    return must(
      await this.db.from("copies").select(COPY_LIST_COLS).eq("paper_id", paperId).order("created_at").limit(2000),
    ) as unknown as Copy[];
  }
  async claimUntold(paperId: string, at: string) {
    return must(
      await this.db.from("copies").update({ teacher_told_at: at }).eq("paper_id", paperId).is("teacher_told_at", null)
        .in("status", ["done", "needs_teacher"]).not("result", "is", null).select(COPY_LIST_COLS),
    ) as unknown as Copy[];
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
    return Boolean(must(await this.db.rpc("has_plan", { p_parent: parentId, p_student: studentId })));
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

/** Short links to pen-checked copies. */
export class SupabaseCopyLinks {
  constructor(private db: SupabaseClient) {}
  async codeFor(copyId: string): Promise<string> {
    const found = must(await this.db.from("copy_links").select("code").eq("copy_id", copyId).maybeSingle()) as
      | { code: string }
      | null;
    if (found) return found.code;
    const code = newCode();
    const { error } = await this.db.from("copy_links").insert({ code, copy_id: copyId });
    if (error) {
      // Made at the same moment by another job: use that one.
      const again = must(await this.db.from("copy_links").select("code").eq("copy_id", copyId).single()) as {
        code: string;
      };
      return again.code;
    }
    return code;
  }
  async copyOf(code: string): Promise<string | null> {
    const r = must(await this.db.from("copy_links").select("copy_id").eq("code", code).maybeSingle()) as
      | { copy_id: string }
      | null;
    return r?.copy_id ?? null;
  }
}

/** Pen-checked copies in the private "copies" bucket, until Drive is connected. */
export class SupabaseCheckedFiles {
  constructor(private db: SupabaseClient) {}
  async put(path: string, bytes: Uint8Array, mime: string) {
    must(await this.db.storage.from("copies").upload(path, bytes, { contentType: mime, upsert: true }));
  }
  async remove(paths: string[]) {
    if (paths.length) must(await this.db.storage.from("copies").remove(paths));
  }
  async signedUrl(path: string, seconds: number) {
    const r = must(await this.db.storage.from("copies").createSignedUrl(path, seconds)) as { signedUrl: string };
    return r.signedUrl;
  }
}

export class SupabaseMedia implements MediaStore {
  constructor(private db: SupabaseClient, private wa: WhatsAppClient) {}

  async saveWhatsAppMedia(mediaId: string, folder: string): Promise<string> {
    const { bytes, mime } = await this.wa.downloadMedia(mediaId);
    const ext = mime.includes("pdf")
      ? "pdf"
      : mime.includes("wordprocessingml")
      ? "docx"
      : mime.includes("png")
      ? "png"
      : mime.includes("ogg") || mime.startsWith("audio/")
      ? "ogg"
      : "jpg";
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
