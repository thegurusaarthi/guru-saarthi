// Question kinds and marking conventions, rules for checking, and parents who sign up and check tests themselves.

import { MemoryStaff } from "./memory_staff.ts";
import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import { cleanScheme, finaliseMarks, markCopy } from "../supabase/functions/_shared/marking.ts";
import {
  cleanItem,
  cleanRules,
  cleanTeacherScheme,
  DEFAULT_RULES,
  rulesText,
  schemeTotal,
} from "../supabase/functions/_shared/questions.ts";
import { approveLink } from "../supabase/functions/_shared/parent_api.ts";
import { AuthError } from "../supabase/functions/_shared/user_auth.ts";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import type { SchemeItem } from "../supabase/functions/_shared/types.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";
import { MemoryParents } from "./memory_parents.ts";
import { type ClassParents, phoneLabel } from "../supabase/functions/_shared/class_parents.ts";

const NOW = new Date("2026-12-17T10:00:00Z");
const assertRejects = (fn: () => Promise<unknown>, cls?: unknown) => rejects(fn, cls as never) as Promise<void>;

Deno.test("question kinds: each kind gets its usual marking, teachers' edits are checked", () => {
  const items = cleanScheme([
    { q: "1(A)(i)", max: 1, type: "mcq", points: ["(b)"] },
    { q: "1(B)", max: 4, type: "match the columns", points: [], items: 4 } as unknown as SchemeItem,
    { q: "2", max: 2, type: "short", points: ["a (1)", "b (1)"], exact: true },
    { q: "3", max: 3, type: "numerical", points: ["formula (1)", "substitution (1)", "answer with unit (1)"] },
    { q: "4", max: 5, type: "letter", points: [] } as unknown as SchemeItem,
    { q: "5", max: 0, type: "short", points: [] },
  ]);
  assertEquals(items.map((i) => [i.type, i.mark_by]), [
    ["mcq", "final"],
    ["match", "each"],
    ["short", "exact"],
    ["numerical", "steps"],
    ["essay", "judgement"],
  ]);
  assertEquals([items[1].items, items[1].per_item], [4, 1]);
  assert(items[2].exact === true && items[0].exact === false);

  // A teacher changes the convention of an MCQ and adds a choice group.
  const edited = cleanTeacherScheme([
    { q: "Q1", max: 1, type: "mcq", mark_by: "final", answer: "(c) 7.5 cm", question: "Pick one" },
    { q: "Q2a", max: 3, type: "numerical", mark_by: "steps", group: "Q2", attempt: 2 },
    { q: "Q2b", max: 3, type: "numerical", mark_by: "steps", group: "Q2", attempt: 2 },
    { q: "Q2c", max: 3, type: "numerical", mark_by: "steps", group: "Q2", attempt: 2 },
  ]);
  assertEquals(edited[0].answer, "(c) 7.5 cm");
  assertEquals(schemeTotal(edited), 7); // 1 + best two of three 3-mark questions
  assert(throws(() => cleanTeacherScheme([{ q: "1", max: 1 }, { q: "Q1", max: 2 }]))); // same label twice
  assert(throws(() => cleanTeacherScheme([{ q: "1", max: 0 }])));
  assertEquals(cleanItem({ q: "x", max: 2, type: "fill_blank", mark_by: "each" }).mark_by, "points"); // no parts
});

function throws(fn: () => unknown) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

