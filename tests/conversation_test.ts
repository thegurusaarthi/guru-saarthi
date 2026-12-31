import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import { handleMessage, isGreeting, parentJoinLink } from "../supabase/functions/_shared/conversation.ts";
import type { InMsg, OutMsg } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";
import { MemoryScans } from "./memory_scan.ts";

const BUSINESS = "15556532287";

function setup() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const media = new MemoryMedia();
  let n = 0;
  const send = async (from: string, m: Partial<InMsg>): Promise<OutMsg[]> =>
    await handleMessage({ from, id: `m${++n}`, type: "text", ...m } as InMsg, {
      repo,
      media,
      accounts,
      businessNumber: BUSINESS,
      now: () => new Date("2026-12-07T10:00:00Z"),
    });
  return { repo, accounts, media, send };
}

function bodyOf(out: OutMsg[]): string {
  return out.map((o) => o.body).join("\n");
}

async function signUpTeacher(env: ReturnType<typeof setup>, wa = "919800000001") {
  await env.send(wa, { text: "Hi" });
  await env.send(wa, { type: "interactive", replyId: "ui_lang:mr" });
  await env.send(wa, { type: "interactive", replyId: "role:teacher" });
  await env.send(wa, { text: "Sunita Patil" });
  await env.send(wa, { text: "Andheri" });
  await env.send(wa, { text: "1,2" });
  await env.send(wa, { text: "9-10" });
  return await env.send(wa, { text: "5,6" });
}

Deno.test("teacher signs up in Marathi and gets a parent link", async () => {
  const env = setup();
  const out = await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  assertEquals(teacher.boards, ["STATE", "CBSE"]);
  assertEquals(teacher.standards, [9, 10]);
  assertEquals(teacher.subjects, ["science", "maths"]);
  assert(bodyOf(out).includes(parentJoinLink(BUSINESS, teacher.consent_link_code)));
  assert(bodyOf(out).includes("सर्व तयार")); // Marathi
});

Deno.test("teacher uploads a paper, a key and a two-page copy, then marking is queued", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  await env.send(wa, { type: "image", mediaId: "q1", text: "paper" });
  await env.send(wa, { type: "image", mediaId: "q2" });
  await env.send(wa, { type: "image", mediaId: "k1", text: "key" });
  await env.send(wa, { text: "done" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "draft_scheme");
  const paper = [...env.repo.papers.values()][0];
  assertEquals(paper.question_image_paths.length, 2);
  assertEquals(paper.key_image_paths.length, 1);

  await env.send(wa, { type: "image", mediaId: "a1", text: "12" });
  await env.send(wa, { type: "image", mediaId: "a2" });
  await env.send(wa, { text: "done" });
  const copy = [...env.repo.copies.values()][0];
  assertEquals(copy.page_paths.length, 2);
  assertEquals(copy.status, "queued");
  assertEquals(env.repo.jobs.at(-1), { kind: "mark_copy", payload: { copy_id: copy.id } });
});

Deno.test("copy without a roll number caption is refused politely", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  await env.send(wa, { type: "image", mediaId: "q1", text: "paper" });
  await env.send(wa, { text: "done" });
  const out = await env.send(wa, { type: "image", mediaId: "a1" });
  assert(bodyOf(out).includes("रोल नंबर"));
});

Deno.test("teacher fix updates marks and stores a correction", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  await env.send(wa, { type: "image", mediaId: "q1", text: "paper" });
  await env.send(wa, { text: "done" });
  const paper = [...env.repo.papers.values()][0];
  await env.repo.updatePaper(paper.id, {
    subject: "science",
    scheme: [{ q: "3", max: 2, type: "numerical", question: "Find speed", points: [] }],
  });
  await env.send(wa, { type: "image", mediaId: "a1", text: "12" });
  await env.send(wa, { text: "done" });
  const copy = [...env.repo.copies.values()][0];
  await env.repo.updateCopy(copy.id, {
    status: "done", // already reported to the family
    reading_a: [{ q: "3", text: "v = 20", illegible: false }],
    result: {
      marks: [{ q: "3", awarded: 2, max: 2, confidence: 0.9, lost: "", good: "", needs_teacher: false }],
      total: 2,
      max_total: 2,
      needs_teacher: false,
      handwriting_score: 4,
      weakest_topic: "",
      practice_questions: [],
    },
  });
  const out = await env.send(wa, { text: "fix 12 q3 1 unit missing" });
  assert(bodyOf(out).includes("1"));
  const updated = env.repo.copies.get(copy.id)!;
  assertEquals(updated.result?.total, 1);
  assertEquals(env.repo.corrections.length, 1);
  assertEquals(env.repo.corrections[0].reason, "unit missing");
  assertEquals(env.repo.corrections[0].student_answer_text, "v = 20");
  // One corrected report, a little later; a second fix soon after doesn't add another.
  const reports = () => env.repo.jobs.filter((j) => j.kind === "send_report" && j.payload.copy_id === copy.id);
  assertEquals(reports().length, 1);
  await env.send(wa, { text: "fix 12 q3 1.5 unit missing" });
  assertEquals(env.repo.copies.get(copy.id)!.result?.total, 1.5);
  assertEquals(reports().length, 1);
});

