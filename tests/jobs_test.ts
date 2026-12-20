import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import { type JobDeps, runJob, type SubscriptionRow } from "../supabase/functions/_shared/jobs.ts";
import { type OutMsg, SUBJECTS } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";
import { releaseReports, remindHeld } from "../supabase/functions/_shared/report_release.ts";
import {
  type CheckedDeps,
  checkedLink,
  ensureChecked,
  newCode,
  resolveCode,
} from "../supabase/functions/_shared/checked_store.ts";
import { PDFDocument } from "npm:pdf-lib@1.17.1";

/** Fake AI that answers by recognising which step is asking. */
class FakeAI implements AIProvider {
  calls: AIRequest[] = [];
  photoReadable = true;
  async json<T>(req: AIRequest): Promise<T> {
    this.calls.push(req);
    const p = req.prompt;
    if (p.includes("page photo")) {
      return { pages: [{ readable: this.photoReadable, issues: this.photoReadable ? [] : ["blurred"] }] } as T;
    }
    if (req.system.includes("transcriber")) {
      return {
        answers: [{ q: "1", text: "Speed = distance / time", illegible: false }, {
          q: "2",
          text: "v = 20 m/s",
          illegible: false,
        }],
      } as T;
    }
    if (req.system.includes("examiner")) {
      return {
        marks: [{ q: "1", awarded: 1, confidence: 0.95, lost: "", good: "correct formula" }, {
          q: "2",
          awarded: 1,
          confidence: 0.9,
          lost: "working not shown",
          good: "",
        }],
        handwriting_score: 4,
        weakest_topic: "numericals",
        practice_questions: ["q1", "q2", "q3"],
      } as T;
    }
    if (req.system.includes("reports")) {
      return { preview: "PREVIEW 2/3", full: "FULL REPORT 2/3", voice_script: "VOICE" } as T;
    }
    if (req.system.includes("marking preference")) return { rule: "Deduct half a mark for missing units" } as T;
    if (req.system.includes("study helper")) {
      return {
        text: "ANSWER",
        voice_script: req.prompt.includes('"voice_script": ""') ? "" : "SPOKEN",
        off_topic: false,
      } as T;
    }
    if (req.system.includes("re-teach")) return { suggestions: "1. Re-teach units" } as T;
    if (req.system.includes("Principal")) return { analysis: "OVERALL ANALYSIS" } as T;
    throw new Error(`unexpected AI call: ${req.system.slice(0, 60)}`);
  }
}

/** Runs the next-evening report jobs queued for parents without a plan. */
async function deliverDelayed(w: Awaited<ReturnType<typeof world>>) {
  const due = w.repo.jobs.filter((j) => j.kind === "send_report" && j.payload.parent_id);
  w.repo.jobs = w.repo.jobs.filter((j) => !due.includes(j));
  for (const j of due) await runJob("send_report", j.payload, w.deps);
  return due;
}