Deno.test("rules for checking: defaults, choices, custom rules, and how marks are rounded and counted", () => {
  assert(DEFAULT_RULES.on.includes("method_marks") && !DEFAULT_RULES.on.includes("round_total"));
  const r = cleanRules({
    on: ["units", "mcq_letter_or_text", "mcq_letter_and_text", "nonsense"],
    custom: [" Underline the answer "],
  });
  assertEquals(r.on, ["units", "mcq_letter_and_text"]); // the stricter MCQ rule wins; unknown ids dropped
  assert(rulesText(r).includes("Underline the answer"));

  const scheme = cleanScheme([
    { q: "1", max: 2, type: "short", points: ["a"] },
    { q: "2a", max: 3, type: "numerical", points: ["x"], group: "Q2", attempt: 1 } as SchemeItem,
    { q: "2b", max: 3, type: "numerical", points: ["x"], group: "Q2", attempt: 1 } as SchemeItem,
  ]);
  const raw = {
    marks: [
      { q: "1", awarded: 1.5, confidence: 0.9, lost: "", good: "" },
      { q: "2a", awarded: 1, confidence: 0.9, lost: "", good: "" },
      { q: "2b", awarded: 2.5, confidence: 0.9, lost: "", good: "" },
    ],
    handwriting_score: 3,
    weakest_topic: "x",
    practice_questions: [],
  };
  const ctx = (rules?: ReturnType<typeof cleanRules>) => ({
    board: null,
    standard: 8,
    subject: "maths" as const,
    scheme,
    readings: [{ q: "1", text: "..", illegible: false }, { q: "2a", text: "..", illegible: false }, {
      q: "2b",
      text: "..",
      illegible: false,
    }],
    agreement: [],
    memory: [],
    teacherRules: [],
    checkRules: rules ?? null,
  });
  const best = finaliseMarks(raw as never, ctx());
  assertEquals([best.total, best.max_total], [4, 5]); // 1.5 + best of 1 and 2.5
  assertEquals(best.marks.find((m) => m.q === "2a")!.counted, false);
  const first = finaliseMarks(
    raw as never,
    ctx(cleanRules({ on: DEFAULT_RULES.on.filter((x) => x !== "choice_best") })),
  );
  assertEquals(first.total, 2.5); // first answered: 2a
  const whole = finaliseMarks(
    raw as never,
    ctx(cleanRules({ on: DEFAULT_RULES.on.filter((x) => x !== "half_marks").concat("round_total") })),
  );
  assertEquals(whole.total, 5); // 2 + 3 (2.5 rounds to 3 with whole marks)
});

Deno.test("marking: the examiner is told each question's convention and the teacher's rules", async () => {
  let prompt = "";
  const ai: AIProvider = {
    json<T>(req: AIRequest) {
      prompt = req.prompt;
      return Promise.resolve({ marks: [{ q: "1", awarded: 1, confidence: 0.9, lost: "", good: "" }] } as T);
    },
  } as AIProvider;
  await markCopy(ai, {
    board: "STATE",
    standard: 8,
    subject: "science",
    scheme: cleanScheme([{ q: "1", max: 1, type: "mcq", points: ["(b)"], answer: "(b)" } as SchemeItem]),
    readings: [{ q: "1", text: "(b)", illegible: false }],
    agreement: [],
    memory: [],
    teacherRules: [],
    checkRules: cleanRules({ on: ["mcq_unclear"], custom: ["Write the answer in ink"] }),
  });
  assert(prompt.includes("final: Only the chosen option or the final answer decides the marks"));
  assert(prompt.includes("MCQ: if more than one option is chosen"));
  assert(prompt.includes("Write the answer in ink"));
  assert(!prompt.includes("A missing or wrong unit")); // a rule that is off is not sent
});

function setup() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const scans = new MemoryScans(repo, () => NOW);
  const trials = new MemTrials(repo, scans, () => NOW);
  const users = new MemoryUsers(repo, () => NOW);
  const parents = new MemoryParents(repo, () => NOW);
  const practice = new MemoryPractice(repo);
  const d = (ip = "1.1.1.1"): AccountDeps => ({
    repo,
    accounts,
    scans,
    trials,
    users,
    parents,
    practice,
    staff: new MemoryStaff(repo),
    ip,
    now: NOW,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
  });
  return { repo, accounts, parents, users, d };
}

const PARENT = {
  name: "Meera Joshi",
  phone: "9820044444",
  email: "meera@example.com",
  password: "mango season",
  agree: true,
  child: {
    child_name: "Riya",
    standard: 8,
    board: "STATE",
    school_name: "Vidya Mandir",
    school_area: "Chembur",
    tuition_name: "Patil Classes",
    tuition_teacher: "Sunita Patil",
    tuition_area: "Chembur",
    tuition_phone: "98200 11111",
  },
};

