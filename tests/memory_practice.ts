// In-memory PracticeStore for tests (same matching rules as the SQL functions).

import type { QRow } from "../supabase/functions/_shared/lessonplan.ts";
import {
  type BankKey,
  type BankQuestion,
  type ClassRef,
  type Level,
  topicKey,
  type WrongQuestion,
} from "../supabase/functions/_shared/practice.ts";
import type {
  MiniTest,
  Mistake,
  NewItem,
  NightlyTarget,
  PracticeItem,
  PracticeSet,
  PracticeState,
  PracticeStore,
  Scope,
  TaughtSource,
  UpcomingTest,
} from "../supabase/functions/_shared/practice.ts";
import type { MemoryRepo } from "./memory_repo.ts";

interface TaughtRow extends Required<Scope> {
  subject_key: string;
  topic: string;
  source: string;
  created_at: string;
}
interface TestRow extends UpcomingTest, Required<Scope> {}

let n = 0;
const nid = (p: string) => `${p}-${++n}`;

export class MemoryPractice implements PracticeStore {
  taughtRows: TaughtRow[] = [];
  tests: TestRow[] = [];
  states = new Map<string, PracticeState>();
  items = new Map<string, PracticeItem>();
  sets = new Map<string, PracticeSet>();
  minis = new Map<string, MiniTest>();
  nightlyOff = new Set<string>();
  targetRows: NightlyTarget[] = [];
  mistakeRows = new Map<string, Mistake[]>();
  plans = new Map<string, string>(); // `${parent}:${student}` -> plan code
  bank: (BankQuestion & { asked: number; answered: number; right_count: number; retired: boolean })[] = [];
  clock = () => new Date().toISOString();

  constructor(private repo: MemoryRepo) {}

  async targets() {
    return this.targetRows.filter((t) => !this.nightlyOff.has(t.parent_id));
  }
  async planOf(parentId: string, studentId: string) {
    return this.plans.get(`${parentId}:${studentId}`) ?? null;
  }
  async setNightlyOff(parentId: string, off: boolean) {
    off ? this.nightlyOff.add(parentId) : this.nightlyOff.delete(parentId);
  }

  private full(s: Scope): Required<Scope> {
    return {
      teacher_id: s.teacher_id ?? null,
      batch_id: s.batch_id ?? null,
      division_id: s.division_id ?? null,
      institution_id: s.institution_id ?? null,
      student_id: s.student_id ?? null,
      standard: s.standard ?? null,
    };
  }
  private same(a: Required<Scope>, b: Required<Scope>) {
    return a.teacher_id === b.teacher_id && a.batch_id === b.batch_id && a.division_id === b.division_id &&
      a.institution_id === b.institution_id && a.student_id === b.student_id && a.standard === b.standard;
  }
  private matches(r: Required<Scope>, studentId: string) {
    const s = this.repo.students.get(studentId);
    if (!s) return false;
    const std = s.standard !== null ? String(s.standard) : s.standard_label ?? null;
    return r.student_id === s.id ||
      (r.division_id !== null && r.division_id === s.division_id) ||
      (r.division_id === null && r.student_id === null && r.teacher_id !== null && r.teacher_id === s.teacher_id &&
        (r.batch_id === null || r.batch_id === (s.batch_id ?? null)) && (r.standard === null || r.standard === std));
  }

  async taught(studentId: string) {
    const seen = new Map<string, { subject_key: string; topic: string; added_at: string }>();
    for (const r of this.taughtRows) {
      if (!this.matches(r, studentId)) continue;
      const k = `${r.subject_key}|${r.topic.toLowerCase()}`;
      if (!seen.has(k)) seen.set(k, { subject_key: r.subject_key, topic: r.topic, added_at: r.created_at });
    }
    return [...seen.values()];
  }
  async addTaught(scope: Scope, subjectKey: string, topics: string[], source: TaughtSource) {
    const f = this.full(scope);
    for (const topic of topics) {
      if (
        this.taughtRows.some((r) =>
          this.same(r, f) && r.subject_key === subjectKey && r.topic.toLowerCase() === topic.toLowerCase()
        )
      ) continue;
      this.taughtRows.push({ ...f, subject_key: subjectKey, topic, source, created_at: this.clock() });
    }
  }
  async removeTaught(scope: Scope, subjectKey: string, topic: string) {
    const f = this.full(scope);
    this.taughtRows = this.taughtRows.filter((r) =>
      !(this.same(r, f) && r.subject_key === subjectKey && r.topic.toLowerCase() === topic.toLowerCase())
    );
  }
  async listTaught(scope: Scope) {
    const f = this.full(scope);
    return this.taughtRows.filter((r) => this.same(r, f)).map((r) => ({
      subject_key: r.subject_key,
      topic: r.topic,
      source: r.source,
      created_at: r.created_at,
    }));
  }
  async mistakes(studentId: string) {
    return this.mistakeRows.get(studentId) ?? [];
  }
  async testsFor(studentId: string, from: string, to: string) {
    return this.tests.filter((x) => x.test_on >= from && x.test_on <= to && this.matches(x, studentId))
      .sort((a, b) => a.test_on.localeCompare(b.test_on))
      .map(({ id, subject_key, test_on, chapters }) => ({ id, subject_key, test_on, chapters }));
  }
  async addTest(scope: Scope, subjectKey: string, testOn: string, chapters: string[]) {
    const row: TestRow = { ...this.full(scope), id: nid("test"), subject_key: subjectKey, test_on: testOn, chapters };
    this.tests.push(row);
    return { id: row.id, subject_key: subjectKey, test_on: testOn, chapters };
  }
  async listTests(scope: Scope, from: string) {
    const f = this.full(scope);
    return this.tests.filter((x) => x.test_on >= from && this.same(x, f));
  }
  async removeTest(_scope: Scope, id: string) {
    this.tests = this.tests.filter((x) => x.id !== id);
  }