Deno.test("parent joins through the link, consents and picks languages", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";

  let out = await env.send(p, { text: `JOIN ${teacher.consent_link_code}` });
  assertEquals(out[0].kind, "list"); // language first
  out = await env.send(p, { type: "interactive", replyId: "ui_lang:hi" });
  assert(bodyOf(out).includes("सहमति")); // Hindi privacy notice
  await env.send(p, { type: "interactive", replyId: "consent:yes" });
  await env.send(p, { text: "12" });
  await env.send(p, { text: "Aarav" });
  await env.send(p, { type: "interactive", replyId: "board:CBSE" });
  await env.send(p, { text: "9" });
  out = await env.send(p, { text: "1,5,6" });
  assert(bodyOf(out).includes("4")); // exactly 4 subjects, or all
  await env.send(p, { text: "1,5,6,7" });
  // One question for reports and voice notes; joining ends with the menu (plans first for a new parent).
  out = await env.send(p, { type: "interactive", replyId: "report_lang:en" });
  assertEquals(out[0].kind, "list");
  assert(out[0].kind === "list" && out[0].rows[0].id === "cmd:plans");

  const parent = [...env.repo.parents.values()][0];
  assertEquals(parent.report_lang, "en");
  assertEquals(parent.voice_lang, "en");
  const link = env.repo.links[0];
  assertEquals(link.subjects, ["english", "science", "maths", "history"]);
  assertEquals(link.consent_at, "2026-12-07T10:00:00.000Z");
  const student = env.repo.students.get(link.student_id)!;
  assertEquals(student.roll_no, "12");
  assertEquals(student.board, "CBSE");
  assertEquals(student.standard, 9);
});

Deno.test("parent who declines consent leaves nothing behind", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";
  await env.send(p, { text: `JOIN ${teacher.consent_link_code}` });
  await env.send(p, { type: "interactive", replyId: "ui_lang:en" });
  await env.send(p, { type: "interactive", replyId: "consent:no" });
  assertEquals(env.repo.parents.size, 0);
  assertEquals(env.repo.links.length, 0);
});

Deno.test("parent opt-out and delete are recorded", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";
  for (
    const m of [
      { text: `JOIN ${teacher.consent_link_code}` },
      { type: "interactive", replyId: "ui_lang:en" },
      { type: "interactive", replyId: "consent:yes" },
      { text: "7" },
      { text: "skip" },
      { type: "interactive", replyId: "board:STATE" },
      { text: "6" },
      { text: "all" },
      { type: "interactive", replyId: "report_lang:mr" },
      { type: "interactive", replyId: "voice_lang:mr" },
    ] as Partial<InMsg>[]
  ) await env.send(p, m);
  assertEquals(env.repo.links[0].subjects.length, 8);
  await env.send(p, { text: "optout" });
  assertEquals(env.repo.links[0].learning_opt_out, true);
  // "delete" asks first (it can't be undone); "No" keeps everything, "Yes" queues the deletion.
  const jobs = env.repo.jobs.length;
  let out = await env.send(p, { text: "delete" });
  assert(out[0].kind === "buttons" && out[0].buttons.map((x) => x.id).join() === "cmd:delete yes,cmd:delete no");
  assertEquals(env.repo.jobs.length, jobs);
  out = await env.send(p, { type: "interactive", replyId: "cmd:delete no" });
  assertEquals(env.repo.jobs.length, jobs);
  await env.send(p, { type: "interactive", replyId: "cmd:delete yes" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "delete_request");
});

