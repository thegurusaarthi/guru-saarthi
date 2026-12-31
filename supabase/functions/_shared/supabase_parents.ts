// Supabase implementation of ParentStore (parents' own children, papers, link and plan requests).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { ChildDetails, LinkRequest, OwnChild, ParentStore, UploadRow, WaitingPaper } from "./parent_api.ts";
import type { Board, Subject } from "./types.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export class SupabaseParents implements ParentStore {
  constructor(private db: SupabaseClient) {}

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
    return must(
      await this.db.from("students").insert({ ...f, parent_id: parentId, teacher_id: null, roll_no: "self" }).select(
        "id",
      )
        .single(),
    ) as { id: string };
  }
  async ownChildren(parentId: string) {
    const rows = must(
      await this.db.from("students").select(
        "id, display_name, standard, standard_label, board, track, child_details(school_name, school_area, medium, tuition_name, tuition_teacher, tuition_area, tuition_phone)",
      ).eq("parent_id", parentId).order("created_at"),
    ) as unknown as (Omit<OwnChild, "details"> & { child_details: ChildDetails | ChildDetails[] | null })[];
    return rows.map(({ child_details, ...r }) => ({ ...r, details: one(child_details) }));
  }
  async saveDetails(studentId: string, parentId: string, d: ChildDetails) {
    must(
      await this.db.from("child_details").upsert({
        student_id: studentId,
        parent_id: parentId,
        ...d,
        updated_at: new Date().toISOString(),
      }, { onConflict: "student_id" }),
    );
  }
  async planOf(parentId: string, studentId: string) {
    return (must(await this.db.rpc("plan_of", { p_parent: parentId, p_student: studentId })) as string | null) ?? null;
  }
  async createPaper(
    parentId: string,
    f: { board: Board | null; standard: number | null; subject: Subject | null; subject_name: string | null },
  ) {
    return must(
      await this.db.from("papers").insert({ ...f, parent_id: parentId, teacher_id: null }).select("id").single(),
    ) as { id: string };
  }
  async uploads(parentId: string, sinceIso: string) {
    const rows = must(
      await this.db.from("copies").select(
        "id, paper_id, student_id, status, total, max_total, created_at, subject, subject_name, papers!inner(parent_id, subject, subject_name)",
      ).eq("papers.parent_id", parentId).gte("created_at", sinceIso).neq("status", "cancelled")
        .order("created_at", { ascending: false }).limit(100),
    ) as unknown as {
      id: string;
      paper_id: string;
      student_id: string | null;
      status: string;
      total: number | null;
      max_total: number | null;
      created_at: string;
      subject: string | null;
      subject_name: string | null;
      papers: { subject: string | null; subject_name: string | null } | null;
    }[];
    return rows.map((r): UploadRow => ({
      copy_id: r.id,
      paper_id: r.paper_id,
      student_id: r.student_id,
      subject: r.subject_name ?? r.subject ?? one(r.papers)?.subject_name ?? one(r.papers)?.subject ?? null,
      status: r.status,
      total: r.total,
      max_total: r.max_total,
      created_at: r.created_at,
    }));
  }
  async papersWaiting(parentId: string, sinceIso: string) {
    const rows = must(
      await this.db.from("papers").select(
        "id, subject, subject_name, created_at, question_image_paths, key_image_paths, scheme, copies(id, status)",
      ).eq("parent_id", parentId).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(20),
    ) as unknown as {
      id: string;
      subject: string | null;
      subject_name: string | null;
      created_at: string;
      question_image_paths: string[];
      key_image_paths: string[];
      scheme: unknown[] | null;
      copies: { id: string; status: string }[] | null;
    }[];
    return rows.filter((r) => !(r.copies ?? []).some((c) => c.status !== "cancelled") && r.question_image_paths.length)
      .map((r): WaitingPaper => ({
        paper_id: r.id,
        subject: r.subject_name ?? r.subject,
        created_at: r.created_at,
        question_pages: r.question_image_paths.length,
        key_pages: r.key_image_paths.length,
        read: Boolean(r.scheme?.length),
      }));
  }
  async pulse(parentId: string) {
    const { data, error } = await this.db.rpc("parent_pulse", { p_parent: parentId });
    if (error) throw new Error(`parent_pulse: ${error.message}`);
    return { stamp: String((data as { stamp?: string } | null)?.stamp ?? "") };
  }
  async classByCode(code: string) {
    // A tuition batch's own code first: the request then names the batch.
    const b = one(
      must(
        await this.db.from("batches").select(
          "id, name, teachers!batches_teacher_id_fkey(id, display_name, contacts(name))",
        ).eq("join_code", code)
          .is("archived_at", null).limit(1),
      ) as unknown as {
        id: string;
        name: string;
        teachers: { id: string; display_name: string | null; contacts: { name: string | null } | null } | null;
      }[],
    );
    const bt = b ? one(b.teachers) : null;
    if (b && bt) {
      const name = bt.display_name ?? one(bt.contacts)?.name ?? "Tuition class";
      return { kind: "teacher" as const, id: bt.id, label: `${name} · ${b.name}`, batch_id: b.id };
    }
    const t = one(
      must(
        await this.db.from("teachers").select("id, display_name, contacts(name)").eq("consent_link_code", code).limit(
          1,
        ),
      ) as unknown as { id: string; display_name: string | null; contacts: { name: string | null } | null }[],
    );
    if (t) {
      const name = t.display_name ?? one(t.contacts)?.name ?? "Tuition class";
      return { kind: "teacher" as const, id: t.id, label: name };
    }
    const dv = one(
      must(
        await this.db.from("divisions").select("id, standard_label, name, institutions(name)").eq("join_code", code)
          .limit(1),
      ) as unknown as { id: string; standard_label: string; name: string; institutions: { name: string } | null }[],
    );
    if (dv) {
      return {
        kind: "division" as const,
        id: dv.id,
        label: `${one(dv.institutions)?.name ?? "School"} · ${dv.standard_label} ${dv.name}`.trim(),
      };
    }
    return null;
  }
  async addLinkRequest(r: Omit<LinkRequest, "id" | "status" | "note" | "created_at">) {
    return must(await this.db.from("link_requests").insert(r).select("id").single()) as { id: string };
  }
  async linkRequests(parentId: string) {
    return must(
      await this.db.from("link_requests").select(
        "id, parent_id, own_student_id, target_kind, target_id, batch_id, target_label, roll_no, status, note, created_at",
      ).eq("parent_id", parentId).order("created_at", { ascending: false }).limit(20),
    ) as LinkRequest[];
  }
  async addPlanRequest(parentId: string, studentId: string, plan: string) {
    must(await this.db.from("plan_requests").insert({ parent_id: parentId, student_id: studentId, plan }));
  }
  async openPlanRequests(parentId: string) {
    return must(
      await this.db.from("plan_requests").select("student_id, plan").eq("parent_id", parentId).is("handled_at", null),
    ) as { student_id: string; plan: string }[];
  }
}