async function world() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const media = new MemoryMedia();
  const ai = new FakeAI();
  const sent: OutMsg[] = [];
  const voices: string[] = [];
  const subs = new Map<string, SubscriptionRow & { end?: Date }>();
  const commissions: {
    teacher_id?: string | null;
    institution_id?: string | null;
    amount_paise: number;
    note: string;
  }[] = [];
  const qualified: string[] = [];
  const deps: JobDeps = {
    repo,
    accounts,
    media,
    ai,
    sender: {
      send: async (m) => void sent.push(m),
      sendVoice: async (to) => void voices.push(to),
    },
    tts: async () => new Uint8Array([9]),
    payments: {
      createLink: async (o) => ({
        id: `link-${o.reference}`,
        url: `https://pay/${o.reference}?amt=${o.plan.amount_paise}`,
      }),
      isPaid: async () => true,
    },
    ops: {
      createSubscription: async (x) => {
        const id = `sub${subs.size + 1}`;
        subs.set(id, {
          id,
          parent_id: x.parent_id ?? null,
          student_id: x.student_id ?? null,
          teacher_id: x.teacher_id ?? null,
          plan: x.plan,
          amount_paise: x.amount_paise,
          status: "pending",
          provider_ref: null,
          referrer_parent_id: x.referrer_parent_id ?? null,
          credit_used_paise: x.credit_used_paise ?? 0,
          activated_at: null,
          refunded_at: null,
          current_period_end: null,
          period_start: null,
          main_subscription_id: x.main_subscription_id ?? null,
        });
        return id;
      },
      findActiveSub: async (pid, sid) =>
        [...subs.values()].find((x) => x.parent_id === pid && x.student_id === sid && x.status === "active") ?? null,
      hadAddon: async (pid, sid) =>
        [...subs.values()].some((x) =>
          x.parent_id === pid && x.student_id === sid && x.plan === "addon" && x.activated_at
        ),
      attachPaymentLink: async (id, link) => void (subs.get(id)!.provider_ref = link),
      getSubscription: async (id) => subs.get(id) ?? null,
      activateSubscription: async (id, end, at) => {
        const x = subs.get(id)!;
        x.status = "active";
        x.end = end;
        x.activated_at = at.toISOString();
        x.period_start = at.toISOString();
        x.current_period_end = end.toISOString();
        if (x.parent_id) repo.activeSubs.add(`${x.parent_id}:${x.student_id}`);
      },
      parentHasPaid: async (pid) => [...subs.values()].some((x) => x.parent_id === pid && x.activated_at),
      addCommission: async (c) => void commissions.push(c),
      setPaperMaker: async (tid, until) => {
        repo.teachers.get(tid)!.paper_maker_until = until.toISOString();
      },
      setLessonPlanner: async (tid, until) => {
        repo.teachers.get(tid)!.lesson_planner_until = until.toISOString();
      },
      setTeacherPro: async (tid, until) => {
        const t = repo.teachers.get(tid)!;
        t.plan = "pro";
        t.plan_until = until.toISOString();
      },
      markReferralQualified: async (id) => {
        qualified.push(id);
        const ref = subs.get(id)!.referrer_parent_id!;
        accounts.qualified.set(ref, (accounts.qualified.get(ref) ?? 0) + 1);
      },
      deleteProfile: async () => ({ deleted: true, blocked: null }),
      cancelSubscriptions: async () => {},
    },
    now: () => new Date("2027-01-10T10:00:00Z"),
  };

  const tc = await repo.getOrCreateContact("91T", "Sunita");
  await repo.updateContact(tc.id, { role: "teacher", state: "t_ready", name: "Sunita" });
  const teacher = await repo.createTeacher(tc.id, { subjects: ["science"] });
  const paper = await repo.createPaper(teacher.id, {
    board: "STATE",
    standard: 9,
    subject: "science",
    scheme: [
      { q: "1", max: 1, type: "short", question: "Define speed", points: ["formula (1)"] },
      { q: "2", max: 2, type: "numerical", question: "Find v", points: ["formula (1)", "answer with unit (1)"] },
    ],
  });
  const student = await repo.upsertStudent(teacher.id, "12", null, {
    display_name: "Aarav",
    standard: 9,
    board: "STATE",
  });
  const pc = await repo.getOrCreateContact("91P");
  await repo.updateContact(pc.id, { role: "parent", state: "p_ready" });
  const parent = await repo.getOrCreateParent(pc.id);
  await repo.updateParent(parent.id, { report_lang: "mr", voice_lang: "mr" });
  await repo.linkParentStudent(parent.id, student.id, { subjects: ["science", "maths", "english"] });
  const path = await media.saveWhatsAppMedia("m1", "t");
  const copy = await repo.createCopy({
    uploaded_by: tc.id,
    source: "teacher",
    paper_id: paper.id,
    student_id: student.id,
    page_paths: [path],
  });
  return {
    repo,
    accounts,
    media,
    ai,
    sent,
    voices,
    deps,
    teacher,
    student,
    parent,
    copy,
    pc,
    subs,
    commissions,
    qualified,
  };
}

/** Checks the copy and taps "Send to parents" (class tests wait for the teacher). */
async function markAndRelease(w: Awaited<ReturnType<typeof world>>) {
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  const c = w.repo.copies.get(w.copy.id)!;
  if (c.paper_id) await releaseReports(c.paper_id, w.repo);
}

Deno.test("mark_copy marks and tells the teacher; class-test reports wait for Send to parents", async () => {
  const w = await world();
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  const copy = w.repo.copies.get(w.copy.id)!;
  assertEquals(copy.status, "done");
  assertEquals(copy.total, 2);
  assertEquals(copy.max_total, 3);
  assert(w.sent.some((m) => m.to === "91T" && m.body.includes("2/3")));
  // A class test: held for the teacher, who is told once how parents get the reports.
  assertEquals(copy.report_hold, "teacher");
  assert(!w.repo.jobs.some((j) => j.kind === "send_report"));
  const told = w.sent.find((m) => m.kind === "buttons" && m.to === "91T");
  assert(told && told.kind === "buttons" && told.buttons[0].id === `release:${copy.paper_id}`);
  // The report job does nothing while the test is held.
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assert(!w.sent.some((m) => m.to === "91P"));
  // "Send to parents": the hold goes and the report is queued.
  assertEquals(await releaseReports(copy.paper_id!, w.repo), { sent: 1, waiting: 0 });
  assertEquals(w.repo.copies.get(w.copy.id)!.report_hold, null);
  assertEquals(w.repo.jobs.at(-1), { kind: "send_report", payload: { copy_id: w.copy.id } });
  // The two readings ran without the answer key in the prompt.
  const reads = w.ai.calls.filter((c) => c.system.includes("transcriber"));
  assertEquals(reads.length, 2);
  assert(reads.every((c) => !c.prompt.includes("formula (1)")));
});