Deno.test("unsubscribed parent cannot upload copies", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";
  for (
    const m of [
      { text: `JOIN ${teacher.consent_link_code}` },
      { type: "interactive", replyId: "ui_lang:en" },
      { type: "interactive", replyId: "consent:yes" },
      { text: "7" },
      { text: "skip" },
      { type: "interactive", replyId: "board:STATE" },
      { text: "6" },
      { text: "all" },
      { type: "interactive", replyId: "report_lang:en" },
      { type: "interactive", replyId: "voice_lang:en" },
    ] as Partial<InMsg>[]
  ) await env.send(p, m);
  const before = env.repo.copies.size;
  await env.send(p, { type: "image", mediaId: "x", text: "maths" });
  assertEquals(env.repo.copies.size, before);

  const parent = [...env.repo.parents.values()][0];
  env.repo.activeSubs.add(`${parent.id}:${env.repo.links[0].student_id}`);
  await env.send(p, { type: "image", mediaId: "x", text: "maths" });
  await env.send(p, { text: "done" });
  assertEquals(env.repo.copies.size, before + 1);
  assertEquals(env.repo.jobs.at(-1)?.kind, "mark_copy");
});

async function joinParent(
  env: ReturnType<typeof setup>,
  p: string,
  code: string,
  roll: string,
  extra: Partial<InMsg>[] = [],
) {
  const steps: Partial<InMsg>[] = [
    { text: `JOIN ${code}` },
    { type: "interactive", replyId: "ui_lang:en" },
    { type: "interactive", replyId: "consent:yes" },
    { text: roll },
    ...extra,
  ];
  let out: OutMsg[] = [];
  for (const m of steps) out = await env.send(p, m);
  return out;
}

async function finishSchoolParent(env: ReturnType<typeof setup>, p: string) {
  for (
    const m of [
      { text: "Riya" },
      { type: "interactive", replyId: "board:STATE" },
      { text: "8" }, // standard (tuition classes ask for it)
      { text: "all" },
      { type: "interactive", replyId: "report_lang:en" },
      { type: "interactive", replyId: "voice_lang:mr" },
    ] as Partial<InMsg>[]
  ) await env.send(p, m);
}

Deno.test("school staff join with the staff code, pick a class, and parents join that division", async () => {
  const env = setup();
  const inst = env.accounts.addInstitution("school", "Sunrise School");
  const div = env.accounts.addDivision(inst.id, "8", "A");
  env.accounts.addDivision(inst.id, "8", "B");
  const t = "919811111111";
  await env.send(t, { text: "Hi" });
  await env.send(t, { type: "interactive", replyId: "ui_lang:en" });
  let out = await env.send(t, { text: `STAFF ${inst.staff_code}` });
  assert(bodyOf(out).includes("Sunrise School") && bodyOf(out).includes("8A, 8B"));
  out = await env.send(t, { type: "image", mediaId: "p1", text: "paper" });
  assert(bodyOf(out).includes("class 8A")); // must pick a class first
  out = await env.send(t, { text: "class 8 a" });
  assert(bodyOf(out).includes(div.join_code));

  // Parent joins with the division code; standard comes from the division (no standard question).
  const p = "919822222222";
  await joinParent(env, p, div.join_code, "12");
  await env.send(p, { text: "Riya" });
  out = await env.send(p, { type: "interactive", replyId: "board:STATE" });
  assert(bodyOf(out).includes("all")); // straight to subjects
  const student = [...env.repo.students.values()].find((s) => s.division_id === div.id)!;
  assertEquals([student.roll_no, student.standard, student.teacher_id], ["12", 8, null]);

  // Teacher's copy for roll 12 lands on the same division student.
  await env.send(t, { type: "image", mediaId: "p2", text: "paper" });
  await env.send(t, { text: "done" });
  await env.send(t, { type: "image", mediaId: "c1", text: "12" });
  await env.send(t, { text: "done" });
  const copy = [...env.repo.copies.values()].at(-1)!;
  assertEquals(copy.student_id, student.id);
  assertEquals(copy.quota_scope, `division:${div.id}`);
  assertEquals(env.repo.jobs.at(-1)?.kind, "mark_copy");
});

Deno.test("free tuition teacher: 150 copies a month for students without a plan, then a clear message", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const wa = "919800000001";
  await env.send(wa, { type: "image", mediaId: "q", text: "paper" });
  await env.send(wa, { text: "done" });
  for (let i = 0; i < 150; i++) {
    await env.repo.createCopy({ uploaded_by: "x", student_id: null, created_at: "2026-12-05T00:00:00Z" });
    [...env.repo.copies.values()].at(-1)!.quota_scope = `teacher:${teacher.id}`;
  }
  await env.send(wa, { type: "image", mediaId: "c", text: "21" });
  const out = await env.send(wa, { text: "done" });
  assert(bodyOf(out).includes("150") && bodyOf(out).includes("pro"));
  assertEquals([...env.repo.copies.values()].at(-1)!.status, "over_limit");
  assert(!env.repo.jobs.some((j) => j.kind === "mark_copy"));

  // A student whose parent has a plan is still checked.
  const st = await env.repo.getStudent(teacher.id, "21", env.repo.teachers.get(teacher.id)!.current_batch_id ?? null);
  const pc = await env.repo.getOrCreateContact("9190");
  const parent = await env.repo.getOrCreateParent(pc.id);
  await env.repo.linkParentStudent(parent.id, st!.id, {});
  env.repo.activeSubs.add(`${parent.id}:${st!.id}`);
  await env.send(wa, { type: "image", mediaId: "c2", text: "21" });
  await env.send(wa, { text: "done" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "mark_copy");
});

