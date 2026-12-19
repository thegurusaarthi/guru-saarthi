// Admin API for website/admin.html: POST {t: session token, action, ...}, or {action: "login", email, password}.
// Admins sign in with their email and password (see admin_auth.ts). Every change is written to admin_log.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { newToken } from "./accounts.ts";
import {
  addAdmin,
  AdminError,
  type AdminStore,
  adminView,
  changePassword,
  ensureBootstrapAdmin,
  login,
  loginCode,
  logout,
  newRecovery,
  resetAdminPassword,
  resetAuthenticator,
  sessionAdmin,
  sessionOf,
  setAdminDisabled,
  signOutEverywhere,
  totpConfirm,
  totpStart,
} from "./admin_auth.ts";
import QRCode from "npm:qrcode@1.5.4";
import { discardDrafts, publish, rollback, saveEdit, saveSetting, siteState } from "./site_edit.ts";
import { configView, saveConfig, writeConfig } from "./config.ts";
import { messagesView, restoreMessage, saveMessage } from "./messages_admin.ts";
import { dataRestore, dataRows, dataTables, dataUpdate } from "./data_admin.ts";
import { copyFind, enqueue, jobCancel, jobRetry, opsOverview } from "./ops_admin.ts";
import { dayIST, PLANS, TESTS_ADDON } from "./billing.ts";
import { activateSeats, cleanSubjects, seatState } from "./staff.ts";
import { SupabaseStaff } from "./supabase_staff.ts";
import { authUrl, type DriveSettings } from "./drive.ts";
import { endTrial, extendTrial, listTrials, startTrial, type TrialDeps, trialLink, trialTargets } from "./trials.ts";
import { SupabaseUsers } from "./supabase_users.ts";
import { newLoginLink, viewOnlySession } from "./user_auth.ts";
import { approveLink, type LinkRequest } from "./parent_api.ts";
import { SupabaseAccounts } from "./supabase_accounts.ts";
import { approvePractice, rejectPractice } from "./practice_papers.ts";
import { SupabasePracticeBank } from "./supabase_practice_papers.ts";