Deno.test("blurred photos are sent back for a retake", async () => {
  const w = await world();
  w.ai.photoReadable = false;
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.repo.copies.get(w.copy.id)!.status, "photo_rejected");
  assert(w.sent[0].body.includes("blurred"));
});

Deno.test("send_report: free parents get it at 6 pm next day (first one full), subscribers at once", async () => {
  const w = await world();
  await markAndRelease(w);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent.length, 0); // nothing yet for a parent without a plan
  const queued = w.repo.jobs.findLast((j) => j.kind === "send_report")!;
  // now = 10 Jan 15:30 IST -> 11 Jan 18:00 IST = 26.5 hours
  assertEquals([queued.payload.parent_id, queued.delay], [w.parent.id, 26.5 * 3600]);
  await deliverDelayed(w);
  assert(w.sent[0].body.startsWith("FULL REPORT 2/3"));
  assert(w.sent[0].body.includes("plans")); // free-report note
  assertEquals(w.voices, ["91P"]);
  assert(w.repo.links[0].free_report_used);
  const writeCall = w.ai.calls.find((c) => c.system.includes("reports"))!;
  assert(writeCall.prompt.includes("Marathi"));

  w.sent.length = 0;
  const aiCalls = w.ai.calls.length;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  await deliverDelayed(w);
  assertEquals(w.sent.length, 1);
  assertEquals(w.sent[0].kind, "buttons");
  assert(w.sent[0].body.includes("2/3")); // free summary from a template
  assertEquals(w.ai.calls.length, aiCalls); // no AI call for free summaries

  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent[0].body, "FULL REPORT 2/3");
  assertEquals(w.voices, ["91P", "91P"]);
});

Deno.test("a parent who takes a plan before the evening gets the full report then", async () => {
  const w = await world();
  w.repo.links[0].free_report_used = true;
  await markAndRelease(w);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  await deliverDelayed(w);
  assertEquals(w.sent[0].body, "FULL REPORT 2/3");
});

Deno.test("reports skip parents who did not choose that subject", async () => {
  const w = await world();
  w.repo.links[0].subjects = ["maths"];
  await markAndRelease(w);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  await deliverDelayed(w);
  assertEquals(w.sent.length, 0);
});

Deno.test("plans and payment: menu, link, payment confirmed, 25% tuition commission booked", async () => {
  const w = await world();
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id }, w.deps);
  const menu = w.sent.at(-1)!;
  assertEquals(menu.kind, "buttons");
  assert(menu.kind === "buttons" && menu.buttons.map((b) => b.id).join() === "plan:s_four,plan:s_yearly");
  assert(menu.body.includes("₹169") && menu.body.includes("₹1,799"));
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id, plan: "s_four" }, w.deps);
  assert(w.sent.at(-1)!.body.includes("https://pay/sub1?amt=16900"));
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  assertEquals(w.subs.get("sub1")!.status, "active");
  assertEquals(w.commissions.map((c) => [c.teacher_id, c.amount_paise]), [[w.teacher.id, 4225]]);
  assert(await w.repo.hasActiveSubscription(w.parent.id, w.student.id));
  assert(w.sent.at(-1)!.body.includes("2027-02-10"));
});

Deno.test("a degree plan cannot be bought on the school track", async () => {
  const w = await world();
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id, plan: "d_all" }, w.deps);
  assertEquals(w.subs.size, 0);
});

Deno.test("referral: after the refund window the 10th referral earns ₹300 credit, used on the next plan", async () => {
  const w = await world();
  const referrer = w.parent;
  // 10 referred parents, each pays; the check runs after 7 days.
  for (let i = 0; i < 10; i++) {
    const c = await w.repo.getOrCreateContact(`92${i}`);
    const p = await w.repo.getOrCreateParent(c.id);
    const st = await w.repo.upsertStudent(w.teacher.id, `${30 + i}`, null, {});
    await w.repo.linkParentStudent(p.id, st.id, { subjects: ["maths"], referred_by_parent: referrer.id });
    await runJob("send_plans", { contact_id: c.id, parent_id: p.id, plan: "s_four" }, w.deps);
    const subId = `sub${i + 1}`;
    assertEquals(w.subs.get(subId)!.referrer_parent_id, referrer.id);
    await runJob("payment_paid", { subscription_id: subId }, w.deps);
    const check = w.repo.jobs.findLast((j) => j.kind === "referral_check")!;
    assertEquals(check.delay, 7 * 86400 + 3600);
    await runJob("referral_check", { subscription_id: subId }, w.deps);
  }
  assertEquals(w.accounts.creditRows.length, 1);
  assertEquals(w.accounts.creditRows[0].remaining_paise, 30000);
  assertEquals(w.accounts.creditRows[0].expires_at.slice(0, 10), "2027-06-10");
  assert(w.sent.some((m) => m.to === "91P" && m.body.includes("₹300")));

  // The referrer buys ₹169: ₹300 credit covers it fully, no payment link, no commission.
  const before = w.commissions.length;
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: referrer.id, plan: "s_four" }, w.deps);
  assertEquals(w.subs.get("sub11")!.status, "active");
  assertEquals(w.accounts.creditRows[0].remaining_paise, 13100);
  assertEquals(w.commissions.length, before);
});