Deno.test("division limit grows with paying parents", async () => {
  const { divisionAllowance } = await import("../supabase/functions/_shared/billing.ts");
  assertEquals(divisionAllowance("school", 0), 800);
  assertEquals(divisionAllowance("school", 12), 2000);
  assertEquals(divisionAllowance("school", 40), 3500);
  assertEquals(divisionAllowance("degree", 40), 4000);
});

Deno.test("same child in tuition and school: second class is offered as a half-price add-on", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const inst = env.accounts.addInstitution("school", "Sunrise School");
  const div = env.accounts.addDivision(inst.id, "9", "C");
  const p = "919833333333";
  await joinParent(env, p, teacher.consent_link_code, "7");
  await env.send(p, { text: "Riya" });
  await env.send(p, { type: "interactive", replyId: "board:STATE" });
  await env.send(p, { text: "9" });
  for (
    const m of [{ text: "all" }, { type: "interactive", replyId: "report_lang:en" }, {
      type: "interactive",
      replyId: "voice_lang:mr",
    }] as Partial<InMsg>[]
  ) await env.send(p, m);
  const first = env.repo.links[0].student_id;
  // Joins the school division too, and says it is the same child.
  await env.send(p, { text: `JOIN ${div.join_code}` });
  await env.send(p, { type: "interactive", replyId: "consent:yes" });
  const out = await env.send(p, { text: "33" });
  assert(bodyOf(out).includes("Riya"));
  await env.send(p, { type: "interactive", replyId: `same:${first}` });
  const second = env.repo.links[1];
  assertEquals(second.child_ref, first);
  const parent = [...env.repo.parents.values()][0];
  env.repo.activeSubs.add(`${parent.id}:${first}`);
  // Finishing the school join while the tuition plan runs queues the add-on offer.
  for (
    const m of [{ text: "all" }, { type: "interactive", replyId: "report_lang:en" }, {
      type: "interactive",
      replyId: "voice_lang:mr",
    }] as Partial<InMsg>[]
  ) await env.send(p, m);
  const offer = env.repo.jobs.at(-1)!;
  assertEquals([offer.kind, offer.payload.student_id], ["send_plans", second.student_id]);
  // The tuition plan does not cover the school record by itself.
  assert(!(await env.repo.hasActiveSubscription(parent.id, second.student_id)));
  assert(!(await env.accounts.studentHasPlan(second.student_id)));
  // But the study helper works (any plan).
  await env.send(p, { text: "How to revise history?" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "assistant_reply");
  await env.send(p, { type: "interactive", replyId: `addon:${second.student_id}` });
  assertEquals(env.repo.jobs.at(-1)?.payload.plan, "addon");
});

