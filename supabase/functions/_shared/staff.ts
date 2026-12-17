// Staff access for schools, colleges and tuition classes.
// - Each staff member's access costs ₹49 a year (STAFF_SEAT), paid by the school, college or class. Until payment
//   links work on the website, the school or class asks for it here and Flairbary switches it on after payment.
// - In each paid year a staff member chooses up to 2 subjects. Chosen subjects can't be changed by the staff member
//   until the paid year ends; a wrong choice is fixed through a ticket to Flairbary.
// - School and college staff are teachers with institution_id (they join with the staff code, or are added by the
//   Principal). Tuition class staff are teachers with class_owner_id: they work on the class's roll list and papers.

import { dayIST, STAFF_SEAT } from "./billing.ts";
import type { Repo } from "./repo.ts";
import { type Subject, SUBJECTS, type Teacher } from "./types.ts";
import { AuthError, cleanUserPhone, newLoginLink, type UserStore } from "./user_auth.ts";

export interface Seat {
  teacher_id: string;
  institution_id: string | null;
  owner_teacher_id: string | null;
  subjects: string[];
  subjects_locked_until: string | null; // YYYY-MM-DD
  paid_until: string | null; // YYYY-MM-DD; access ends after this day
  requested_at: string | null;
}

export interface Ticket {
  id: string;
  contact_id: string;
  kind: "subjects" | "staff_access";
  teacher_id: string | null;
  institution_id: string | null;
  details: Record<string, unknown>;
  status: "open" | "done" | "declined";
  admin_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface StaffMember {
  teacher_id: string;
  contact_id: string;
  name: string | null;
  phone: string | null;
  web_only: boolean;
  seat: Seat | null;
}

export type Owner = { institution_id: string } | { owner_teacher_id: string };

export interface StaffStore {
  seatOf(teacherId: string): Promise<Seat | null>;
  /** Creates the seat if missing, then applies the patch. */
  saveSeat(teacherId: string, owner: Owner, patch: Partial<Seat>): Promise<void>;
  /** Staff of a school or college (teachers with institution_id) or of a tuition class (class_owner_id). */
  staffOf(owner: Owner): Promise<StaffMember[]>;
  addTicket(
    t: Pick<Ticket, "contact_id" | "kind" | "teacher_id" | "institution_id" | "details">,
  ): Promise<{ id: string }>;
  openTickets(f: { teacher_id?: string; institution_id?: string; kind?: Ticket["kind"] }): Promise<Ticket[]>;
  /** Removes a tuition class's staff member (their teacher record and seat). */
  removeStaff(teacherId: string): Promise<void>;
}

export const MAX_STAFF = 60;

const today = (now: Date) => dayIST(now);

/** Adds months to a YYYY-MM-DD day, keeping the day of the month where it exists. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

export function isStaff(t: Pick<Teacher, "institution_id"> & { class_owner_id?: string | null }) {
  return Boolean(t.institution_id || t.class_owner_id);
}

export function ownerOf(t: Pick<Teacher, "institution_id"> & { class_owner_id?: string | null }): Owner {
  return t.institution_id ? { institution_id: t.institution_id } : { owner_teacher_id: t.class_owner_id! };
}

/** What a seat allows today. */
export function seatState(seat: Seat | null, now: Date) {
  const d = today(now);
  const active = Boolean(seat?.paid_until && seat.paid_until >= d);
  const subjects = seat?.subjects ?? [];
  const locked = Boolean(seat?.subjects_locked_until && seat.subjects_locked_until >= d);
  return {
    active,
    paid_until: seat?.paid_until ?? null,
    requested: Boolean(seat?.requested_at) && !active,
    subjects,
    // Chosen subjects stay for the paid year; empty places can still be filled.
    can_choose: active && (!locked || subjects.length < STAFF_SEAT.subjects),
    locked_subjects: locked ? subjects : [],
    locked_until: locked ? seat!.subjects_locked_until : null,
  };
}

/** Same subject: school subject keys ("maths") or degree course subjects by name, any case. */
export const sameSubject = (a: string | null | undefined, b: string) =>
  Boolean(a) && a!.trim().toLowerCase() === b.trim().toLowerCase();

/** May this staff member work on a paper of this subject? A paper whose subject isn't known yet is allowed. */
export function subjectAllowed(subjects: string[] | null | undefined, subject: string | null, name: string | null) {
  if (!subjects) return true;
  if (!subject && !name) return true;
  return subjects.some((s) => sameSubject(subject, s) || sameSubject(name, s));
}

export function cleanSubjects(v: unknown): string[] {
  const list = (Array.isArray(v) ? v : String(v ?? "").split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean);
  const out: string[] = [];
  for (const x of list) {
    const key = SUBJECTS.find((s) => s === x.toLowerCase()) as Subject | undefined;
    const name = key ?? x.replace(/\s+/g, " ").slice(0, 40);
    if (!out.some((o) => sameSubject(o, name))) out.push(name);
  }
  return out;
}

/** The staff member chooses their subjects for the paid year (2 at most; chosen ones can't be changed). */
export async function chooseSubjects(
  store: StaffStore,
  teacher: Teacher & { class_owner_id?: string | null },
  v: unknown,
  now: Date,
) {
  if (!isStaff(teacher)) throw new AuthError(400, "Only school, college and class staff choose subjects.");
  const seat = await store.seatOf(teacher.id);
  const st = seatState(seat, now);
  if (!st.active) throw new AuthError(402, "Your access isn't active yet. Your school or class switches it on.");
  const wanted = cleanSubjects(v);
  if (!wanted.length) throw new AuthError(400, "Choose your subjects.");
  const keep = st.locked_subjects;
  const missing = keep.filter((k) => !wanted.some((w) => sameSubject(w, k)));
  if (missing.length) {
    throw new AuthError(
      409,
      `Your subjects for this year can't be changed here. To change them, raise a ticket and we'll fix it.`,
      { code: "subjects_locked" },
    );
  }
  if (wanted.length > STAFF_SEAT.subjects) throw new AuthError(400, `Choose up to ${STAFF_SEAT.subjects} subjects.`);
  await store.saveSeat(teacher.id, ownerOf(teacher), { subjects: wanted, subjects_locked_until: seat!.paid_until });
  return { subjects: wanted, locked_until: seat!.paid_until };
}

/** Wrong subjects: a ticket for Flairbary to change them. */
export async function subjectsTicket(
  store: StaffStore,
  contactId: string,
  teacher: Teacher & { class_owner_id?: string | null },
  b: Record<string, unknown>,
  now: Date,
) {
  if (!isStaff(teacher)) throw new AuthError(400, "Only school, college and class staff have subjects to change.");
  const seat = await store.seatOf(teacher.id);
  if (!seatState(seat, now).active) throw new AuthError(402, "Your access isn't active yet.");
  const wanted = cleanSubjects(b.subjects);
  if (!wanted.length || wanted.length > STAFF_SEAT.subjects) {
    throw new AuthError(400, `Choose the ${STAFF_SEAT.subjects} subjects you need.`);
  }
  if ((await store.openTickets({ teacher_id: teacher.id, kind: "subjects" })).length) {
    throw new AuthError(409, "You already have a ticket open. We'll sort it out soon.");
  }
  const note = String(b.note ?? "").trim().slice(0, 500);
  const t = await store.addTicket({
    contact_id: contactId,
    kind: "subjects",
    teacher_id: teacher.id,
    institution_id: teacher.institution_id ?? null,
    details: { from: seat?.subjects ?? [], to: wanted, note },
  });
  return { id: t.id };
}

/** The school or class asks Flairbary to switch on access for these staff members (₹49 each for a year). */
export async function requestAccess(
  store: StaffStore,
  contactId: string,
  owner: Owner,
  teacherIds: unknown,
  now: Date,
) {
  const staff = await store.staffOf(owner);
  const ids = (Array.isArray(teacherIds) ? teacherIds : []).map(String);
  const chosen = staff.filter((s) => ids.includes(s.teacher_id));
  if (!chosen.length) throw new AuthError(400, "Choose the staff to activate.");
  for (const s of chosen) await store.saveSeat(s.teacher_id, owner, { requested_at: now.toISOString() });
  const rupees = chosen.length * STAFF_SEAT.paise / 100;
  const t = await store.addTicket({
    contact_id: contactId,
    kind: "staff_access",
    teacher_id: "owner_teacher_id" in owner ? owner.owner_teacher_id : null,
    institution_id: "institution_id" in owner ? owner.institution_id : null,
    details: {
      teacher_ids: chosen.map((s) => s.teacher_id),
      names: chosen.map((s) => s.name ?? s.phone ?? ""),
      count: chosen.length,
      rupees,
      renew: chosen.filter((s) => seatState(s.seat, now).active).length,
    },
  });
  return { id: t.id, count: chosen.length, rupees };
}

/** Flairbary switches access on for a year from today, or from the end of the paid year if it is still running. */
export async function activateSeats(store: StaffStore, owner: Owner, teacherIds: string[], now: Date, months = 12) {
  const staff = await store.staffOf(owner);
  const out: { teacher_id: string; paid_until: string }[] = [];
  for (const id of teacherIds) {
    const s = staff.find((x) => x.teacher_id === id);
    if (!s) continue;
    const from = s.seat?.paid_until && s.seat.paid_until >= today(now) ? s.seat.paid_until : today(now);
    const paid_until = addMonths(from, months);
    await store.saveSeat(id, owner, { paid_until, requested_at: null });
    out.push({ teacher_id: id, paid_until });
  }
  return out;
}

/** The staff of a school or class, with what each seat allows today. */
export async function staffView(store: StaffStore, owner: Owner, now: Date) {
  const staff = await store.staffOf(owner);
  const open = await store.openTickets("institution_id" in owner ? { institution_id: owner.institution_id } : {});
  return {
    price_rupees: STAFF_SEAT.paise / 100,
    subjects_per_staff: STAFF_SEAT.subjects,
    staff: staff.map((s) => ({
      teacher_id: s.teacher_id,
      name: s.name,
      phone: s.phone,
      web_only: s.web_only,
      ...seatState(s.seat, now),
    })),
    open_requests: open.filter((t) => t.kind === "staff_access" && t.status === "open").length,
  };
}

/**
 * A school (Principal) or tuition class (owner) adds a staff member by mobile number. The staff member gets a
 * one-time link to set their password; their access starts once it is paid for.
 */
export async function addStaff(
  deps: { repo: Repo; users: UserStore; store: StaffStore; siteUrl: string; now: Date; seatUntil?: string | null },
  owner: Owner,
  ownerTeacher: Teacher | null,
  b: Record<string, unknown>,
) {
  const { repo, users, store, now } = deps;
  const name = String(b.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!name) throw new AuthError(400, "Enter the staff member's name.");
  const phone = cleanUserPhone(b.phone)!;
  if ((await store.staffOf(owner)).length >= MAX_STAFF) {
    throw new AuthError(400, `Up to ${MAX_STAFF} staff can be added.`);
  }
  let contact = (await repo.findContactByWaId(phone)) ?? (await repo.findContactByWaId(`web:${phone}`));
  if (contact) {
    if (contact.role === "parent") {
      throw new AuthError(409, "This number is used by a parent account. Use another number for staff.");
    }
    const existing = await repo.getTeacherByContact(contact.id);
    if (existing) {
      const same = "institution_id" in owner
        ? existing.institution_id === owner.institution_id
        : (existing as Teacher & { class_owner_id?: string | null }).class_owner_id === owner.owner_teacher_id;
      if (same) throw new AuthError(409, "This staff member is already added.");
      throw new AuthError(409, "This number already has its own Flairbary class or school. Use another number.");
    }
  } else {
    contact = await repo.getOrCreateContact(`web:${phone}`, name);
  }
  await repo.updateContact(contact.id, { name, role: "teacher", state: "t_ready", state_data: {} });
  const fields: Partial<Teacher> & { class_owner_id?: string } = "institution_id" in owner
    ? { institution_id: owner.institution_id }
    : {
      class_owner_id: owner.owner_teacher_id,
      boards: ownerTeacher?.boards ?? [],
      standards: ownerTeacher?.standards ?? [],
      display_name: ownerTeacher?.display_name ?? null,
    };
  const teacher = await repo.createTeacher(contact.id, fields as Partial<Teacher>);
  // During the school's or class's free trial, access is open until the trial ends (YYYY-MM-DD).
  await store.saveSeat(teacher.id, owner, deps.seatUntil ? { paid_until: deps.seatUntil } : {});
  const login = await users.loginOf(contact.id);
  const link = login ? null : await newLoginLink(users, contact.id, "staff", deps.siteUrl, now);
  return { teacher_id: teacher.id, link: link?.link ?? null, has_password: Boolean(login) };
}

/** The class owner removes a staff member of their tuition class. */
export async function removeClassStaff(store: StaffStore, ownerTeacherId: string, teacherId: unknown) {
  const staff = await store.staffOf({ owner_teacher_id: ownerTeacherId });
  const s = staff.find((x) => x.teacher_id === String(teacherId ?? ""));
  if (!s) throw new AuthError(404, "No such staff member.");
  await store.removeStaff(s.teacher_id);
  return { ok: true };
}