Deno.test("a refunded referral does not count", async () => {
  const w = await world();
  const c = await w.repo.getOrCreateContact("930");
  const p = await w.repo.getOrCreateParent(c.id);
  const st = await w.repo.upsertStudent(w.teacher.id, "40", null, {});
  await w.repo.linkParentStudent(p.id, st.id, { subjects: ["maths"], referred_by_parent: w.parent.id });
  await runJob("send_plans", { contact_id: c.id, parent_id: p.id, plan: "s_four" }, w.deps);
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  w.subs.get("sub1")!.refunded_at = "2027-01-12T00:00:00Z";
  await runJob("referral_check", { subscription_id: "sub1" }, w.deps);
  assertEquals(w.qualified, []);
});

Deno.test("school commission is paid only when half the division has a plan", async () => {
  const w = await world();
  const inst = w.accounts.addInstitution("school", "Sunrise School");
  const div = w.accounts.addDivision(inst.id, "8", "A");
  const kids = [];
  for (let i = 1; i <= 4; i++) {
    const st = await w.accounts.upsertDivisionStudent(div.id, String(i), { standard: 8 });
    const c = await w.repo.getOrCreateContact(`95${i}`);
    const p = await w.repo.getOrCreateParent(c.id);
    await w.repo.linkParentStudent(p.id, st.id, { subjects: [...SUBJECTS] });
    kids.push({ c, p, st });
  }
  // 1st payer: 1 of 4 paying -> no commission. 2nd payer: 2 of 4 = 50% -> commission.
  await runJob("send_plans", { contact_id: kids[0].c.id, parent_id: kids[0].p.id, plan: "s_all" }, w.deps);
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  assertEquals(w.commissions.length, 0);
  await runJob("send_plans", { contact_id: kids[1].c.id, parent_id: kids[1].p.id, plan: "s_all" }, w.deps);
  await runJob("payment_paid", { subscription_id: "sub2" }, w.deps);
  assertEquals(w.commissions.map((c) => [c.institution_id, c.amount_paise]), [[inst.id, 5475]]);
});

Deno.test("Teacher Pro: link, payment, plan set", async () => {
  const w = await world();
  await runJob("send_teacher_pro", { teacher_id: w.teacher.id, contact_id: w.teacher.contact_id }, w.deps);
  assert(w.sent.at(-1)!.body.includes("https://pay/sub1?amt=49900"));
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  assertEquals(w.repo.teachers.get(w.teacher.id)!.plan, "pro");
  assertEquals(w.commissions.length, 0);
});

Deno.test("study helper: subscribers only, 3 voice replies a day then text", async () => {
  const w = await world();
  const ask = (wantVoice: boolean) =>
    runJob("assistant_reply", {
      contact_id: w.pc.id,
      parent_id: w.parent.id,
      text: "How do I help with fractions?",
      want_voice: wantVoice,
    }, w.deps);
  await ask(false);
  assert(w.sent.at(-1)!.body.includes("plans")); // not subscribed
  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  for (let i = 0; i < 3; i++) await ask(true);
  assertEquals(w.voices.length, 3);
  await ask(true);
  assertEquals(w.voices.length, 3);
  assert(w.sent.at(-1)!.body.includes("ANSWER"));
  const call = w.ai.calls.findLast((c) => c.system.includes("study helper"))!;
  assert(call.system.includes("Teach, do not do the work"));
});

Deno.test("result sheet with suggestions for Teacher Pro", async () => {
  const w = await world();
  await markAndRelease(w);
  w.sent.length = 0;
  await runJob(
    "class_sheet",
    { paper_id: w.copy.paper_id, teacher_id: w.teacher.id, contact_id: w.teacher.contact_id },
    w.deps,
  );
  assert(w.sent[0].body.includes("Class average: 67%"));
  assert(!w.sent[0].body.includes("Re-teach"));
  w.repo.teachers.get(w.teacher.id)!.plan = "pro";
  w.sent.length = 0;
  await runJob(
    "class_sheet",
    { paper_id: w.copy.paper_id, teacher_id: w.teacher.id, contact_id: w.teacher.contact_id },
    w.deps,
  );
  assert(w.sent[0].body.includes("Re-teach"));
});