Deno.test("dashboard and email commands (Teacher Pro)", async () => {
  const env = setup();
  await signUpTeacher(env);
  const wa = "919800000001";
  const teacher = [...env.repo.teachers.values()][0];
  await env.repo.updateTeacher(teacher.id, { plan: "pro", plan_until: "2027-01-07T00:00:00Z" });
  let out = await env.send(wa, { text: "dashboard" });
  const m = bodyOf(out).match(/dashboard\.html#t=([0-9a-f]{48})&api=/);
  assert(m, bodyOf(out));
  assertEquals(env.accounts.tokens.size, 1);
  assertEquals([...env.accounts.tokens.values()][0].kind, "teacher");
  out = await env.send(wa, { text: "email not-an-email" });
  assert(bodyOf(out).includes("email name@example.com"));
  out = await env.send(wa, { text: "email Sunita@Example.com" });
  assertEquals([...env.accounts.emails.values()], ["sunita@example.com"]);
  await env.send(wa, { text: "email off" });
  assertEquals(env.accounts.emails.size, 0);
});

Deno.test("copies of students without a plan are marked for batch checking", async () => {
  const env = setup();
  await signUpTeacher(env);
  const wa = "919800000001";
  await env.send(wa, { type: "image", mediaId: "q", text: "paper" });
  await env.send(wa, { text: "done" });
  await env.send(wa, { type: "image", mediaId: "c", text: "21" });
  const out = await env.send(wa, { text: "done" });
  assert(bodyOf(out).includes("24"), bodyOf(out));
  assertEquals([...env.repo.copies.values()].at(-1)!.priority, "batch");
});

Deno.test("referral link, JOIN with REF, storage and study-helper questions", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const a = "919844444444";
  await joinParent(env, a, teacher.consent_link_code, "1");
  await finishSchoolParent(env, a);
  const parentA = [...env.repo.parents.values()][0];

  let out = await env.send(a, { text: "refer" });
  assert(bodyOf(out).includes("plans")); // needs a paid plan
  env.repo.activeSubs.add(`${parentA.id}:${env.repo.links[0].student_id}`);
  out = await env.send(a, { text: "refer" });
  const url = `https://flairbary.in/join.html?code=${teacher.consent_link_code}&ref=${parentA.referral_code}`;
  assert(bodyOf(out).includes(url));

  // Parent B arrives through the website: "JOIN <code> REF <code>".
  const b = "919855555555";
  await env.send(b, { text: `JOIN ${teacher.consent_link_code} REF ${parentA.referral_code}` });
  await env.send(b, { type: "interactive", replyId: "ui_lang:en" });
  await env.send(b, { type: "interactive", replyId: "consent:yes" });
  await env.send(b, { text: "2" });
  await finishSchoolParent(env, b);
  assertEquals(env.repo.links[1].referred_by_parent, parentA.id);

  out = await env.send(a, { text: "storage" });
  assert(bodyOf(out).includes("2027-05-31"));
  assert(env.repo.links[0].keep_year);
  out = await env.send(a, { text: "storage" });
  assert(!env.repo.links[0].keep_year);

  out = await env.send(a, { text: "What is photosynthesis? voice" });
  assertEquals(out.length, 0);
  assertEquals(env.repo.jobs.at(-1)?.kind, "assistant_reply");
  assertEquals(env.repo.jobs.at(-1)?.payload.want_voice, true);
  await env.send(a, { type: "audio", mediaId: "v1" });
  assert(String(env.repo.jobs.at(-1)?.payload.audio_path).startsWith("a/"));

  // Plan buttons.
  await env.send(a, { type: "interactive", replyId: "plan:s_yearly" });
  assertEquals(env.repo.jobs.at(-1)?.payload.plan, "s_yearly");
});

Deno.test("degree college: course subjects, any 4 or all", async () => {
  const env = setup();
  const inst = env.accounts.addInstitution("degree", "City College");
  const div = env.accounts.addDivision(inst.id, "FY BCom", "A");
  env.accounts.courses.set(`${inst.id}:FY BCom`, ["Accountancy", "Economics", "Business Law", "Maths", "English"]);
  const p = "919866666666";
  await joinParent(env, p, div.join_code, "101");
  const out = await env.send(p, { text: "Kabir" }); // degree: no board or standard questions
  assert(bodyOf(out).includes("Accountancy"));
  await env.send(p, { text: "1,2,4,5" });
  assertEquals(env.repo.links[0].course_subjects, ["Accountancy", "Economics", "Maths", "English"]);
  const st = env.repo.students.get(env.repo.links[0].student_id)!;
  assertEquals([st.track, st.standard_label, st.standard], ["degree", "FY BCom", null]);
});

Deno.test("Principal asks for the institution report", async () => {
  const env = setup();
  const c = await env.repo.getOrCreateContact("919877777777");
  env.accounts.addInstitution("school", "Sunrise School", c.id);
  const out = await env.send("919877777777", { text: "report" });
  assertEquals(out.length, 0);
  assertEquals(env.repo.jobs.at(-1)?.kind, "institution_report");
});

Deno.test("dashboard and Monday email are for Teacher Pro: a free tuition teacher is told how to upgrade", async () => {
  const env = setup();
  await signUpTeacher(env);
  const wa = "919800000001";
  const free = bodyOf(await env.send(wa, { text: "dashboard" }));
  assert(free.includes("Teacher Pro") && !free.includes("dashboard.html"));
  const mail = bodyOf(await env.send(wa, { text: "email sunita@example.com" }));
  assert(mail.includes("Teacher Pro"));
  const teacher = [...env.repo.teachers.values()][0];
  await env.repo.updateTeacher(teacher.id, { plan: "pro", plan_until: "2027-01-07T00:00:00Z" });
  const pro = bodyOf(await env.send(wa, { text: "dashboard" }));
  assert(pro.includes("dashboard.html"));
  assert(bodyOf(await env.send(wa, { text: "email sunita@example.com" })).includes("sunita@example.com"));
});