Deno.test("parents sign up with their child's school and classes, and check tests within their plan", async () => {
  const { repo, accounts, parents, d } = setup();
  await assertRejects(() => accountAction("signup_parent", { ...PARENT, agree: false }, d()), AuthError);
  await assertRejects(
    () => accountAction("signup_parent", { ...PARENT, child: { ...PARENT.child, school_name: "" } }, d()),
    AuthError,
  );
  const s = await accountAction("signup_parent", PARENT, d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, d());
  const me = await call("me") as { roles: string[] };
  assertEquals(me.roles, ["parent"]);
  const contact = [...repo.contacts.values()][0];
  assertEquals(contact.wa_id, "web:919820044444");

  let home = await call("p_home") as {
    locked: boolean;
    own_children: {
      id: string;
      display_name: string;
      details: { school_name: string; tuition_phone: string };
      uploads_allowed: number;
    }[];
  };
  assertEquals(home.locked, true);
  const kid = home.own_children[0];
  assertEquals([kid.display_name, kid.details.school_name, kid.details.tuition_phone], [
    "Riya",
    "Vidya Mandir",
    "919820011111",
  ]);
  assertEquals(kid.uploads_allowed, 0);

  // No plan: no uploads; asking for a plan is recorded for us.
  await assertRejects(
    () => call("p_upload_new", { student_id: kid.id, subject: "maths", question_pages: 1, copy_pages: 2 }),
    AuthError,
  );
  await assertRejects(() => call("p_plan_request", { student_id: kid.id, plan: "d_all" }), AuthError); // degree plan
  await call("p_plan_request", { student_id: kid.id, plan: "s_four" });
  assertEquals(parents.planRequests.length, 1);

  // Basic: 4 tests a month.
  const parentId = [...repo.parents.values()][0].id;
  parents.plans.set(`${parentId}:${kid.id}`, "s_four");
  home = await call("p_home") as typeof home;
  assertEquals(home.own_children[0].uploads_allowed, 4);
  const up = await call("p_upload_new", {
    student_id: kid.id,
    subject: "maths",
    question_pages: 2,
    key_pages: 1,
    copy_pages: 3,
  }) as { copy_id: string; question_urls: string[]; key_urls: string[]; copy_urls: string[] };
  assertEquals([up.question_urls.length, up.key_urls.length, up.copy_urls.length], [2, 1, 3]);
  await call("p_upload_ready", { copy_id: up.copy_id });
  const copy = (await repo.getCopy(up.copy_id))!;
  assertEquals([copy.status, copy.source, copy.priority], ["queued", "parent", "instant"]);
  assertEquals(repo.jobs.slice(-2).map((j) => j.kind), ["draft_scheme", "mark_copy"]);
  assertEquals(await accounts.countQuotaCopies(`parent:${parentId}:${kid.id}`, "2026-12-01"), 1);

  // The fourth test is the last one this month.
  for (let i = 0; i < 3; i++) {
    const u = await call("p_upload_new", {
      student_id: kid.id,
      subject: "science",
      question_pages: 1,
      copy_pages: 1,
    }) as {
      copy_id: string;
    };
    await call("p_upload_ready", { copy_id: u.copy_id });
  }
  const used = await call("p_upload_new", { student_id: kid.id, subject: "maths", question_pages: 1, copy_pages: 1 })
    .catch((e) => e as AuthError);
  assertEquals((used as AuthError).extra?.code, "tests_used");

  // The ₹49 add-on: asked for on the website, given by us; 20 more tests this month.
  await call("p_addon_request", { student_id: kid.id });
  await assertRejects(() => call("p_addon_request", { student_id: kid.id }), AuthError); // already asked
  assertEquals(parents.planRequests.at(-1)!.plan, "tests25");
  home = await call("p_home") as typeof home;
  assertEquals((home.own_children[0] as unknown as { addon_requested: boolean }).addon_requested, true);
  const link = repo.links.find((l) => l.student_id === kid.id)! as { tests_addon_until?: string };
  link.tests_addon_until = new Date(NOW.getTime() + 30 * 864e5).toISOString();
  home = await call("p_home") as typeof home;
  assertEquals(home.own_children[0].uploads_allowed, 24);
  await call("p_upload_new", { student_id: kid.id, subject: "maths", question_pages: 1, copy_pages: 1 });

  // Complete gives 10 (and the add-on 20 more).
  parents.plans.set(`${parentId}:${kid.id}`, "s_all");
  home = await call("p_home") as typeof home;
  assertEquals(home.own_children[0].uploads_allowed, 30);
  delete link.tests_addon_until;
  home = await call("p_home") as typeof home;
  assertEquals(home.own_children[0].uploads_allowed, 10);

  // Their marks, question by question.
  await repo.updateCopy(up.copy_id, {
    status: "done",
    total: 3,
    max_total: 5,
    result: {
      marks: [
        { q: "1", awarded: 1, max: 1, confidence: 1, lost: "", good: "ok", needs_teacher: false },
        { q: "2", awarded: 2, max: 4, confidence: 0.9, lost: "units", good: "", needs_teacher: false },
      ],
      total: 3,
      max_total: 5,
      needs_teacher: false,
      handwriting_score: 4,
      weakest_topic: "Ratio",
      practice_questions: ["q1"],
    },
  });
  const detail = await call("p_copy", { copy_id: up.copy_id }) as {
    marks: { q: string; lost: string }[];
    weakest_topic: string;
  };
  assertEquals(detail.marks.map((m) => m.q), ["1", "2"]);
  assertEquals(detail.weakest_topic, "Ratio");

  // Another parent can't open it.
  const other = await accountAction(
    "signup_parent",
    { ...PARENT, phone: "9820055556", email: "o@example.com" },
    d("2.2.2.2"),
  ) as { token: string };
  await assertRejects(() => accountAction("p_copy", { s: other.token, copy_id: up.copy_id }, d()), AuthError);
  await assertRejects(
    () =>
      accountAction("p_upload_new", {
        s: other.token,
        student_id: kid.id,
        subject: "maths",
        question_pages: 1,
        copy_pages: 1,
      }, d()),
    AuthError,
  );

  // A second child.
  await call("p_child_add", { child_name: "Om", course: "FY BCom", school_name: "R.A. Podar College", agree: true });
  home = await call("p_home") as typeof home;
  assertEquals(home.own_children.map((c) => c.display_name), ["Riya", "Om"]);
});