Deno.test("reports include earlier results so the AI can write a progress line", async () => {
  const w = await world();
  await markAndRelease(w);
  const second = await w.repo.createCopy({
    uploaded_by: w.teacher.contact_id,
    source: "teacher",
    paper_id: w.copy.paper_id,
    student_id: w.student.id,
    page_paths: w.copy.page_paths,
  });
  await runJob("mark_copy", { copy_id: second.id }, w.deps);
  await releaseReports(second.paper_id!, w.repo);
  await runJob("send_report", { copy_id: second.id }, w.deps);
  await deliverDelayed(w);
  const call = w.ai.calls.findLast((c) => c.system.includes("reports"))!;
  assert(call.prompt.includes("Earlier checked tests"));
});

Deno.test("learn_from_fix adds a teacher marking rule", async () => {
  const w = await world();
  await runJob("learn_from_fix", { teacher_id: w.teacher.id, reason: "units missing", ai_mark: 2, mark: 1.5 }, w.deps);
  assertEquals(w.repo.teachers.get(w.teacher.id)!.rules, ["Deduct half a mark for missing units"]);
});

Deno.test("add-on: second class at half price, pro-rated, ends with the main plan, commission to the school", async () => {
  const w = await world();
  // Main plan bought through the tuition class on 10 Jan.
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id, plan: "s_all" }, w.deps);
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  const mainEnd = w.subs.get("sub1")!.current_period_end!;
  assertEquals(mainEnd.slice(0, 10), "2027-02-10");

  // Same child joins a school division (half the class already pays, so the school earns commission).
  const inst = w.accounts.addInstitution("school", "Sunrise School");
  const div = w.accounts.addDivision(inst.id, "8", "A");
  const schoolRec = await w.accounts.upsertDivisionStudent(div.id, "33", { standard: 8 });
  await w.repo.linkParentStudent(w.parent.id, schoolRec.id, { subjects: [...SUBJECTS], child_ref: w.student.id });
  const other = await w.accounts.upsertDivisionStudent(div.id, "34", { standard: 8 });
  const oc = await w.repo.getOrCreateContact("9601");
  const op = await w.repo.getOrCreateParent(oc.id);
  await w.repo.linkParentStudent(op.id, other.id, { subjects: [...SUBJECTS] });
  w.repo.activeSubs.add(`${op.id}:${other.id}`);

  // 25 Jan: 16 of 31 days left -> ₹109 × 16/31 = ₹56.
  w.deps.now = () => new Date("2027-01-25T10:00:00Z");
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id }, w.deps);
  const offer = w.sent.at(-1)!;
  assert(offer.kind === "buttons" && offer.buttons[0].id === `addon:${schoolRec.id}`);
  assert(offer.body.includes("₹56") && offer.body.includes("₹109"));
  await runJob(
    "send_plans",
    { contact_id: w.pc.id, parent_id: w.parent.id, plan: "addon", student_id: schoolRec.id },
    w.deps,
  );
  assert(w.sent.at(-1)!.body.includes("amt=5600"));
  await runJob("payment_paid", { subscription_id: "sub2" }, w.deps);
  const addon = w.subs.get("sub2")!;
  assertEquals(addon.current_period_end, mainEnd);
  assert(await w.repo.hasActiveSubscription(w.parent.id, schoolRec.id));
  // Commission: tuition 25% of ₹219, school 25% of ₹56 (2 of 3 registered students pay).
  assertEquals(w.commissions.map((c) => [c.teacher_id ?? c.institution_id, c.amount_paise]), [
    [w.teacher.id, 5475],
    [inst.id, 1400],
  ]);
});