Deno.test("a tapped WhatsApp command (/help) works like the typed word", async () => {
  const env = setup();
  await signUpTeacher(env);
  const typed = bodyOf(await env.send("919800000001", { text: "help" }));
  const tapped = bodyOf(await env.send("919800000001", { text: "/help" }));
  assert(typed.length > 0);
  assertEquals(tapped, typed);
});

Deno.test("greetings, help and unknown messages get a short tap menu, never a wall of commands", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env);
  for (const words of ["Hi", "hello!", "help", "menu", "what is this", "Hi, I'm a parent"]) {
    const out = await env.send(wa, { text: words });
    assertEquals(out.length, 1);
    const m = out[0];
    assert(m.kind === "list", words);
    if (m.kind !== "list") continue;
    assert(m.rows.length >= 4 && m.rows.length <= 10);
    assert(m.body.length < 200, `${words}: ${m.body}`);
    assert(m.rows.every((r) => r.title.length <= 24 && (r.description ?? "").length <= 72));
  }
  // A teacher's number saying it's a parent is told why it can't join as one.
  const parentWords = await env.send(wa, { text: "Hi, I'm a parent" });
  assert(parentWords[0].body.includes("शिक्षक म्हणून")); // (signed up in Marathi)
  // Tapping a row works like typing it; the full list is still there under "All commands".
  let out = await env.send(wa, { type: "interactive", replyId: "cmd:howto check" });
  assert(out[0].body.includes("3 पायऱ्यांत"));
  out = await env.send(wa, { type: "interactive", replyId: "cmd:commands" });
  assert(out[0].body.includes("*sheet*"));
  out = await env.send(wa, { type: "interactive", replyId: "cmd:sheet" });
  assert(bodyOf(out).includes("paper") || out.length === 0); // asks for a paper first (no test yet)
});

Deno.test("first message says who they are: parents get the link explained, schools the staff code", async () => {
  const env = setup();
  let out = await env.send("919811111111", { text: "Hi, I'm a parent" });
  assertEquals(out[0].kind, "list"); // language first
  out = await env.send("919811111111", { type: "interactive", replyId: "ui_lang:en" });
  assert(bodyOf(out).includes("JOIN") && !bodyOf(out).includes("not valid"));

  out = await env.send("919822222222", { text: "Hi, I'm from a school or college" });
  out = await env.send("919822222222", { type: "interactive", replyId: "ui_lang:mr" });
  assert(bodyOf(out).includes("staff AB12CD"));

  // No hint: three choices, and "Parent" explains how to join instead of "link not valid".
  await env.send("919833333333", { text: "Hello" });
  out = await env.send("919833333333", { type: "interactive", replyId: "ui_lang:en" });
  assert(out[0].kind === "buttons" && out[0].buttons.length === 3);
  out = await env.send("919833333333", { type: "interactive", replyId: "role:parent" });
  assert(bodyOf(out).includes("flairbary.in/login.html"));
  out = await env.send("919833333333", { type: "interactive", replyId: "role:school" });
  assert(bodyOf(out).includes("*staff*"));

  // "Hi, I'm a teacher": straight to the name question.
  await env.send("919844444444", { text: "Hi, I'm a teacher or run a tuition class" });
  out = await env.send("919844444444", { type: "interactive", replyId: "ui_lang:en" });
  assert(bodyOf(out).includes("name"));
});

Deno.test("a teacher's number using a parent link is told why, not 'didn't understand'", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const out = await env.send("919800000001", { text: `JOIN ${teacher.consent_link_code}` });
  assert(bodyOf(out).includes("दुसरा नंबर")); // Marathi teacher
});

Deno.test("greeting detection", () => {
  for (const g of ["hi", "hii", "hello!", "namaste", "नमस्ते", "नमस्कार", "good morning", "hi, i'm a parent", "menu"]) {
    assert(isGreeting(g), g);
  }
  for (
    const q of [
      "hi, what is photosynthesis?",
      "how do i teach fractions",
      "high marks",
      "hi i want to know about the chapter on light and shadows",
    ]
  ) {
    assert(!isGreeting(q), q);
  }
});

