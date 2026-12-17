// StaffStore on Supabase: staff_seats, support_tickets and the staff's teacher records.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Owner, Seat, StaffMember, StaffStore, Ticket } from "./staff.ts";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const ownerCols = (o: Owner) =>
  "institution_id" in o ? { institution_id: o.institution_id } : { owner_teacher_id: o.owner_teacher_id };

export class SupabaseStaff implements StaffStore {
  constructor(private db: SupabaseClient) {}

  async seatOf(teacherId: string) {
    return must(await this.db.from("staff_seats").select("*").eq("teacher_id", teacherId).maybeSingle()) as
      | Seat
      | null;
  }

  async saveSeat(teacherId: string, owner: Owner, patch: Partial<Seat>) {
    const { teacher_id: _t, institution_id: _i, owner_teacher_id: _o, ...rest } = patch;
    const found = await this.seatOf(teacherId);
    if (found) {
      if (Object.keys(rest).length) must(await this.db.from("staff_seats").update(rest).eq("teacher_id", teacherId));
      return;
    }
    must(await this.db.from("staff_seats").insert({ teacher_id: teacherId, ...ownerCols(owner), ...rest }));
  }

  async staffOf(owner: Owner): Promise<StaffMember[]> {
    let q = this.db.from("teachers").select("id, contact_id, contacts(name, wa_id)");
    q = "institution_id" in owner
      ? q.eq("institution_id", owner.institution_id)
      : q.eq("class_owner_id", owner.owner_teacher_id);
    const rows = must(await q.order("created_at", { ascending: true })) as unknown as {
      id: string;
      contact_id: string;
      contacts: { name: string | null; wa_id: string } | null;
    }[];
    if (!rows.length) return [];
    const seats = must(
      await this.db.from("staff_seats").select("*").in("teacher_id", rows.map((r) => r.id)),
    ) as Seat[];
    return rows.map((r) => {
      const wa = r.contacts?.wa_id ?? "";
      return {
        teacher_id: r.id,
        contact_id: r.contact_id,
        name: r.contacts?.name ?? null,
        phone: wa.replace(/^web:/, "") || null,
        web_only: wa.startsWith("web:"),
        seat: seats.find((s) => s.teacher_id === r.id) ?? null,
      };
    });
  }

  async addTicket(t: Pick<Ticket, "contact_id" | "kind" | "teacher_id" | "institution_id" | "details">) {
    return must(await this.db.from("support_tickets").insert(t).select("id").single()) as { id: string };
  }

  async openTickets(f: { teacher_id?: string; institution_id?: string; kind?: Ticket["kind"] }) {
    let q = this.db.from("support_tickets").select("*").eq("status", "open");
    if (f.teacher_id) q = q.eq("teacher_id", f.teacher_id);
    if (f.institution_id) q = q.eq("institution_id", f.institution_id);
    if (f.kind) q = q.eq("kind", f.kind);
    return must(await q.order("created_at", { ascending: true })) as Ticket[];
  }

  async removeStaff(teacherId: string) {
    const t = must(await this.db.from("teachers").select("contact_id").eq("id", teacherId).maybeSingle()) as
      | { contact_id: string }
      | null;
    must(await this.db.from("teachers").delete().eq("id", teacherId));
    if (t) {
      must(
        await this.db.from("contacts").update({ role: null, state: "new", state_data: {} }).eq("id", t.contact_id),
      );
    }
  }
}