Deno.test("batch mode: free copies wait for the batch, then are marked from its readings", async () => {
  const w = await world();
  const batches: { model: string; keys: string[] }[] = [];
  let state: "running" | "succeeded" = "running";
  w.deps.batch = {
    model: () => "gemini-read",
    prepare: async (reqs) => reqs.map((r) => ({ temp: r.temperature })),
    create: async (model, items) => {
      batches.push({ model, keys: items.map((i) => i.key) });
      return "batches/1";
    },
    get: async () => ({
      state,
      results: state === "succeeded"
        ? batches[0].keys.map((key) => ({
          key,
          json: { answers: [{ q: "1", text: "x = 4", illegible: false }, { q: "2", text: "7", illegible: false }] },
          input_tokens: 100,
          output_tokens: 50,
        }))
        : [],
    }),
  };
  await w.repo.updateCopy(w.copy.id, { priority: "batch" });
  await markAndRelease(w);
  assertEquals((await w.repo.getCopy(w.copy.id))!.status, "batch_wait");
  assertEquals(w.accounts.batchItems.length, 2);
  assertEquals(w.ai.calls.filter((c) => c.system.includes("transcriber")).length, 0); // nothing read yet

  await runJob("batch_tick", {}, w.deps);
  assertEquals(batches[0].keys.length, 2);
  await runJob("batch_tick", {}, w.deps); // still running
  assert(!w.repo.jobs.some((j) => j.payload.from_batch));
  state = "succeeded";
  await runJob("batch_tick", {}, w.deps);
  const job = w.repo.jobs.findLast((j) => j.kind === "mark_copy")!;
  assertEquals(job.payload, { copy_id: w.copy.id, from_batch: true });
  await runJob("mark_copy", job.payload, w.deps);
  const copy = (await w.repo.getCopy(w.copy.id))!;
  assert(copy.result);
  assertEquals(copy.reading_a?.[0].text, "x = 4");
  assertEquals(w.ai.calls.filter((c) => c.system.includes("transcriber")).length, 0); // readings came from batch
  assert(w.accounts.aiUsage.some((u) => (u as { purpose: string }).purpose === "read_batch"));
});

Deno.test("batch mode: a failed batch falls back to checking straight away", async () => {
  const w = await world();
  w.deps.batch = {
    model: () => "m",
    prepare: async (reqs) => reqs.map(() => ({})),
    create: async () => "batches/9",
    get: async () => ({ state: "failed", results: [] }),
  };
  await w.repo.updateCopy(w.copy.id, { priority: "batch" });
  await markAndRelease(w);
  await runJob("batch_tick", {}, w.deps);
  await runJob("batch_tick", {}, w.deps);
  const job = w.repo.jobs.findLast((j) => j.kind === "mark_copy")!;
  assertEquals(job.payload, { copy_id: w.copy.id, instant: true });
  await runJob("mark_copy", job.payload, w.deps);
  assert((await w.repo.getCopy(w.copy.id))!.result);
});

Deno.test("dashboards: teacher numbers and saved suggestions, parent page locked without a plan", async () => {
  const { teacherDashboard, parentDashboard } = await import("../supabase/functions/_shared/dashboard.ts");
  const w = await world();
  await markAndRelease(w);
  w.accounts.paperSuggestions.set(w.copy.paper_id!, "1. Re-teach units");
  const d = { repo: w.repo, accounts: w.accounts, now: new Date("2026-12-20T00:00:00Z") };
  const t = (await teacherDashboard(w.teacher.id, d))!;
  assertEquals(t.overall.copies, 1);
  assertEquals(t.papers[0].suggestions, "1. Re-teach units");
  assertEquals(t.students[0].latest_pct, 67);
  assertEquals((await parentDashboard(w.parent.id, d)).locked, true);
  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  const p = await parentDashboard(w.parent.id, d);
  assert(!p.locked && p.children![0].results[0].pct === 67);
  assertEquals(w.ai.calls.filter((c) => c.system.includes("re-teach")).length, 0); // no AI when viewing
});

Deno.test("weekly digest emails dashboard links to Teacher Pro only", async () => {
  const w = await world();
  const emails: string[] = [];
  w.deps.email = async (to, _s, html) => void emails.push(`${to} ${html.includes("dashboard.html#t=")}`);
  w.accounts.emails.set(w.teacher.contact_id, "t@example.com");
  await runJob("weekly_digest", {}, w.deps);
  assertEquals(emails, []); // free tuition teacher: no dashboard email
  await w.repo.updateTeacher(w.teacher.id, { plan: "pro", plan_until: "2027-12-01T00:00:00Z" });
  await runJob("weekly_digest", {}, w.deps);
  assertEquals(emails, ["t@example.com true"]);
});

Deno.test("delete_request: the profile goes and a last message says so; blocked, they're told why", async () => {
  const w = await world();
  const contact = (await w.repo.getContact(w.pc.id))!;
  await runJob("delete_request", { contact_id: contact.id }, w.deps);
  assert(w.sent.at(-1)!.to === contact.wa_id && w.sent.at(-1)!.body.includes("deleted"));
  w.deps.ops.deleteProfile = async () => ({ deleted: false, blocked: "paid_families" });
  await runJob("delete_request", { contact_id: contact.id }, w.deps);
  assert(w.sent.at(-1)!.body.includes("help@flairbary.in"));
});