Deno.test("a parent's own child is linked to a class only after approval; the plan covers it, no commission", async () => {
  const { repo, accounts, parents, d } = setup();
  const s = await accountAction("signup_parent", PARENT, d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, d());
  const kid = ((await call("p_home")) as { own_children: { id: string }[] }).own_children[0];
  const tc = await repo.getOrCreateContact("919820011111", "Sunita");
  const teacher = await repo.createTeacher(tc.id, { display_name: "Patil Classes" });
  parents.classes.set("abcd1234", { kind: "teacher", id: teacher.id, label: "Patil Classes" });

  await assertRejects(() => call("p_link_request", { student_id: kid.id, code: "zzzz9999", roll: "12" }), AuthError);
  const r = await call("p_link_request", { student_id: kid.id, code: "JOIN abcd1234", roll: "12" }) as {
    label: string;
  };
  assertEquals(r.label, "Patil Classes");
  await assertRejects(() => call("p_link_request", { student_id: kid.id, code: "abcd1234", roll: "12" }), AuthError);
  // Nothing is linked yet.
  const parentId = [...repo.parents.values()][0].id;
  assertEquals((await repo.getParentLinks(parentId)).length, 1);

  // Approved by an admin: the class's roll 12 is linked to the parent, covered by the plan on the own record.
  parents.plans.set(`${parentId}:${kid.id}`, "s_all");
  const req = parents.requests[0];
  const out = await approveLink(req, { display_name: "Riya", board: "STATE", standard: 8, standard_label: null }, {
    repo,
    accounts,
    now: NOW,
  }, async (p, st, by) => void parents.coveredBy.set(`${p}:${st}`, by));
  const classRecord = (await repo.getStudentById(out.student_id))!;
  assertEquals([classRecord.teacher_id, classRecord.roll_no], [teacher.id, "12"]);
  const links = await repo.getParentLinks(parentId);
  assertEquals(links.length, 2);
  assertEquals(links.find((l) => l.student.id === out.student_id)!.child_ref, kid.id);
  assertEquals(await parents.planOf(parentId, out.student_id), "s_all"); // the existing plan covers the class record
});

