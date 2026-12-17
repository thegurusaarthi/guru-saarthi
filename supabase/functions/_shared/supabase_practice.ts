// Supabase implementation of PracticeStore (taught_topics, upcoming_tests, practice_*, mini_tests).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { QRow } from "./lessonplan.ts";
import { topicKey } from "./practice.ts";
import type {
  BankKey,
  BankQuestion,
  ClassRef,
  Level,
  MiniTest,
  Mistake,
  NightlyTarget,
  PracticeItem,
  PracticeSet,
  PracticeState,
  PracticeStore,
  Scope,
  Taught,
  TaughtSource,
  UpcomingTest,
  WrongQuestion,
} from "./practice.ts";

function must<T>(r: { data: T; error: { message: string; code?: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const ITEM_COLS =
  "id, student_id, kind, subject_key, topic, question, key_points, lang, status, step, times_right, times_wrong, due_on, last_asked_on, last_answered_at, last_right, created_at, bank_id";

/** Row values of a scope (missing parts become null, so the unique index treats them alike). */
function scopeRow(s: Scope) {
  return {
    teacher_id: s.teacher_id ?? null,
    batch_id: s.batch_id ?? null,
    division_id: s.division_id ?? null,
    institution_id: s.institution_id ?? null,
    student_id: s.student_id ?? null,
    standard: s.standard ?? null,
  };
}

// deno-lint-ignore no-explicit-any
function whereScope(q: any, s: Scope, withStudent = true) {
  const r = scopeRow(s);
  const keys = withStudent ? ["teacher_id", "batch_id", "division_id", "institution_id", "student_id", "standard"] : [
    "teacher_id",
    "batch_id",
    "division_id",
    "standard",
  ];
  for (const k of keys) {
    const v = (r as Record<string, string | null>)[k];
    q = v === null ? q.is(k, null) : q.eq(k, v);
  }
  return q;
}

export class SupabasePractice implements PracticeStore {
  constructor(private db: SupabaseClient) {}

  async targets() {
    return must(await this.db.rpc("nightly_targets")) as NightlyTarget[];
  }
  async planOf(parentId: string, studentId: string) {
    const rows = must(
      await this.db.from("subscriptions").select("plan, current_period_end, main:main_subscription_id(plan)")
        .eq("parent_id", parentId).eq("student_id", studentId).in("status", ["active", "cancelled"])
        .gt("current_period_end", new Date().toISOString()).order("current_period_end", { ascending: false }).limit(1),
    ) as unknown as { plan: string; main: { plan: string } | { plan: string }[] | null }[];
    const main = Array.isArray(rows[0]?.main) ? rows[0].main[0] : rows[0]?.main;
    return rows[0] ? main?.plan ?? rows[0].plan : null;
  }
  async setNightlyOff(parentId: string, off: boolean) {
    must(await this.db.from("parents").update({ nightly_off: off }).eq("id", parentId));
  }

  async taught(studentId: string) {
    return must(await this.db.rpc("taught_for_student", { p_student: studentId })) as Taught[];
  }
  async addTaught(scope: Scope, subjectKey: string, topics: string[], source: TaughtSource, sourceId?: string | null) {
    const rows = [...new Set(topics.map((x) => x.trim()).filter(Boolean))].map((topic) => ({
      ...scopeRow(scope),
      subject_key: subjectKey,
      topic: topic.slice(0, 80),
      source,
      source_id: sourceId ?? null,
    }));
    if (!rows.length) return;
    // The unique index is on expressions, so insert one by one and ignore duplicates.
    for (const r of rows) {
      const { error } = await this.db.from("taught_topics").insert(r);
      if (error && error.code !== "23505") throw new Error(error.message);
    }
  }
  async removeTaught(scope: Scope, subjectKey: string, topic: string) {
    const q = this.db.from("taught_topics").delete().eq("subject_key", subjectKey).ilike(
      "topic",
      topic.replace(/[%_\\]/g, "\\$&"),
    );
    must(await whereScope(q, scope));
  }
  async listTaught(scope: Scope) {
    const q = this.db.from("taught_topics").select("subject_key, topic, source, created_at").order("created_at");
    return must(await whereScope(q, scope)) as {
      subject_key: string;
      topic: string;
      source: string;
      created_at: string;
    }[];
  }
  async mistakes(studentId: string, sinceIso: string) {
    return must(await this.db.rpc("student_mistakes", { p_student: studentId, p_since: sinceIso })) as Mistake[];
  }
  async testsFor(studentId: string, from: string, to: string) {
    return must(
      await this.db.rpc("tests_for_student", { p_student: studentId, p_from: from, p_to: to }),
    ) as UpcomingTest[];
  }
  async addTest(scope: Scope, subjectKey: string, testOn: string, chapters: string[]) {
    const r = scopeRow(scope);
    return must(
      await this.db.from("upcoming_tests").insert({
        teacher_id: r.teacher_id,
        batch_id: r.batch_id,
        division_id: r.division_id,
        standard: r.standard,
        subject_key: subjectKey,
        test_on: testOn,
        chapters,
      }).select("id, subject_key, test_on, chapters").single(),
    ) as UpcomingTest;
  }
  async listTests(scope: Scope, from: string) {
    const q = this.db.from("upcoming_tests").select("id, subject_key, test_on, chapters").gte("test_on", from).order(
      "test_on",
    );
    return must(await whereScope(q, scope, false)) as UpcomingTest[];
  }
  async removeTest(scope: Scope, id: string) {
    must(await whereScope(this.db.from("upcoming_tests").delete().eq("id", id), scope, false));
  }

  async getState(studentId: string) {
    return must(
      await this.db.from("practice_state").select("student_id, rotation, pointer, parent_turn").eq(
        "student_id",
        studentId,
      )
        .maybeSingle(),
    ) as PracticeState | null;
  }
  async saveState(s: PracticeState) {
    must(
      await this.db.from("practice_state").upsert({ ...s, updated_at: new Date().toISOString() }, {
        onConflict: "student_id",
      }),
    );
  }
  async dueItems(studentId: string, today: string) {
    return must(
      await this.db.from("practice_items").select(ITEM_COLS).eq("student_id", studentId).eq("kind", "practice")
        .eq("status", "repeat").lte("due_on", today).order("due_on"),
    ) as PracticeItem[];
  }
  async answeredSince(studentId: string, sinceIso: string) {
    return must(
      await this.db.from("practice_items").select(ITEM_COLS).eq("student_id", studentId).eq("kind", "practice")
        .gte("last_answered_at", sinceIso),
    ) as PracticeItem[];
  }
  async createItems(items: Parameters<PracticeStore["createItems"]>[0]) {
    if (!items.length) return [];
    return must(await this.db.from("practice_items").insert(items).select(ITEM_COLS)) as PracticeItem[];
  }
  async updateItem(id: string, patch: Partial<PracticeItem>) {
    must(await this.db.from("practice_items").update(patch).eq("id", id));
  }
  async getItems(ids: string[]) {
    if (!ids.length) return [];
    const rows = must(await this.db.from("practice_items").select(ITEM_COLS).in("id", ids)) as PracticeItem[];
    return ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is PracticeItem => Boolean(r));
  }

  async getSet(parentId: string, day: string) {
    return must(
      await this.db.from("practice_sets").select("*").eq("parent_id", parentId).eq("sent_on", day).maybeSingle(),
    ) as PracticeSet | null;
  }
  async createSet(s: Pick<PracticeSet, "parent_id" | "sent_on" | "item_ids" | "body">) {
    return must(
      await this.db.from("practice_sets").upsert(s, { onConflict: "parent_id,sent_on" }).select("*").single(),
    ) as PracticeSet;
  }
  async updateSet(id: string, patch: Partial<PracticeSet>) {
    must(await this.db.from("practice_sets").update(patch).eq("id", id));
  }
  async openSet(parentId: string, sinceIso: string) {
    return must(
      await this.db.from("practice_sets").select("*").eq("parent_id", parentId).eq("delivered", true)
        .is("answered_at", null).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(1)
        .maybeSingle(),
    ) as PracticeSet | null;
  }

  async miniTest(studentId: string, weekStart: string) {
    return must(
      await this.db.from("mini_tests").select("*").eq("student_id", studentId).eq("week_start", weekStart)
        .maybeSingle(),
    ) as MiniTest | null;
  }
  async createMiniTest(m: Pick<MiniTest, "student_id" | "parent_id" | "week_start" | "subject_key">) {
    const { data, error } = await this.db.from("mini_tests").insert(m).select("*").single();
    if (error?.code === "23505") return null; // this week's test already exists
    if (error) throw new Error(error.message);
    return data as MiniTest;
  }
  async getMiniTest(id: string) {
    return must(await this.db.from("mini_tests").select("*").eq("id", id).maybeSingle()) as MiniTest | null;
  }
  async updateMiniTest(id: string, patch: Partial<MiniTest>) {
    must(await this.db.from("mini_tests").update(patch).eq("id", id));
  }
  async classRows(c: ClassRef, subject: string, sinceIso: string) {
    const rows = must(
      await this.db.rpc("class_question_rows", {
        p_teacher: c.teacher_id,
        p_division: c.division_id ?? null,
        p_standard: c.standard ?? null,
        p_subject: subject,
        p_since: sinceIso,
        p_batch: c.batch_id ?? null,
      }),
    ) as (Omit<QRow, "points" | "max" | "awarded"> & { points: unknown; max: unknown; awarded: unknown })[];
    return rows.map((r) => ({
      ...r,
      points: Array.isArray(r.points) ? r.points.map(String) : [],
      max: Number(r.max) || 0,
      awarded: Number(r.awarded) || 0,
    }));
  }
  async classSubjects(c: ClassRef, sinceIso: string) {
    const rows = must(
      await this.db.rpc("class_subjects", {
        p_teacher: c.teacher_id,
        p_division: c.division_id ?? null,
        p_standard: c.standard ?? null,
        p_since: sinceIso,
        p_batch: c.batch_id ?? null,
      }),
    ) as { subject: string; copies: unknown }[];
    return rows.map((r) => ({ subject: r.subject, copies: Number(r.copies) || 0 }));
  }

  // ---------- shared question bank ----------
  async bankPick(key: BankKey, topic: string, level: Level, studentId: string, limit: number) {
    const rows = must(
      await this.db.rpc("bank_pick", {
        p_board: key.board,
        p_standard: key.standard,
        p_subject: key.subject_key,
        p_lang: key.lang,
        p_kind: key.kind,
        p_topic_key: topicKey(topic),
        p_level: level,
        p_student: studentId,
        p_limit: limit,
      }),
    ) as BankQuestion[];
    return rows.map(bankRow);
  }
  async bankAdd(items: Parameters<PracticeStore["bankAdd"]>[0]) {
    const out: BankQuestion[] = [];
    for (const it of items) {
      const { data, error } = await this.db.from("question_bank").insert(it).select("*").single();
      if (!error && data) {
        out.push(bankRow(data as BankQuestion));
        continue;
      }
      if (error?.code !== "23505") throw new Error(error?.message ?? "question bank insert failed");
      // Already in the bank (same shelf, same text): use that one.
      let q = this.db.from("question_bank").select("*").eq("standard", it.standard).eq("lang", it.lang)
        .eq("kind", it.kind).ilike("subject_key", it.subject_key).ilike("question", escapeLike(it.question));
      q = it.board ? q.eq("board", it.board) : q.is("board", null);
      const hit = must(await q.limit(1).maybeSingle()) as BankQuestion | null;
      if (hit) out.push(bankRow(hit));
    }
    return out;
  }
  async bankUsed(ids: string[]) {
    if (ids.length) must(await this.db.rpc("bank_used", { p_ids: ids }));
  }
  async bankAnswered(id: string, right: boolean) {
    must(await this.db.rpc("bank_answered", { p_id: id, p_right: right }));
  }
  async wrongQuestions(studentId: string, subject: string, sinceIso: string) {
    const rows = must(
      await this.db.rpc("student_wrong_questions", { p_student: studentId, p_subject: subject, p_since: sinceIso }),
    ) as (Omit<WrongQuestion, "points" | "max" | "awarded"> & { points: unknown; max: unknown; awarded: unknown })[];
    return rows.map((r) => ({
      ...r,
      points: Array.isArray(r.points) ? r.points.map(String) : [],
      max: Number(r.max) || 0,
      awarded: Number(r.awarded) || 0,
    }));
  }
  async repeatItems(studentId: string) {
    return must(
      await this.db.from("practice_items").select(ITEM_COLS).eq("student_id", studentId).eq("kind", "practice")
        .eq("status", "repeat").order("created_at", { ascending: true }).limit(50),
    ) as PracticeItem[];
  }
}

function bankRow(r: BankQuestion): BankQuestion {
  return {
    ...r,
    level: (Number(r.level) || 2) as Level,
    key_points: Array.isArray(r.key_points) ? r.key_points.map(String) : [],
    marks: r.marks == null ? null : Number(r.marks),
  };
}

function escapeLike(s: string) {
  return s.replace(/[%_\\]/g, (c) => `\\${c}`);
}