Deno.test("grant_notice: tells them about a free add-on in their language, with the end date", async () => {
  const w = await world();
  w.deps.ops.grantNotice = async () => ({
    wa_id: "91P",
    lang: "en",
    kind: "plan",
    plan: "s_all",
    ends_at: "2027-01-31T18:29:59Z",
    child: "Riya",
  });
  await runJob("grant_notice", { grant_id: "g1" }, w.deps);
  assertEquals(w.sent.at(-1)!.body, "🎁 A gift from Flairbary: the Complete plan for Riya, free until 31 Jan 2027.");
  w.deps.ops.grantNotice = async () => ({
    wa_id: "91T",
    lang: "en",
    kind: "teacher_pro",
    plan: null,
    ends_at: "2027-01-31T18:29:59Z",
    child: null,
  });
  await runJob("grant_notice", { grant_id: "g2" }, w.deps);
  assert(w.sent.at(-1)!.body.includes("Teacher Pro, free until 31 Jan 2027"));
});

// ---------- pen-checked copies ----------

const TINY_JPEG = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z",
  ),
  (c) => c.charCodeAt(0),
);

/** Memory stand-ins for Drive, storage and short links. */
function checkedWorld(w: Awaited<ReturnType<typeof world>>, driveOn = false) {
  const files = new Map<string, Uint8Array>();
  const drive = new Map<string, Uint8Array>();
  const codes = new Map<string, string>(); // code -> copy
  const checked: CheckedDeps = {
    repo: w.repo,
    media: w.media,
    drive: {
      connected: async () => driveOn,
      upload: async (_name, bytes) => {
        const id = `drv${drive.size + 1}`;
        drive.set(id, bytes);
        return id;
      },
      remove: async (id) => void drive.delete(id),
      accessToken: async () => ({ token: "t", expires_in: 3600 }),
    },
    files: {
      put: async (path, bytes) => void files.set(path, bytes),
      remove: async (paths) => paths.forEach((p) => files.delete(p)),
      signedUrl: async (path) => `https://storage/${path}?sig=1`,
    },
    links: {
      codeFor: async (copyId) => {
        for (const [c, id] of codes) if (id === copyId) return c;
        const c = newCode();
        codes.set(c, copyId);
        return c;
      },
      copyOf: async (code) => codes.get(code) ?? null,
    },
    siteUrl: "https://flairbary.in",
    describe: async () => ({
      child: "Aarav, Roll 12",
      subject: "Science",
      date: "10 Jan 2027",
      brand: null,
      file: "x.pdf",
    }),
  };
  w.deps.checked = checked;
  return { files, drive, codes, checked };
}

/** A checked copy with red-pen positions, as families on a plan get it. */
async function withPens(w: Awaited<ReturnType<typeof world>>) {
  w.media.files.set(w.copy.page_paths[0], { bytes: TINY_JPEG, mime: "image/jpeg" });
  await markAndRelease(w);
  const c = w.repo.copies.get(w.copy.id)!;
  c.reading_a = [
    {
      q: "1",
      text: "speed = distance / time",
      illegible: false,
      where: { page: 1, box: [100, 50, 200, 900] },
      lines: [[1, 100, 200]],
    },
    {
      q: "2",
      text: "v = 5\nv = 10",
      illegible: false,
      where: { page: 1, box: [300, 50, 500, 900] },
      lines: [[1, 300, 380], [1, 400, 480]],
    },
  ];
  const m2 = c.result!.marks.find((m) => m.q === "2")!;
  m2.pen = [{ line: 2, note: "Unit missing" }];
  m2.explain = { wrote: "v = 10", expected: "v = 10 m/s", why: "No unit.", next: "Write the unit." };
  c.result!.pen_lang = "en";
}

Deno.test("pen-checked copy: made with the report, kept in storage until Drive is on, one short link per copy", async () => {
  const w = await world();
  const cw = checkedWorld(w);
  await withPens(w);
  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  await w.repo.updateContact(w.pc.id, { last_inbound_at: new Date("2027-01-10T08:00:00Z").toISOString() });
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  const msg = w.sent.find((m) => m.to === "91P")!;
  const code = [...cw.codes.keys()][0];
  assert(msg.kind === "text" && msg.body.includes(`https://flairbary.in/c/${code}`), msg.body);
  assert(cw.files.has(`checked/${w.copy.id}.pdf`)); // Drive not connected: kept in storage
  const c = w.repo.copies.get(w.copy.id)!;
  assert(c.checked_at && c.checked_for && !c.checked_taste);
  // The PDF: the copy page, "where marks were lost", the summary.
  assertEquals((await PDFDocument.load(cw.files.get(`checked/${w.copy.id}.pdf`)!)).getPageCount(), 3);
  // Same marks: not drawn again; the link stays the same.
  const at = c.checked_at;
  assert(await ensureChecked(w.copy.id, cw.checked));
  assertEquals(w.repo.copies.get(w.copy.id)!.checked_at, at);
  assertEquals(await checkedLink(w.copy.id, cw.checked), `https://flairbary.in/c/${code}`);
  assertEquals(await resolveCode(code, cw.checked), {
    url: `https://storage/checked/${w.copy.id}.pdf?sig=1`,
    name: "x.pdf",
  });
  assertEquals(await resolveCode("nope", cw.checked), null);
  assertEquals(await resolveCode("abcdefghjk", cw.checked), null); // well formed, unknown
});