export { AdminError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new AdminError(400, r.error.message);
  return r.data;
}
function id(v: unknown, what = "id"): string {
  const s = String(v ?? "");
  if (!UUID.test(s)) throw new AdminError(400, `bad ${what}`);
  return s;
}
function text(v: unknown, max = 80): string | null {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
}
function dateOrNull(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T23:59:59+05:30` : s);
  if (Number.isNaN(d.getTime())) throw new AdminError(400, `bad date ${s}`);
  return d.toISOString();
}

export interface AdminDeps {
  db: SupabaseClient;
  admins: AdminStore;
  trial: Omit<TrialDeps, "now">;
  drive: DriveSettings;
  driveClientId: string;
  supabaseUrl: string;
  bootstrap?: { email?: string; password?: string };
  now: Date;
}

/** Adds each staff member's seat (access until, subjects) to a list of teacher rows. */
async function withSeats<T extends { id: string }>(db: SupabaseClient, rows: T[], now: Date) {
  if (!rows.length) return rows;
  const seats = must(await db.from("staff_seats").select("*").in("teacher_id", rows.map((r) => r.id))) as {
    teacher_id: string;
  }[];
  return rows.map((r) => ({
    ...r,
    seat: seatState((seats.find((x) => x.teacher_id === r.id) ?? null) as never, now),
  }));
}

interface LogRow {
  id: number;
  at: string;
  action: string;
  target: string | null;
  details: unknown;
  admin_user_id: string | null;
}

/** Changes the activity log can undo: the action name → how to put back what was there before. */
type Undo = (details: Record<string, unknown>, d: AdminDeps, adminId: string) => Promise<void>;
const UNDO: Record<string, Undo> = {};
export const registerUndo = (action: string, fn: Undo) => {
  UNDO[action] = fn;
};

async function log(db: SupabaseClient, adminId: string, action: string, target: string, details: unknown) {
  await db.from("admin_log").insert({ admin_user_id: adminId, action, target, details });
}

export async function adminAction(token: string, action: string, b: Record<string, unknown>, d: AdminDeps) {
  const { db, now, admins } = d;

  if (action === "login") {
    await ensureBootstrapAdmin(admins, d.bootstrap?.email, d.bootstrap?.password);
    const out = await login(admins, b.email, b.password, now, b.device);
    await log(
      db,
      out.admin.id,
      "need_code" in out || "need_setup" in out ? "password_ok" : "login",
      `admin:${out.admin.id}`,
      {
        device: !("need_code" in out) && !("need_setup" in out),
      },
    );
    return out;
  }
  // The second step of signing in, and setting up the authenticator (the first time, or a new phone).
  if (action === "login_code") {
    const out = await loginCode(admins, token, b.code, b.trust, now);
    await log(db, out.admin.id, "login", `admin:${out.admin.id}`, { trusted_device: Boolean(out.device) });
    return out;
  }
  if (action === "totp_start" || action === "totp_confirm") {
    const { user, level } = await sessionOf(admins, token, now);
    if (level === "code") throw new AdminError(401, "signed out");
    if (action === "totp_start") {
      const t = await totpStart(admins, user);
      const svg = await QRCode.toString(t.uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
      return { ...t, qr_svg: svg, first_time: level === "setup", email: user.email };
    }
    const out = await totpConfirm(admins, token, b.code, now);
    await log(
      db,
      user.id,
      level === "setup" ? "authenticator_set_up" : "authenticator_changed",
      `admin:${user.id}`,
      null,
    );
    return out;
  }
  const me = await sessionAdmin(admins, token, now);
  const done = async (act: string, target: string, details: unknown) => {
    await log(db, me.id, act, target, details);
    return { ok: true };
  };
  const td: TrialDeps = { ...d.trial, now };

  switch (action) {
    case "overview": {
      const count = async (table: string, f?: (q: ReturnType<SupabaseClient["from"]>["select"]) => unknown) => {
        let q = db.from(table).select("*", { count: "exact", head: true });
        if (f) q = f(q as never) as typeof q;
        const { count: n } = await q;
        return n ?? 0;
      };
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const [contacts, teachers, parents, students, copies, plans, institutions] = await Promise.all([
        count("contacts"),
        count("teachers"),
        count("parents"),
        count("students"),
        count(
          "copies",
          (q) => (q as unknown as { gte: (c: string, v: string) => unknown }).gte("created_at", monthStart),
        ),
        count(
          "subscriptions",
          (q) =>
            (q as unknown as {
              in: (
                c: string,
                v: string[],
              ) => { gt: (c: string, v: string) => { neq: (c: string, v: string) => unknown } };
            })
              .in("status", ["active", "cancelled"]).gt("current_period_end", now.toISOString()).neq(
                "provider",
                "trial",
              ),
        ),
        count("institutions"),
      ]);
      const recent = must(
        await db.from("admin_log").select("at, action, target, details").order("at", { ascending: false }).limit(15),
      );
      return {
        me: adminView(me),
        counts: { contacts, teachers, parents, students, copies_this_month: copies, active_plans: plans, institutions },
        drive: await driveStatus(d),
        recent,
      };
    }

    case "search": {
      const q = String(b.q ?? "").trim();
      if (q.length < 2) return { people: [], institutions: [] };
      const digits = q.replace(/\D/g, "");
      const like = `%${q.replace(/[%_,()]/g, "")}%`;
      const people = must(
        await db.from("contacts").select("id, wa_id, name, role, ui_lang, created_at")
          .or(digits.length >= 4 ? `wa_id.ilike.%${digits}%,name.ilike.${like}` : `name.ilike.${like}`)
          .order("created_at", { ascending: false }).limit(30),
      );
      const institutions = must(
        await db.from("institutions").select("id, kind, name, town, staff_code")
          .or(`name.ilike.${like},staff_code.ilike.${like}`).limit(10),
      );
      // A child's name finds the parents who follow that child.
      const students = must(
        await db.from("students").select("id, roll_no, display_name").ilike("display_name", like).limit(15),
      ) as { id: string; roll_no: string; display_name: string | null }[];
      const parentsOf = students.length
        ? must(
          await db.from("parent_students").select(
            "student_id, parents!parent_students_parent_id_fkey(contact_id, contacts(id, wa_id, name, role, ui_lang))",
          )
            .in("student_id", students.map((x) => x.id)),
        ) as unknown as { student_id: string; parents: { contacts: Record<string, unknown> | null } | null }[]
        : [];
      for (const ps of parentsOf) {
        const c = ps.parents?.contacts;
        const st = students.find((x) => x.id === ps.student_id);
        if (c && !(people as { id: string }[]).some((p) => p.id === c.id)) {
          (people as Record<string, unknown>[]).push({
            ...c,
            note: `parent of ${st?.display_name ?? ""} (roll ${st?.roll_no})`,
          });
        }
      }
      return { people, institutions };
    }

    case "person": {
      const cid = id(b.contact_id, "contact");
      const contact = must(await db.from("contacts").select("*").eq("id", cid).maybeSingle());
      if (!contact) throw new AdminError(404, "not found");
      const teacher = must(await db.from("teachers").select("*").eq("contact_id", cid).maybeSingle()) as
        | Record<string, unknown>
        | null;
      const parent = must(await db.from("parents").select("*").eq("contact_id", cid).maybeSingle()) as
        | Record<string, unknown>
        | null;
      const out: Record<string, unknown> = { contact, teacher, parent };
      if (teacher) {
        out.institution = teacher.institution_id
          ? must(await db.from("institutions").select("id, name, kind").eq("id", teacher.institution_id).maybeSingle())
          : null;
        out.teacher_subscriptions = must(
          await db.from("subscriptions").select("*").eq("teacher_id", teacher.id).order("created_at", {
            ascending: false,
          })
            .limit(10),
        );
        out.student_count = (await db.from("students").select("*", { count: "exact", head: true })
          .eq("teacher_id", teacher.id)).count ?? 0;
      }
      if (parent) {
        out.children = must(
          await db.from("parent_students")
            .select(
              "student_id, subjects, course_subjects, keep_year, free_report_used, child_ref, students!parent_students_student_id_fkey(id, roll_no, display_name, standard, standard_label, teacher_id, division_id)",
            ).eq("parent_id", parent.id),
        );
        out.subscriptions = must(
          await db.from("subscriptions").select("*").eq("parent_id", parent.id).order("created_at", {
            ascending: false,
          })
            .limit(20),
        );
      }
      const inst = must(await db.from("institutions").select("id, name, kind").eq("admin_contact_id", cid));
      out.admin_of = inst;
      out.login = must(
        await db.from("user_logins").select("email, phone, last_login_at, created_at").eq("contact_id", cid)
          .maybeSingle(),
      );
      out.copies = must(
        await db.from("copies").select("id, status, total, max_total, subject, subject_name, created_at, drive_file_id")
          .eq("uploaded_by", cid).order("created_at", { ascending: false }).limit(8),
      );
      out.grants = must(
        await db.from("free_grants").select(
          "id, kind, plan, student_id, starts_at, ends_at, status, note, tell, created_at, students(display_name, roll_no)",
        ).eq("contact_id", cid).order("created_at", { ascending: false }).limit(30),
      );
      out.log = must(
        await db.from("admin_log").select("at, action, details").like("target", `%${cid}%`).order("at", {
          ascending: false,
        }).limit(10),
      );
      return out;
    }

    case "save_contact": {
      const cid = id(b.contact_id, "contact");
      const patch: Record<string, unknown> = {};
      if ("name" in b) patch.name = text(b.name, 60);
      if (b.ui_lang) {
        if (!["en", "mr", "hi", "gu", "ur"].includes(String(b.ui_lang))) throw new AdminError(400, "bad language");
        patch.ui_lang = b.ui_lang;
      }
      must(await db.from("contacts").update(patch).eq("id", cid));
      return await done("save_contact", `contact:${cid}`, patch);
    }

    case "save_teacher": {
      const tid = id(b.teacher_id, "teacher");
      const patch: Record<string, unknown> = {};
      if (b.plan) {
        if (!["free", "pro"].includes(String(b.plan))) throw new AdminError(400, "bad plan");
        patch.plan = b.plan;
      }
      if ("plan_until" in b) patch.plan_until = dateOrNull(b.plan_until);
      if ("paper_maker_until" in b) patch.paper_maker_until = dateOrNull(b.paper_maker_until);
      if ("lesson_planner_until" in b) patch.lesson_planner_until = dateOrNull(b.lesson_planner_until);
      if ("display_name" in b) patch.display_name = text(b.display_name, 60);
      if ("town" in b) patch.town = text(b.town, 60);
      must(await db.from("teachers").update(patch).eq("id", tid));
      const t = must(await db.from("teachers").select("contact_id").eq("id", tid).maybeSingle()) as
        | { contact_id: string }
        | null;
      return await done("save_teacher", `teacher:${tid} contact:${t?.contact_id ?? ""}`, patch);
    }

    case "save_student": {
      const sid = id(b.student_id, "student");
      const patch: Record<string, unknown> = {};
      if (b.roll_no) patch.roll_no = text(b.roll_no, 12)!.toUpperCase();
      if ("display_name" in b) patch.display_name = text(b.display_name, 60);
      if ("standard" in b) {
        const n = b.standard === "" || b.standard === null ? null : Number(b.standard);
        if (n !== null && !(Number.isInteger(n) && n >= 5 && n <= 12)) throw new AdminError(400, "standard 5 to 12");
        patch.standard = n;
      }
      must(await db.from("students").update(patch).eq("id", sid));
      return await done("save_student", `student:${sid} ${text(b.contact_id) ?? ""}`, patch);
    }

    case "save_link": {
      const pid = id(b.parent_id, "parent"), sid = id(b.student_id, "student");
      const patch: Record<string, unknown> = {};
      if ("keep_year" in b) patch.keep_year = Boolean(b.keep_year);
      must(await db.from("parent_students").update(patch).eq("parent_id", pid).eq("student_id", sid));
      return await done("save_link", `parent:${pid} student:${sid} ${text(b.contact_id) ?? ""}`, patch);
    }

    case "grant_plan": {
      // A plan given by hand (paid outside Zoho, a pilot, or a refund fix). Same row the payment flow creates.
      const pid = id(b.parent_id, "parent"), sid = id(b.student_id, "student");
      const code = String(b.plan ?? "") as keyof typeof PLANS;
      const plan = PLANS[code];
      if (!plan || plan.track === "teacher") throw new AdminError(400, "choose a parent plan");
      const until = dateOrNull(b.until);
      if (!until) throw new AdminError(400, "choose the end date");
      const link = must(
        await db.from("parent_students").select("child_ref").eq("parent_id", pid).eq("student_id", sid).maybeSingle(),
      ) as { child_ref: string | null } | null;
      if (!link) throw new AdminError(400, "this parent does not follow this student");
      const row = {
        parent_id: pid,
        student_id: link.child_ref ?? sid, // plans belong to the child's first student record
        plan: code,
        track: plan.track,
        amount_paise: Math.max(0, Math.round(Number(b.amount_rupees ?? 0) * 100)),
        status: "active",
        provider: "manual",
        provider_ref: text(b.note, 120),
        period_start: now.toISOString(),
        activated_at: now.toISOString(),
        current_period_end: until,
      };
      must(await db.from("subscriptions").insert(row));
      return await done("grant_plan", `parent:${pid} student:${sid} ${text(b.contact_id) ?? ""}`, row);
    }

    case "end_plan": {
      const subId = id(b.subscription_id, "subscription");
      const sub = must(await db.from("subscriptions").select("parent_id, teacher_id").eq("id", subId).maybeSingle()) as
        | { parent_id: string | null; teacher_id: string | null }
        | null;
      if (!sub) throw new AdminError(404, "no such plan");
      const patch = { status: "expired", current_period_end: now.toISOString() };
      must(await db.from("subscriptions").update(patch).eq("id", subId));
      return await done(
        "end_plan",
        `subscription:${subId} parent:${sub.parent_id ?? ""} ${text(b.contact_id) ?? ""}`,
        patch,
      );
    }

    case "extend_plan": {
      const subId = id(b.subscription_id, "subscription");
      const until = dateOrNull(b.until);
      if (!until) throw new AdminError(400, "choose the end date");
      const patch = { status: "active", current_period_end: until };
      must(await db.from("subscriptions").update(patch).eq("id", subId));
      return await done("extend_plan", `subscription:${subId} ${text(b.contact_id) ?? ""}`, patch);
    }

    // ---------- free add-ons, with a start and an end date ----------
    case "grant_give": {
      const cid = id(b.contact_id, "contact");
      const kind = String(b.kind ?? "");
      const teacherKinds = ["teacher_pro", "paper_maker", "lesson_planner"];
      if (![...teacherKinds, "tests_addon", "plan"].includes(kind)) throw new AdminError(400, "choose the add-on");
      const today = dayIST(now);
      const startDay = String(b.starts ?? "").trim() || today;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDay)) throw new AdminError(400, "choose the start date");
      // From today: at once. A later day: from its start (India time); the 10-minute tick switches it on.
      const startsAt = startDay <= today ? now : new Date(`${startDay}T00:00:00+05:30`);
      const endsAt = dateOrNull(b.until);
      if (!endsAt) throw new AdminError(400, "choose the end date");
      if (new Date(endsAt) <= startsAt || new Date(endsAt) <= now) {
        throw new AdminError(400, "the end date must be after the start date");
      }
      if (new Date(endsAt).getTime() - startsAt.getTime() > 3 * 366 * 864e5) {
        throw new AdminError(400, "at most 3 years at a time");
      }
      const row: Record<string, unknown> = {
        kind,
        contact_id: cid,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt,
        status: "scheduled", // apply_free_grants switches it on when the start comes (now, for today)
        note: text(b.note, 200),
        tell: b.tell !== false && b.tell !== "false",
        given_by: me.id,
      };
      if (teacherKinds.includes(kind)) {
        const t = must(await db.from("teachers").select("id").eq("contact_id", cid).maybeSingle()) as
          | { id: string }
          | null;
        if (!t) throw new AdminError(400, "this person is not a teacher");
        row.teacher_id = t.id;
      } else {
        const p = must(await db.from("parents").select("id").eq("contact_id", cid).maybeSingle()) as
          | { id: string }
          | null;
        if (!p) throw new AdminError(400, "this person is not a parent");
        const sid = id(b.student_id, "child");
        const link = must(
          await db.from("parent_students").select("student_id").eq("parent_id", p.id).eq("student_id", sid)
            .maybeSingle(),
        );
        if (!link) throw new AdminError(400, "this parent does not follow this child");
        row.parent_id = p.id;
        row.student_id = sid;
        if (kind === "plan") {
          const code = String(b.plan ?? "");
          if (!(code in PLANS) || PLANS[code as keyof typeof PLANS].track === "teacher") {
            throw new AdminError(400, "choose a parent plan");
          }
          row.plan = code;
        }
      }
      const g = must(await db.from("free_grants").insert(row).select("id").single()) as { id: string };
      must(await db.rpc("apply_free_grants"));
      const saved = must(await db.from("free_grants").select("id, status, starts_at, ends_at").eq("id", g.id).single());
      await log(db, me.id, "grant_give", `contact:${cid} grant:${g.id}`, {
        grant_id: g.id,
        ...row,
        given_by: undefined,
      });
      return saved;
    }
    case "grant_cancel": {
      const gid = id(b.grant_id, "free add-on");
      const r = must(await db.rpc("cancel_free_grant", { p_id: gid })) as string;
      if (r === "missing") throw new AdminError(404, "no such free add-on");
      return await done("grant_cancel", `grant:${gid} ${text(b.contact_id) ?? ""}`, { grant_id: gid, result: r });
    }

    // ---------- schools and colleges ----------
    case "institution": {
      const iid = id(b.institution_id, "institution");
      const inst = must(await db.from("institutions").select("*").eq("id", iid).maybeSingle());
      if (!inst) throw new AdminError(404, "not found");
      const [standards, divisions, staff, admin] = await Promise.all([
        db.from("institution_standards").select("*").eq("institution_id", iid).order("standard_label"),
        db.from("divisions").select("id, standard_label, name, join_code").eq("institution_id", iid).order(
          "standard_label",
        ),
        db.from("teachers").select("id, contact_id, contacts(name, wa_id)").eq("institution_id", iid),
        (inst as { admin_contact_id: string | null }).admin_contact_id
          ? db.from("contacts").select("id, name, wa_id").eq(
            "id",
            (inst as { admin_contact_id: string }).admin_contact_id,
          )
            .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      return {
        institution: inst,
        admin: must(admin as never),
        standards: must(standards),
        divisions: must(divisions),
        staff: await withSeats(db, must(staff) as { id: string }[], now),
      };
    }
    case "add_institution": {
      const kind = String(b.kind ?? "");
      if (!["school", "jr_college", "degree"].includes(kind)) throw new AdminError(400, "bad kind");
      const name = text(b.name, 100);
      const wa = String(b.admin_wa ?? "").replace(/\D/g, "");
      if (!name || wa.length < 10) throw new AdminError(400, "name and the Principal's WhatsApp number are needed");
      const res = must(
        await db.rpc("add_institution", {
          p_kind: kind,
          p_name: name,
          p_town: text(b.town, 60),
          p_admin_wa: wa.length === 10 ? `91${wa}` : wa,
        }),
      ) as { institution_id: string; staff_code: string }[];
      await log(db, me.id, "add_institution", `institution:${res[0].institution_id}`, { name, kind });
      return res[0];
    }
    case "save_institution": {
      const iid = id(b.institution_id, "institution");
      const patch: Record<string, unknown> = {};
      if ("name" in b) patch.name = text(b.name, 100);
      if ("town" in b) patch.town = text(b.town, 60);
      if ("year_end" in b) patch.year_end = text(b.year_end, 10);
      must(await db.from("institutions").update(patch).eq("id", iid));
      return await done("save_institution", `institution:${iid}`, patch);
    }
    case "add_standard": {
      const iid = id(b.institution_id, "institution");
      const label = text(b.standard_label, 30);
      const year = text(b.academic_year, 9);
      if (!label || !year || !/^\d{4}-\d{2}$/.test(year)) throw new AdminError(400, "standard and year like 2026-27");
      const row = {
        institution_id: iid,
        standard_label: label,
        board: b.board ? String(b.board) : null,
        academic_year: year,
        fee_paise: Math.round(Number(b.fee_rupees ?? 0) * 100),
        course_subjects: String(b.course_subjects ?? "").split(",").map((x) => x.trim()).filter(Boolean),
      };
      must(await db.from("institution_standards").insert(row));
      return await done("add_standard", `institution:${iid}`, row);
    }
    case "save_standard": {
      const sid = id(b.standard_id, "standard");
      const patch: Record<string, unknown> = {};
      if ("paid" in b) patch.paid_at = b.paid ? now.toISOString() : null;
      if ("paper_maker" in b) patch.paper_maker = Boolean(b.paper_maker);
      if ("lesson_planner" in b) patch.lesson_planner = Boolean(b.lesson_planner);
      const row = must(
        await db.from("institution_standards").update(patch).eq("id", sid).select("institution_id").single(),
      ) as {
        institution_id: string;
      };
      return await done("save_standard", `institution:${row.institution_id} standard:${sid}`, patch);
    }
    case "add_division": {
      const iid = id(b.institution_id, "institution");
      const label = text(b.standard_label, 30), name = text(b.name, 5);
      if (!label || !name) throw new AdminError(400, "standard and division");
      const res = must(await db.rpc("add_division", { p_institution: iid, p_standard: label, p_name: name })) as {
        division_id: string;
        join_code: string;
      }[];
      await log(db, me.id, "add_division", `institution:${iid}`, { label, name });
      return res[0];
    }

    // ---------- admins ----------
    case "logout": {
      await logout(admins, token);
      return { ok: true };
    }
    case "admins": {
      return { admins: (await admins.list()).map(adminView), me: me.id };
    }

    // ---------- the activity log ----------
    case "log_list": {
      let q = db.from("admin_log").select("id, at, action, target, details, admin_user_id").order("id", {
        ascending: false,
      }).limit(100);
      const f = text(b.q, 60)?.replace(/[%,()]/g, "");
      if (f) q = q.or(`action.ilike.%${f}%,target.ilike.%${f}%`);
      if (b.admin) q = q.eq("admin_user_id", id(b.admin, "admin"));
      if (b.before && /^\d+$/.test(String(b.before))) q = q.lt("id", Number(b.before));
      const rows = must(await q) as LogRow[];
      const list = await admins.list();
      const name = new Map(list.map((a) => [a.id, a.name || a.email]));
      return {
        admins: list.map((a) => ({ id: a.id, name: a.name, email: a.email })),
        rows: rows.map((r) => ({
          ...r,
          admin: r.admin_user_id ? name.get(r.admin_user_id) ?? "" : "",
          undo: Boolean(UNDO[r.action] && r.details && !(r.details as { undone_at?: string }).undone_at),
        })),
      };
    }
    case "log_undo": {
      const row = must(
        await db.from("admin_log").select("id, at, action, target, details, admin_user_id").eq("id", Number(b.id))
          .maybeSingle(),
      ) as LogRow | null;
      const undo = row && UNDO[row.action];
      if (!row || !undo || !row.details) throw new AdminError(400, "This change can't be undone here.");
      const det = row.details as Record<string, unknown>;
      if (det.undone_at) throw new AdminError(409, "Already undone.");
      await undo(det, d, me.id);
      must(
        await db.from("admin_log").update({ details: { ...det, undone_at: now.toISOString(), undone_by: me.id } })
          .eq("id", row.id),
      );
      return await done("undo", row.target ?? "", { log_id: row.id, action: row.action });
    }
    case "admin_add": {
      const a = await addAdmin(admins, me, b);
      await log(db, me.id, "admin_add", `admin:${a.id}`, { email: a.email });
      return a;
    }
    case "admin_disable":
    case "admin_enable": {
      const a = await setAdminDisabled(admins, me, id(b.id), action === "admin_disable");
      await log(db, me.id, action, `admin:${a.id}`, { email: a.email });
      return a;
    }
    // ---------- prices, limits and switches ----------
    case "config_view":
      return await configView(db);
    case "config_save": {
      const out = await saveConfig(db, (b.changes ?? {}) as Record<string, unknown>, now);
      const changed = Object.keys({ ...out.before, ...out.after }).filter((k) => out.before[k] !== out.after[k]);
      await log(db, me.id, "config_save", "config", { changed, before: out.before, after: out.after });
      return { ok: true, changed };
    }

    // ---------- open someone's dashboard as they see it (view only, 30 minutes) ----------
    case "view_as": {
      const cid = id(b.contact_id, "person");
      const c = must(await db.from("contacts").select("id, name, wa_id").eq("id", cid).maybeSingle()) as
        | { id: string; name: string | null; wa_id: string }
        | null;
      if (!c) throw new AdminError(404, "No such person.");
      const token = await viewOnlySession(new SupabaseUsers(db), cid, me.id, now);
      await log(db, me.id, "view_as", `contact:${cid}`, { name: c.name });
      return { url: `/app.html#va=${token}`, name: c.name };
    }

    // ---------- jobs, copies and messages ----------
    case "ops_overview":
      return await opsOverview(db, now);
    case "job_retry":
      await jobRetry(db, b.id, now);
      return await done("job_retry", `job:${b.id}`, null);
    case "job_cancel":
      await jobCancel(db, b.id, now);
      return await done("job_cancel", `job:${b.id}`, null);
    case "copy_find":
      return await copyFind(db, b.id);
    case "copy_remark": {
      const c = await copyFind(db, b.id);
      await enqueue(db, "remark_copy", { copy_id: c.copy.id });
      return await done("copy_remark", `copy:${c.copy.id}`, null);
    }
    case "copy_resend": {
      const c = await copyFind(db, b.id);
      await enqueue(db, "send_report", { copy_id: c.copy.id });
      return await done("copy_resend", `copy:${c.copy.id}`, null);
    }
    case "send_message": {
      const cid = id(b.contact_id, "person");
      const msg = String(b.text ?? "").trim().slice(0, 4000);
      if (!msg) throw new AdminError(400, "Type the message.");
      await enqueue(db, "admin_message", { contact_id: cid, text: msg });
      return await done("send_message", `contact:${cid}`, { text: msg });
    }

    // ---------- all data (view and change; no deleting) ----------
    case "data_tables":
      return await dataTables(db);
    case "data_rows":
      return await dataRows(db, b);
    case "data_update": {
      const out = await dataUpdate(db, b);
      await log(db, me.id, "data_update", `${out.table}:${Object.values(out.key).join("/")}`, out);
      return { ok: true };
    }

    // ---------- WhatsApp messages ----------
    case "messages_view":
      return await messagesView(db);
    case "message_save": {
      const out = await saveMessage(db, b.lang, b.key, b.text === null ? null : b.text, now);
      await log(db, me.id, "message_save", `message:${b.key}:${b.lang}`, { lang: b.lang, key: b.key, ...out });
      return { ok: true };
    }

    // ---------- editing the website ----------
    case "site_state":
      return await siteState(db);
    case "site_edit_save":
      return await saveEdit(db, me.id, b, now);
    case "site_setting_save":
      return await saveSetting(db, me.id, b.key, b.value, now);
    case "site_discard": {
      const out = await discardDrafts(db, b.page);
      await log(db, me.id, "site_discard", `site:${b.page ?? "all"}`, out);
      return out;
    }
    case "site_publish": {
      const prev = must(await db.from("site_releases").select("id").order("id", { ascending: false }).limit(1)) as {
        id: number;
      }[];
      const out = await publish(db, me.id, b.note, now);
      await log(db, me.id, "site_publish", `release:${out.release}`, { ...out, previous: prev[0]?.id ?? 0 });
      return out;
    }
    case "site_rollback": {
      const out = await rollback(db, me.id, b.release, now);
      await log(db, me.id, "site_rollback", `release:${out.release}`, { to: Number(b.release), ...out });
      return out;
    }
    case "site_upload": {
      const ext = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" } as Record<
        string,
        string
      >)[String(b.type ?? "")];
      if (!ext) throw new AdminError(400, "Use a PNG, JPEG, WebP or GIF picture.");
      const name = `${crypto.randomUUID()}.${ext}`;
      const up = must(await db.storage.from("site").createSignedUploadUrl(`media/${name}`)) as { signedUrl: string };
      return { url: up.signedUrl, src: `/media/${name}` };
    }

    // ---------- this admin's sign-in safety ----------
    case "recovery_new": {
      const out = await newRecovery(admins, me);
      await log(db, me.id, "recovery_codes_new", `admin:${me.id}`, null);
      return out;
    }
    case "signout_everywhere": {
      await signOutEverywhere(admins, me, token, now);
      return await done("signout_everywhere", `admin:${me.id}`, null);
    }
    case "admin_totp_reset": {
      const out = await resetAuthenticator(admins, me, id(b.id));
      await log(db, me.id, "admin_authenticator_reset", `admin:${out.id}`, { email: out.email });
      return out;
    }
    case "admin_reset_password": {
      const target = id(b.id);
      await resetAdminPassword(admins, me, target, b.password);
      return await done("admin_reset_password", `admin:${target}`, null);
    }
    case "password": {
      await changePassword(admins, me, b, token, now);
      return await done("password", `admin:${me.id}`, null);
    }

    // ---------- free web trials ----------
    case "trials":
      return { trials: await listTrials(td), ...(await trialTargets(td)) };
    case "trial_create": {
      const out = await startTrial(b, me.id, td);
      await log(db, me.id, "trial_create", `trial:${out.trial.id}`, {
        kind: out.trial.kind,
        teacher: out.trial.teacher_name,
        class: out.trial.class_name,
        days_left: out.trial.days_left,
        families: (out.trial as { families?: number }).families ?? 0,
      });
      return out;
    }
    // ---------- parents who signed up on the website ----------
    case "parents_overview": {
      const links = must(
        await db.from("link_requests").select(
          "id, parent_id, own_student_id, target_kind, target_id, target_label, roll_no, status, note, created_at, decided_at, own:students!link_requests_own_student_id_fkey(display_name, standard, standard_label), parents(contacts(name, wa_id))",
        ).order("created_at", { ascending: false }).limit(60),
      );
      const plans = must(
        await db.from("plan_requests").select(
          "id, plan, created_at, handled_at, student_id, students(display_name, standard, standard_label), parents(contact_id, contacts(name, wa_id))",
        ).order("created_at", { ascending: false }).limit(60),
      );
      const leads = must(
        await db.from("child_details").select(
          "school_name, school_area, medium, tuition_name, tuition_teacher, tuition_area, tuition_phone, created_at, students(display_name, standard, standard_label), parents(contact_id, contacts(name, wa_id))",
        ).order("created_at", { ascending: false }).limit(500),
      );
      return { links, plans, leads };
    }
    case "link_decide": {
      const rid = id(b.id, "request");
      const r = must(await db.from("link_requests").select("*").eq("id", rid).maybeSingle()) as
        | (LinkRequest & { status: string })
        | null;
      if (!r) throw new AdminError(404, "not found");
      if (r.status !== "pending") throw new AdminError(409, "This request was already decided.");
      if (b.approve !== true) {
        must(
          await db.from("link_requests").update({
            status: "rejected",
            note: text(b.note, 200),
            decided_at: now.toISOString(),
            decided_by: `admin:${me.id}`,
          }).eq("id", rid),
        );
        await log(db, me.id, "link_reject", `parent:${r.parent_id}`, { request: rid });
        return { ok: true };
      }
      const own = must(
        await db.from("students").select("display_name, board, standard, standard_label").eq("id", r.own_student_id)
          .single(),
      ) as { display_name: string | null; board: null; standard: number | null; standard_label: string | null };
      const roll = text(b.roll, 12) ?? r.roll_no;
      const out = await approveLink(
        { ...r, roll_no: roll },
        own,
        { repo: td.repo, accounts: new SupabaseAccounts(db), now },
        async (parentId, studentId, coveredBy) => {
          must(
            await db.from("parent_students").update({ covered_by: coveredBy }).eq("parent_id", parentId).eq(
              "student_id",
              studentId,
            ),
          );
        },
      );
      must(
        await db.from("link_requests").update({
          status: "approved",
          roll_no: roll,
          linked_student_id: out.student_id,
          note: text(b.note, 200),
          decided_at: now.toISOString(),
          decided_by: `admin:${me.id}`,
        }).eq("id", rid),
      );
      await log(db, me.id, "link_approve", `parent:${r.parent_id}`, { request: rid, student: out.student_id });
      return { ok: true };
    }
    case "plan_request_done": {
      const rid = id(b.id, "request");
      must(await db.from("plan_requests").update({ handled_at: now.toISOString() }).eq("id", rid));
      return { ok: true };
    }
    case "addon_give": {
      // The parents' add-on (20 more tests a month) for 30 days, from today or from the end of the current one.
      const rid = id(b.id, "request");
      const r = must(
        await db.from("plan_requests").select("parent_id, student_id, plan").eq("id", rid).maybeSingle(),
      ) as
        | { parent_id: string; student_id: string; plan: string }
        | null;
      if (!r || r.plan !== TESTS_ADDON.code) throw new AdminError(404, "not an add-on request");
      const link = must(
        await db.from("parent_students").select("tests_addon_until").eq("parent_id", r.parent_id).eq(
          "student_id",
          r.student_id,
        ).maybeSingle(),
      ) as { tests_addon_until: string | null } | null;
      if (!link) throw new AdminError(404, "the child is no longer linked");
      const from = link.tests_addon_until && new Date(link.tests_addon_until) > now
        ? new Date(link.tests_addon_until)
        : now;
      const until = new Date(from.getTime() + TESTS_ADDON.days * 864e5).toISOString();
      must(
        await db.from("parent_students").update({ tests_addon_until: until }).eq("parent_id", r.parent_id).eq(
          "student_id",
          r.student_id,
        ),
      );
      must(await db.from("plan_requests").update({ handled_at: now.toISOString() }).eq("id", rid));
      await log(db, me.id, "addon_give", `student:${r.student_id}`, { until });
      return { until };
    }
    // ---------- staff access (₹49 a year each, 2 subjects) and tickets ----------
    // ---------- practice papers: check each new paper's questions and answer key before families get it ----------
    case "practice_review": {
      const bank = new SupabasePracticeBank(db);
      return { papers: await bank.forReview(40) };
    }
    case "practice_approve": {
      const pid = id(b.id, "paper");
      const out = await approvePractice(pid, b.edits, me.id, {
        bank: new SupabasePracticeBank(db),
        now,
        createPaper: async (parentId, f) =>
          must(
            await db.from("papers").insert({ ...f, parent_id: parentId, teacher_id: null }).select("id").single(),
          ) as { id: string },
        updatePaper: async (paperId, patch) => {
          must(await db.from("papers").update(patch).eq("id", paperId));
        },
      });
      await log(db, me.id, "practice_approve", `practice:${pid}`, { given: out.given });
      return out;
    }
    case "practice_reject": {
      const pid = id(b.id, "paper");
      const out = await rejectPractice(pid, me.id, { bank: new SupabasePracticeBank(db), now });
      await log(db, me.id, "practice_reject", `practice:${pid}`, { told: out.told, note: text(b.note, 300) });
      return out;
    }
    case "staff_overview": {
      const tickets = must(
        await db.from("support_tickets").select("*").eq("status", "open").order("created_at", { ascending: true }),
      ) as {
        id: string;
        contact_id: string;
        kind: string;
        teacher_id: string | null;
        institution_id: string | null;
        details: Record<string, unknown>;
        created_at: string;
      }[];
      const contactIds = [...new Set(tickets.map((t) => t.contact_id))];
      const teacherIds = [...new Set(tickets.map((t) => t.teacher_id).filter(Boolean))] as string[];
      const instIds = [...new Set(tickets.map((t) => t.institution_id).filter(Boolean))] as string[];
      const [contacts, teachers, insts] = await Promise.all([
        contactIds.length
          ? db.from("contacts").select("id, name, wa_id").in("id", contactIds)
          : Promise.resolve({ data: [], error: null }),
        teacherIds.length
          ? db.from("teachers").select("id, display_name, class_owner_id, institution_id, contacts(name)").in(
            "id",
            teacherIds,
          )
          : Promise.resolve({ data: [], error: null }),
        instIds.length
          ? db.from("institutions").select("id, name").in("id", instIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const cs = must(contacts as never) as { id: string; name: string | null; wa_id: string }[];
      const ts = must(teachers as never) as {
        id: string;
        display_name: string | null;
        class_owner_id: string | null;
        institution_id: string | null;
        contacts: { name: string | null } | null;
      }[];
      const is = must(insts as never) as { id: string; name: string }[];
      return {
        price_rupees: 49,
        tickets: tickets.map((t) => {
          const c = cs.find((x) => x.id === t.contact_id);
          const tc = ts.find((x) => x.id === t.teacher_id);
          return {
            ...t,
            from_name: c?.name ?? null,
            from_wa: c?.wa_id ?? null,
            teacher_name: tc?.contacts?.name ?? null,
            // staff_access from a tuition class: teacher_id is the class owner
            owner: t.institution_id
              ? {
                kind: "institution",
                id: t.institution_id,
                name: is.find((x) => x.id === t.institution_id)?.name ?? null,
              }
              : t.kind === "staff_access"
              ? { kind: "class", id: t.teacher_id, name: tc?.display_name ?? tc?.contacts?.name ?? null }
              : tc?.class_owner_id
              ? { kind: "class", id: tc.class_owner_id, name: null }
              : null,
          };
        }),
      };
    }
    case "staff_activate": {
      // After payment: access for a year (from today, or from the end of the paid year if it's still running).
      const owner = b.institution_id
        ? { institution_id: id(b.institution_id, "institution") }
        : { owner_teacher_id: id(b.owner_teacher_id, "class") };
      const ids = (Array.isArray(b.teacher_ids) ? b.teacher_ids : []).map(String);
      if (!ids.length) throw new AdminError(400, "choose staff");
      const months = Math.min(24, Math.max(1, Math.round(Number(b.months) || 12)));
      const out = await activateSeats(new SupabaseStaff(db), owner, ids, now, months);
      if (b.ticket_id) {
        must(
          await db.from("support_tickets").update({ status: "done", resolved_at: now.toISOString() }).eq(
            "id",
            id(b.ticket_id, "ticket"),
          ),
        );
      }
      await log(db, me.id, "staff_activate", JSON.stringify(owner), { out, months });
      return { activated: out };
    }
    case "staff_subjects_set": {
      // Fixing a staff member's subjects (a ticket): they stay chosen for the paid year.
      const tid = id(b.teacher_id, "teacher");
      const store = new SupabaseStaff(db);
      const seat = await store.seatOf(tid);
      if (!seat) throw new AdminError(404, "no seat");
      const subjects = cleanSubjects(b.subjects);
      if (subjects.length > 2) throw new AdminError(400, "2 subjects at most");
      const owner = seat.institution_id
        ? { institution_id: seat.institution_id }
        : { owner_teacher_id: seat.owner_teacher_id! };
      await store.saveSeat(tid, owner, { subjects, subjects_locked_until: seat.paid_until });
      if (b.ticket_id) {
        must(
          await db.from("support_tickets").update({ status: "done", resolved_at: now.toISOString() }).eq(
            "id",
            id(b.ticket_id, "ticket"),
          ),
        );
      }
      await log(db, me.id, "staff_subjects_set", `teacher:${tid}`, { subjects });
      return { subjects };
    }
    case "ticket_close": {
      const status = b.status === "declined" ? "declined" : "done";
      must(
        await db.from("support_tickets").update({
          status,
          admin_note: text(b.note, 300),
          resolved_at: now.toISOString(),
        }).eq("id", id(b.id, "ticket")),
      );
      return { ok: true };
    }
    case "login_link": {
      // A one-time link (7 days) for a teacher, parent, Principal or Head of Department to set their password.
      const cid = id(b.contact_id, "contact");
      const contact = must(await db.from("contacts").select("id").eq("id", cid).maybeSingle());
      if (!contact) throw new AdminError(404, "not found");
      const out = await newLoginLink(new SupabaseUsers(db), cid, `admin:${me.id}`, td.siteUrl, now);
      await log(db, me.id, "login_link", `contact:${cid}`, { expires_at: out.expires_at });
      return out;
    }
    case "trial_link": {
      const out = await trialLink(b.id, td);
      await log(db, me.id, "trial_link", `trial:${String(b.id)}`, null);
      return out;
    }
    case "trial_extend": {
      const out = await extendTrial(b.id, b.days, td);
      await log(db, me.id, "trial_extend", `trial:${out.id}`, { ends_at: out.ends_at });
      return out;
    }
    case "trial_end": {
      const out = await endTrial(b.id, td);
      await log(db, me.id, "trial_end", `trial:${out.id}`, null);
      return out;
    }

    // ---------- Google Drive ----------
    case "drive_connect": {
      if (!d.driveClientId) {
        throw new AdminError(400, "Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET to GitHub first.");
      }
      const nonce = newToken();
      await d.drive.set("drive_oauth_state", `${nonce}|${now.getTime() + 10 * 60e3}`);
      await log(db, me.id, "drive_connect", "drive", null);
      return { url: authUrl(d.driveClientId, `${d.supabaseUrl}/functions/v1/drive-connect`, nonce) };
    }
    case "drive_disconnect": {
      await d.drive.deleteSecret("drive_refresh_token");
      for (const k of ["drive_account", "drive_connected_at", "drive_error"]) await d.drive.set(k, null);
      return await done("drive_disconnect", "drive", null);
    }
  }
  throw new AdminError(400, "unknown action");
}

export async function driveStatus(d: AdminDeps) {
  const [account, at, error, folder] = await Promise.all([
    d.drive.get("drive_account"),
    d.drive.get("drive_connected_at"),
    d.drive.get("drive_error"),
    d.drive.get("drive_folder_id"),
  ]);
  const kept = (await d.db.from("copies").select("*", { count: "exact", head: true }).not("drive_file_id", "is", null))
    .count ?? 0;
  return {
    configured: Boolean(d.driveClientId),
    connected: Boolean(account),
    account,
    connected_at: at,
    error,
    folder,
    kept,
  };
}

// Undoing a publish (from the activity log) puts back the release before it.
registerUndo("site_publish", async (det, d, adminId) => {
  await rollback(d.db, adminId, det.previous ?? 0, d.now);
});

// Undoing a change of prices, limits or switches puts back the values from before it.
registerUndo("config_save", async (det, d) => {
  await writeConfig(d.db, (det.before ?? {}) as Record<string, unknown>, d.now);
});

// Undoing a changed WhatsApp message puts back its earlier wording.
registerUndo("message_save", async (det, d) => {
  await restoreMessage(d.db, String(det.lang), String(det.key), (det.before as string | null) ?? null, d.now);
});

// Undoing a free add-on takes it away (a running one puts back the end date from before it).
registerUndo("grant_give", async (det, d) => {
  must(await d.db.rpc("cancel_free_grant", { p_id: String(det.grant_id) }));
});

// Undoing a change made in "All data" puts the columns back as they were.
registerUndo("data_update", async (det, d) => {
  await dataRestore(d.db, String(det.table), det.key as Record<string, unknown>, det.before as Record<string, unknown>);
});