Deno.test("teachers edit what was read, choose rules for checking, and mark copies again", async () => {
  const { repo, d } = setup();
  const s = await accountAction("signup", {
    name: "Sunita",
    class_name: "Patil Classes",
    phone: "9820011111",
    email: "s@example.com",
    password: "chalk and board",
    standards: [8],
    agree: true,
  }, d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, d());
  const kinds = await call("question_kinds") as { types: { key: string }[]; mark_by: { key: string }[] };
  assert(kinds.types.some((t) => t.key === "match") && kinds.mark_by.length === 6);

  const p = await call("paper_new", { question_pages: 1, subject: "science" }) as { paper_id: string };
  await repo.updatePaper(p.paper_id, { scheme: cleanScheme([{ q: "1", max: 2, type: "short", points: ["a"] }]) });
  await assertRejects(() => call("scheme_edit", { paper_id: p.paper_id, items: [] }), AuthError);
  const saved = await call("scheme_edit", {
    paper_id: p.paper_id,
    items: [
      { q: "1(i)", max: 1, type: "mcq", mark_by: "final", answer: "(b)", question: "Which gas…" },
      { q: "1(ii)", max: 4, type: "match", mark_by: "each", items: 4, per_item: 1 },
      { q: "2", max: 3, type: "reasons", mark_by: "points", points: "cause (1)\neffect (1)\nexample (1)" },
    ],
  }) as { total: number; marked: number };
  assertEquals([saved.total, saved.marked], [8, 0]);
  const info = await call("info") as {
    papers: { scheme: { q: string; mark_by: string; points: string[] }[]; scheme_approved: boolean }[];
  };
  assertEquals(info.papers[0].scheme.map((x) => x.mark_by), ["final", "each", "points"]);
  assertEquals(info.papers[0].scheme[2].points.length, 3);
  assert(info.papers[0].scheme_approved);

  // The teacher's own rules, then a different set for this paper.
  await call("rules_save", { rules: { on: ["units", "half_marks"], custom: ["Underline final answers"] } });
  let r = await call("rules", { paper_id: p.paper_id }) as {
    teacher: { on: string[]; custom: string[] };
    paper: unknown;
  };
  assertEquals(r.teacher.on, ["units", "half_marks"]);
  assertEquals(r.paper, null);
  await call("rules_save", { paper_id: p.paper_id, rules: { on: ["half_marks"], custom: [] } });
  r = await call("rules", { paper_id: p.paper_id }) as typeof r;
  assertEquals((r.paper as { on: string[] }).on, ["half_marks"]);
  await call("rules_save", { paper_id: p.paper_id, use_mine: true, rules: {} });
  r = await call("rules", { paper_id: p.paper_id }) as typeof r;
  assertEquals(r.paper, null);

  // Marked copies are marked again from their readings.
  const st = await repo.upsertStudent([...repo.teachers.values()][0].id, "1", null, {});
  const c = await repo.createCopy({ uploaded_by: "x", source: "teacher", paper_id: p.paper_id, student_id: st.id });
  await repo.updateCopy(c.id, {
    status: "done",
    total: 1,
    max_total: 8,
    result: { marks: [], total: 1, max_total: 8 } as never,
  });
  const again = await call("remark", { paper_id: p.paper_id }) as { queued: number };
  assertEquals(again.queued, 1);
  assertEquals(repo.jobs.at(-1)?.kind, "remark_copy");
});

Deno.test("teachers see which students' parents joined, how, and their numbers; only for their own roll list", async () => {
  const { repo, d } = setup();
  const signUp = async (phone: string, email: string) =>
    await accountAction("signup", {
      name: "Sunita",
      class_name: "Patil Classes",
      phone,
      email,
      password: "chalk and board",
      standards: [8],
      agree: true,
    }, d()) as { token: string };
  const s = await signUp("9820011111", "s@example.com");
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, d());
  await call("students_save", { text: "1 Aarav\n2 Riya\n3 Sana" });
  const roll = (await call("info") as { students: { id: string; roll: string }[] }).students;
  // Roll 1: a parent through the class's link (on WhatsApp) and one on the website; roll 2: an approved request.
  const join = async (wa: string, name: string, studentId: string, via: "link" | "request") => {
    const c = await repo.getOrCreateContact(wa, name);
    const p = await repo.getOrCreateParent(c.id);
    await repo.linkParentStudent(p.id, studentId, { subjects: [], joined_via: via });
  };
  await join("919811122233", "Meena Jadhav", roll[0].id, "link");
  await join("web:919811144455", "Rahul Jadhav", roll[0].id, "link");
  await join("919811166677", "Asha Shah", roll[1].id, "request");
  const r = await call("parents") as ClassParents;
  assertEquals(r.summary, { students: 3, with_parent: 2, parents: 3, via_link: 2, via_request: 1 });
  assertEquals(r.students.map((x) => [x.roll, x.parents.map((p) => `${p.name} ${p.phone} ${p.via}`)]), [
    ["1", ["Meena Jadhav +91 98111 22233 link", "Rahul Jadhav +91 98111 44455 link"]],
    ["2", ["Asha Shah +91 98111 66677 request"]],
    ["3", []],
  ]);
  // Another teacher sees only their own (empty) roll list; a non-Principal can't open a school's list.
  const other = await signUp("9820022222", "o@example.com");
  const theirs = await accountAction("parents", { s: other.token }, d()) as ClassParents;
  assertEquals(theirs.summary.parents, 0);
  await assertRejects(() => call("i_parents", { division_id: "x" }), AuthError);
  assertEquals(phoneLabel("web:919819248090"), "+91 98192 48090");
});