Deno.test("pen-checked copy: redrawn when marks change; moved into Drive once it is connected", async () => {
  const w = await world();
  const cw = checkedWorld(w);
  await withPens(w);
  assert(await ensureChecked(w.copy.id, cw.checked));
  const c = w.repo.copies.get(w.copy.id)!;
  const first = c.checked_for;
  c.result!.marks[0].awarded = 0; // a teacher's correction
  c.result!.total = 1;
  assert(await ensureChecked(w.copy.id, cw.checked));
  assert(w.repo.copies.get(w.copy.id)!.checked_for !== first);
  // Drive connected: drawn again into Drive, and the storage copy goes.
  const cw2 = checkedWorld(w, true);
  cw2.files.set(`checked/${w.copy.id}.pdf`, new Uint8Array([1]));
  assert(await ensureChecked(w.copy.id, cw2.checked));
  const after = w.repo.copies.get(w.copy.id)!;
  assertEquals([after.drive_file_id, after.checked_path, cw2.files.size], ["drv1", null, 0]);
  assertEquals(await resolveCode(await cw2.checked.links.codeFor(w.copy.id), cw2.checked), {
    drive: "drv1",
    name: "x.pdf",
  });
});

Deno.test("free taste: a parent without a plan gets the pen-checked copy once, with the first full report", async () => {
  const w = await world();
  const cw = checkedWorld(w);
  await withPens(w);
  await w.repo.updateContact(w.pc.id, { last_inbound_at: new Date("2027-01-10T08:00:00Z").toISOString() });
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps); // the evening job is queued
  await deliverDelayed(w);
  assert(w.sent[0].body.includes("/c/"));
  assert(w.repo.copies.get(w.copy.id)!.checked_taste); // kept 7 days
  // The next report is the free summary, without a link.
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  await deliverDelayed(w);
  assertEquals(w.sent[0].kind, "buttons");
  assert(!w.sent[0].body.includes("/c/"));
  void cw;
});

Deno.test("outside the 24 hours: the report template with the copy's link and a Full report button", async () => {
  const w = await world();
  const cw = checkedWorld(w);
  await withPens(w);
  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  w.deps.templates = { report: "copy_checked" };
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps); // never wrote to us: no 24-hour window
  const m = w.sent.find((x) => x.to === "91P")!;
  const code = [...cw.codes.keys()][0];
  assert(m.kind === "template");
  if (m.kind !== "template") return;
  assertEquals([m.name, m.params], ["copy_checked", ["Aarav", "विज्ञान", "2", "3"]]);
  assertEquals(m.buttons, [{ type: "url", param: code }, { type: "quick_reply", payload: `report:${w.copy.id}` }]);
  assertEquals(w.voices, []);
  // "Full report": the report and voice note now, as free-form messages.
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id, parent_id: w.parent.id, full: true }, w.deps);
  assert(w.sent[0].kind === "text" && w.sent[0].body.startsWith("FULL REPORT 2/3"));
  assertEquals(w.voices, ["91P"]);
});

Deno.test("morning reminder: one message per teacher with a Send button for each waiting test", async () => {
  const w = await world();
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  await w.repo.updateContact(w.teacher.contact_id, { last_inbound_at: "2027-01-10T02:00:00Z" });
  const sent: OutMsg[] = [];
  const rows = [{ paper_id: w.copy.paper_id!, teacher_id: w.teacher.id, copies: 1, oldest: "2027-01-09T12:00:00Z" }];
  assertEquals(
    await remindHeld(rows, {
      repo: w.repo,
      send: async (m) => void sent.push(m),
      now: new Date("2027-01-10T03:01:00Z"),
    }),
    1,
  );
  assert(sent[0].kind === "buttons" && sent[0].buttons[0].id === `release:${w.copy.paper_id}`);
  // Checked only last night: no reminder yet.
  rows[0].oldest = "2027-01-09T22:00:00Z";
  assertEquals(
    await remindHeld(rows, { repo: w.repo, send: async () => {}, now: new Date("2027-01-10T03:01:00Z") }),
    0,
  );
});
