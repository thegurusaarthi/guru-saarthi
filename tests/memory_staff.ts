// In-memory StaffStore for tests and the local stand-in server.

import type { Owner, Seat, StaffMember, StaffStore, Ticket } from "../supabase/functions/_shared/staff.ts";
import type { MemoryRepo } from "./memory_repo.ts";

export class MemoryStaff implements StaffStore {
  seats = new Map<string, Seat>();
  tickets: Ticket[] = [];
  constructor(private repo: MemoryRepo, private now: () => Date = () => new Date()) {}

  async seatOf(teacherId: string) {
    const s = this.seats.get(teacherId);
    return s ? structuredClone(s) : null;
  }
  async saveSeat(teacherId: string, owner: Owner, patch: Partial<Seat>) {
    const s = this.seats.get(teacherId) ?? {
      teacher_id: teacherId,
      institution_id: "institution_id" in owner ? owner.institution_id : null,
      owner_teacher_id: "owner_teacher_id" in owner ? owner.owner_teacher_id : null,
      subjects: [],
      subjects_locked_until: null,
      paid_until: null,
      requested_at: null,
    };
    const { teacher_id: _t, institution_id: _i, owner_teacher_id: _o, ...rest } = patch;
    Object.assign(s, rest);
    this.seats.set(teacherId, s);
  }
  async staffOf(owner: Owner): Promise<StaffMember[]> {
    return [...this.repo.teachers.values()]
      .filter((t) =>
        "institution_id" in owner
          ? t.institution_id === owner.institution_id
          : t.class_owner_id === owner.owner_teacher_id
      )
      .map((t) => {
        const c = this.repo.contacts.get(t.contact_id);
        const wa = c?.wa_id ?? "";
        return {
          teacher_id: t.id,
          contact_id: t.contact_id,
          name: c?.name ?? null,
          phone: wa.replace(/^web:/, "") || null,
          web_only: wa.startsWith("web:"),
          seat: this.seats.get(t.id) ? structuredClone(this.seats.get(t.id)!) : null,
        };
      });
  }
  async addTicket(t: Pick<Ticket, "contact_id" | "kind" | "teacher_id" | "institution_id" | "details">) {
    const id = `tk${this.tickets.length + 1}`;
    this.tickets.push({
      ...t,
      id,
      status: "open",
      admin_note: null,
      created_at: this.now().toISOString(),
      resolved_at: null,
    });
    return { id };
  }
  async openTickets(f: { teacher_id?: string; institution_id?: string; kind?: Ticket["kind"] }) {
    return this.tickets.filter((t) =>
      t.status === "open" && (!f.teacher_id || t.teacher_id === f.teacher_id) &&
      (!f.institution_id || t.institution_id === f.institution_id) && (!f.kind || t.kind === f.kind)
    );
  }
  async removeStaff(teacherId: string) {
    const t = this.repo.teachers.get(teacherId);
    this.repo.teachers.delete(teacherId);
    this.seats.delete(teacherId);
    if (t) {
      const c = this.repo.contacts.get(t.contact_id);
      if (c) Object.assign(c, { role: null, state: "new", state_data: {} });
    }
  }
}