Deno.test("a joined parent changes subjects or language from the menu with one short reply", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000098";
  await env.send(p, { text: `JOIN ${teacher.consent_link_code}` });
  await env.send(p, { type: "interactive", replyId: "ui_lang:en" });
  await env.send(p, { type: "interactive", replyId: "consent:yes" });
  await env.send(p, { text: "12" });
  await env.send(p, { text: "Aarav" });
  await env.send(p, { type: "interactive", replyId: "board:CBSE" });
  await env.send(p, { text: "9" });
  let out = await env.send(p, { type: "interactive", replyId: "cmd:all" }); // "All subjects" button
  assertEquals(out[0].kind, "list"); // one language question
  out = await env.send(p, { type: "interactive", replyId: "report_lang:en" });
  assert(out[0].kind === "list" && out[0].body.includes("All set"));

  out = await env.send(p, { type: "interactive", replyId: "cmd:subjects" });
  assert(out[0].kind === "buttons" && out[0].buttons[0].id === "cmd:all");
  out = await env.send(p, { text: "1,5,6,7" });
  assertEquals(bodyOf(out), "Done ✅ Subjects saved.");

  await env.send(p, { type: "interactive", replyId: "cmd:language" });
  out = await env.send(p, { type: "interactive", replyId: "report_lang:hi" });
  assert(bodyOf(out).includes("✅"));
  const parent = [...env.repo.parents.values()].find((x) => x.voice_lang === "hi");
  assert(parent && parent.report_lang === "hi");
  out = await env.send(p, { text: "Hi" });
  assert(out[0].kind === "list" && out[0].rows.some((r) => r.id === "cmd:plans"));
});

Deno.test("a teacher's 'delete' explains what goes and asks first", async () => {
  const env = setup();
  await signUpTeacher(env);
  const out = await env.send("919800000001", { text: "delete" });
  assert(out[0].kind === "buttons" && out[0].body.includes("विद्यार्थी")); // Marathi: classes, students…
  assertEquals(env.repo.jobs.filter((j) => j.kind === "delete_request").length, 0);
  await env.send("919800000001", { type: "interactive", replyId: "cmd:delete yes" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "delete_request");
});

Deno.test("paper maker on WhatsApp: a free trial includes it (as the plan page says)", async () => {
  const env = setup();
  await signUpTeacher(env);
  let out = await env.send("919800000001", { text: "paper maker" });
  assert(!bodyOf(out).includes("paper-maker.html")); // free plan: not yet
  const teacher = [...env.repo.teachers.values()][0];
  (teacher as { trial_until?: string }).trial_until = "2099-01-01T00:00:00Z";
  out = await env.send("919800000001", { text: "paper maker" });
  assert(bodyOf(out).includes("paper-maker.html#t="));
});

Deno.test("taps: Send to parents works only for the test's own teacher; Full report only for the child's parent", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  const teacher = [...env.repo.teachers.values()][0];
  const paper = await env.repo.createPaper(teacher.id, { subject: "science", scheme: [] });
  const student = await env.repo.upsertStudent(teacher.id, "7", null, { display_name: "Riya" });
  const c = await env.repo.createCopy({
    uploaded_by: teacher.contact_id,
    source: "teacher",
    paper_id: paper.id,
    student_id: student.id,
    page_paths: [],
  });
  const result = {
    marks: [],
    total: 1,
    max_total: 2,
    needs_teacher: false,
    handwriting_score: 3,
    weakest_topic: "",
    practice_questions: [],
  };
  await env.repo.updateCopy(c.id, { status: "done", result, report_hold: "teacher" });
  // The last message time is recorded on every message.
  assert(env.repo.contacts.get(teacher.contact_id)!.last_inbound_at);
  // Someone else's tap does nothing.
  await env.send("919800000099", { type: "interactive", replyId: `release:${paper.id}` });
  assertEquals(env.repo.copies.get(c.id)!.report_hold, "teacher");
  const out = await env.send(wa, { type: "interactive", replyId: `release:${paper.id}` });
  assert(bodyOf(out).includes("1"));
  assertEquals(env.repo.copies.get(c.id)!.report_hold, null);
  assertEquals(env.repo.jobs.at(-1), { kind: "send_report", payload: { copy_id: c.id } });
  // "Full report" from a stranger is refused; from the child's parent it brings the report.
  const pc = await env.repo.getOrCreateContact("919800000002");
  await env.repo.updateContact(pc.id, { role: "parent", state: "p_ready" });
  const parent = await env.repo.getOrCreateParent(pc.id);
  const jobs = env.repo.jobs.length;
  await env.send("919800000002", { type: "interactive", replyId: `report:${c.id}` });
  assertEquals(env.repo.jobs.length, jobs);
  await env.repo.linkParentStudent(parent.id, student.id, { subjects: [] });
  await env.send("919800000002", { type: "interactive", replyId: `report:${c.id}` });
  assertEquals(env.repo.jobs.at(-1), {
    kind: "send_report",
    payload: { copy_id: c.id, parent_id: parent.id, full: true },
  });
});