  async getState(studentId: string) {
    return this.states.get(studentId) ?? null;
  }
  async saveState(s: PracticeState) {
    this.states.set(s.student_id, { ...s });
  }
  async dueItems(studentId: string, today: string) {
    return [...this.items.values()].filter((i) =>
      i.student_id === studentId && i.kind === "practice" && i.status === "repeat" && i.due_on !== null &&
      i.due_on <= today
    ).sort((a, b) => (a.due_on ?? "").localeCompare(b.due_on ?? ""));
  }
  async answeredSince(studentId: string, sinceIso: string) {
    return [...this.items.values()].filter((i) =>
      i.student_id === studentId && i.kind === "practice" && i.last_answered_at !== null &&
      i.last_answered_at >= sinceIso
    );
  }
  async createItems(items: NewItem[]) {
    return items.map((x) => {
      const item: PracticeItem = {
        bank_id: null,
        ...x,
        id: nid("item"),
        status: "open",
        step: 0,
        times_right: 0,
        times_wrong: 0,
        due_on: null,
        last_answered_at: null,
        last_right: null,
        created_at: this.clock(),
      };
      this.items.set(item.id, item);
      return item;
    });
  }
  async updateItem(id: string, patch: Partial<PracticeItem>) {
    Object.assign(this.items.get(id)!, patch);
  }
  async getItems(ids: string[]) {
    return ids.map((id) => this.items.get(id)).filter((x): x is PracticeItem => Boolean(x));
  }

  async getSet(parentId: string, day: string) {
    return [...this.sets.values()].find((s) => s.parent_id === parentId && s.sent_on === day) ?? null;
  }
  async createSet(s: Pick<PracticeSet, "parent_id" | "sent_on" | "item_ids" | "body">) {
    const set: PracticeSet = { ...s, id: nid("set"), delivered: false, answered_at: null, created_at: this.clock() };
    this.sets.set(set.id, set);
    return set;
  }
  async updateSet(id: string, patch: Partial<PracticeSet>) {
    Object.assign(this.sets.get(id)!, patch);
  }
  async openSet(parentId: string, sinceIso: string) {
    return [...this.sets.values()].filter((s) =>
      s.parent_id === parentId && s.delivered && !s.answered_at && s.created_at >= sinceIso
    ).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
  }

  async miniTest(studentId: string, weekStart: string) {
    return [...this.minis.values()].find((m) => m.student_id === studentId && m.week_start === weekStart) ?? null;
  }
  async createMiniTest(m: Pick<MiniTest, "student_id" | "parent_id" | "week_start" | "subject_key">) {
    if (await this.miniTest(m.student_id, m.week_start)) return null;
    const row: MiniTest = {
      ...m,
      id: nid("mini"),
      questions: [],
      scheme: null,
      status: "making",
      copy_id: null,
      created_at: this.clock(),
    };
    this.minis.set(row.id, row);
    return row;
  }
  async getMiniTest(id: string) {
    return this.minis.get(id) ?? null;
  }
  async updateMiniTest(id: string, patch: Partial<MiniTest>) {
    Object.assign(this.minis.get(id)!, patch);
  }
  private classCopies(c: ClassRef, sinceIso: string) {
    const out = [];
    for (const copy of this.repo.copies.values()) {
      if (!copy.result || copy.created_at < sinceIso || ["cancelled", "photo_rejected"].includes(copy.status)) continue;
      const paper = copy.paper_id ? this.repo.papers.get(copy.paper_id) : undefined;
      const st = copy.student_id ? this.repo.students.get(copy.student_id) : undefined;
      if (!paper || !st) continue;
      const inClass = c.division_id
        ? st.division_id === c.division_id
        : c.batch_id
        ? paper.teacher_id === c.teacher_id && st.batch_id === c.batch_id
        : paper.teacher_id === c.teacher_id && (c.standard == null || st.standard === c.standard);
      if (inClass) out.push({ copy, paper, st, subject: paper.subject_name ?? paper.subject ?? null });
    }
    return out.sort((a, b) => b.copy.created_at.localeCompare(a.copy.created_at));
  }
  async classRows(c: ClassRef, subject: string, sinceIso: string): Promise<QRow[]> {
    const rows: QRow[] = [];
    for (const { copy, paper, st } of this.classCopies(c, sinceIso).filter((x) => x.subject === subject)) {
      for (const m of copy.result!.marks) {
        const item = paper.scheme?.find((i) => i.q === m.q);
        rows.push({
          copy_id: copy.id,
          student_id: st.id,
          roll_no: st.roll_no,
          name: st.display_name ?? null,
          paper_id: paper.id,
          paper_title: paper.title ?? null,
          at: copy.created_at,
          q: m.q,
          topic: item?.topic || null,
          question: item?.question ?? null,
          points: item?.points ?? [],
          max: m.max,
          awarded: m.awarded,
          lost: m.lost || null,
        });
      }
    }
    return rows;
  }
  async classSubjects(c: ClassRef, sinceIso: string) {
    const counts = new Map<string, Set<string>>();
    for (const x of this.classCopies(c, sinceIso)) {
      if (!x.subject) continue;
      const s = counts.get(x.subject) ?? new Set<string>();
      s.add(x.copy.id);
      counts.set(x.subject, s);
    }
    return [...counts].map(([subject, ids]) => ({ subject, copies: ids.size }));
  }