Deno.test("Check a test: question paper with subject, optional answer key, then a scanner link for that paper", async () => {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const media = new MemoryMedia();
  const scans = new MemoryScans(repo);
  let clock = new Date("2026-12-07T10:00:00Z");
  let n = 0;
  const send = async (from: string, m: Partial<InMsg>): Promise<OutMsg[]> =>
    await handleMessage({ from, id: `m${++n}`, type: "text", ...m } as InMsg, {
      repo,
      media,
      accounts,
      scans,
      businessNumber: BUSINESS,
      siteUrl: "https://flairbary.in",
      now: () => clock,
    });
  const env = { repo, accounts, media, send };
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  const teacher = [...repo.teachers.values()][0];

  // The menu's first row starts it.
  const menu = await send(wa, { text: "menu" });
  assert(menu[0].kind === "list" && menu[0].rows[0].id === "cmd:check");
  assert(bodyOf(await send(wa, { type: "interactive", replyId: "cmd:check" })).startsWith("📄")); // in Marathi
  // Page 1 with the subject as the caption: saved, and the two choices.
  const got = await send(wa, { type: "image", mediaId: "q1", text: "Science" });
  const paper = [...repo.papers.values()].at(-1)!;
  assertEquals([paper.subject, paper.question_image_paths.length, paper.teacher_id], ["science", 1, teacher.id]);
  assert(got[0].kind === "buttons");
  if (got[0].kind !== "buttons") return;
  assertEquals(got[0].buttons.map((b) => b.id), [`check_key:${paper.id}`, `check_scan:${paper.id}`]);
  // The paper is on the dashboard at once, on its own page.
  assert(got[0].body.includes(`https://flairbary.in/go/papers/${paper.id}/paper`));
  // More pages arriving together: added quietly.
  assertEquals(await send(wa, { type: "image", mediaId: "q2" }), []);
  assertEquals(repo.papers.get(paper.id)!.question_image_paths.length, 2);
  // An old .doc file can't be read.
  assert(bodyOf(await send(wa, { type: "document", mediaId: "d1", mimeType: "application/msword" })).includes(".docx"));
  assertEquals(repo.papers.get(paper.id)!.question_image_paths.length, 2);

  // The answer key: kept with this paper only.
  assert(bodyOf(await send(wa, { type: "interactive", replyId: `check_key:${paper.id}` })).startsWith("🔑"));
  clock = new Date(clock.getTime() + 120e3);
  const key = await send(wa, {
    type: "document",
    mediaId: "k1",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  assertEquals(repo.papers.get(paper.id)!.key_image_paths.length, 1);
  assert(key[0].kind === "buttons" && key[0].buttons[0].id === `check_scan:${paper.id}`);

  // Scan: the paper is read now, and the scanner link belongs to this paper.
  const scan = await send(wa, { type: "interactive", replyId: `check_scan:${paper.id}` });
  assert(bodyOf(scan).includes("https://flairbary.in/scan.html#t="));
  // ...and the marks come in on the dashboard's result sheet.
  assert(bodyOf(scan).includes(`https://flairbary.in/go/papers/${paper.id}/results`));
  assertEquals([...scans.sessions.values()].at(-1)!.paper_id, paper.id);
  assert(repo.jobs.some((j) => j.kind === "draft_scheme" && j.payload.paper_id === paper.id && !j.payload.if_missing));
  assertEquals(repo.contacts.get(teacher.contact_id)!.state_data, {});

  // Without a caption: a list asks which subject; the pick goes on the paper.
  await send(wa, { type: "interactive", replyId: "cmd:check" });
  const ask = await send(wa, { type: "image", mediaId: "q9" });
  assert(ask[0].kind === "list" && ask[0].rows.some((r) => r.id === "qsub:maths"));
  const second = [...repo.papers.values()].at(-1)!;
  const picked = await send(wa, { type: "interactive", replyId: "qsub:maths" });
  assertEquals(repo.papers.get(second.id)!.subject, "maths");
  assert(picked[0].kind === "buttons");
  // Already read (the safety read ran) and no key came since: Scan answers doesn't read it again.
  await repo.updatePaper(second.id, { scheme: [{ q: "1", max: 2, type: "short", points: [] }] });
  const reads = () => repo.jobs.filter((j) => j.kind === "draft_scheme" && j.payload.paper_id === second.id).length;
  const before = reads();
  await send(wa, { type: "interactive", replyId: `check_scan:${second.id}` });
  assertEquals(reads(), before);
  assertEquals([...scans.sessions.values()].filter((x) => x.paper_id === second.id).length, 1);
  // Another teacher can't use this paper's buttons.
  await signUpTeacher(env, "919800000077");
  assert(bodyOf(await send("919800000077", { type: "interactive", replyId: `check_scan:${second.id}` })).length > 0);
  assertEquals([...scans.sessions.values()].filter((x) => x.paper_id === second.id).length, 1);
});