  // ---------- shared question bank ----------
  async bankPick(key: BankKey, topic: string, level: Level, studentId: string, limit: number) {
    const seen = new Set<string>([
      ...[...this.items.values()].filter((i) => i.student_id === studentId && i.bank_id).map((i) => i.bank_id!),
      ...[...this.minis.values()].filter((m) => m.student_id === studentId).flatMap((m) =>
        m.questions.map((q) => q.bank_id).filter((x): x is string => Boolean(x))
      ),
    ]);
    const tk = topicKey(topic);
    return this.bank.filter((q) =>
      !q.retired && (q.board ?? "") === (key.board ?? "") && q.standard === key.standard &&
      q.subject_key.toLowerCase() === key.subject_key.toLowerCase() && q.lang === key.lang && q.kind === key.kind &&
      q.topic_key === tk && !seen.has(q.id)
    ).sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level) || a.asked - b.asked)
      .slice(0, limit).map((q) => ({ ...q }));
  }
  async bankAdd(items: Omit<BankQuestion, "id">[]) {
    return items.map((it) => {
      const hit = this.bank.find((q) =>
        (q.board ?? "") === (it.board ?? "") && q.standard === it.standard && q.lang === it.lang &&
        q.kind === it.kind && q.subject_key.toLowerCase() === it.subject_key.toLowerCase() &&
        q.question.toLowerCase() === it.question.toLowerCase()
      );
      if (hit) return { ...hit };
      const row = { ...it, id: nid("bank"), asked: 0, answered: 0, right_count: 0, retired: false };
      this.bank.push(row);
      return { ...row };
    });
  }
  async bankUsed(ids: string[]) {
    for (const q of this.bank) if (ids.includes(q.id)) q.asked++;
  }
  async bankAnswered(id: string, right: boolean) {
    const q = this.bank.find((x) => x.id === id);
    if (!q) return;
    q.answered++;
    if (right) q.right_count++;
    if (q.answered >= 20 && q.right_count / q.answered < 0.05) q.retired = true;
  }
  async wrongQuestions(studentId: string, subject: string, sinceIso: string): Promise<WrongQuestion[]> {
    const used = new Set(
      [...this.minis.values()].filter((m) => m.student_id === studentId)
        .flatMap((m) => m.questions.map((q) => q.source ?? "")),
    );
    const out: WrongQuestion[] = [];
    const copies = [...this.repo.copies.values()].filter((c) =>
      c.student_id === studentId && c.result && !c.mini_test_id && c.created_at >= sinceIso
    ).sort((a, b) => b.created_at.localeCompare(a.created_at));
    for (const c of copies) {
      const paper = c.paper_id ? this.repo.papers.get(c.paper_id) : undefined;
      if (!paper || (paper.subject_name ?? paper.subject) !== subject) continue;
      for (const m of c.result!.marks) {
        const item = paper.scheme?.find((i) => i.q === m.q);
        if (!item?.question || m.awarded >= m.max || used.has(`paper:${paper.id}:${m.q}`)) continue;
        out.push({
          paper_id: paper.id,
          q: m.q,
          topic: item.topic ?? null,
          question: item.question,
          points: item.points,
          max: m.max,
          awarded: m.awarded,
          qtype: item.type || "short",
          at: c.created_at,
        });
      }
    }
    return out;
  }
  async repeatItems(studentId: string) {
    return [...this.items.values()].filter((i) =>
      i.student_id === studentId && i.kind === "practice" && i.status === "repeat"
    ).sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
}
