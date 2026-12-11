import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import { type JobDeps, runJob, type SubscriptionRow } from "../supabase/functions/_shared/jobs.ts";
import { type OutMsg, SUBJECTS } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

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
        });
        return id;
      },
      attachPaymentLink: async (id, link) => void (subs.get(id)!.provider_ref = link),
      getSubscription: async (id) => subs.get(id) ?? null,
      activateSubscription: async (id, end, at) => {
        const x = subs.get(id)!;
        x.status = "active";
        x.end = end;
        x.activated_at = at.toISOString();
        if (x.parent_id) repo.activeSubs.add(`${x.parent_id}:${x.student_id}`);
      },
      parentHasPaid: async (pid) => [...subs.values()].some((x) => x.parent_id === pid && x.activated_at),
      addCommission: async (c) => void commissions.push(c),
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
      deleteParentData: async () => {},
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
  const student = await repo.upsertStudent(teacher.id, "12", { display_name: "Aarav", standard: 9, board: "STATE" });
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

Deno.test("mark_copy marks, tells the teacher and queues the parent report", async () => {
  const w = await world();
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  const copy = w.repo.copies.get(w.copy.id)!;
  assertEquals(copy.status, "done");
  assertEquals(copy.total, 2);
  assertEquals(copy.max_total, 3);
  assert(w.sent.some((m) => m.to === "91T" && m.body.includes("2/3")));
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

Deno.test("send_report: first full report free, then preview, full report and voice for subscribers", async () => {
  const w = await world();
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assert(w.sent[0].body.startsWith("FULL REPORT 2/3"));
  assert(w.sent[0].body.includes("plans")); // free-report note
  assertEquals(w.voices, ["91P"]);
  assert(w.repo.links[0].free_report_used);
  const writeCall = w.ai.calls.find((c) => c.system.includes("reports"))!;
  assert(writeCall.prompt.includes("Marathi"));

  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent.length, 1);
  assertEquals(w.sent[0].kind, "buttons");
  assertEquals(w.sent[0].body, "PREVIEW 2/3");

  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent[0].body, "FULL REPORT 2/3");
  assertEquals(w.voices, ["91P", "91P"]);
});

Deno.test("reports skip parents who did not choose that subject", async () => {
  const w = await world();
  w.repo.links[0].subjects = ["maths"];
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent.length, 0);
});

Deno.test("plans and payment: menu, link, payment confirmed, 30% tuition commission booked", async () => {
  const w = await world();
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id }, w.deps);
  const menu = w.sent.at(-1)!;
  assertEquals(menu.kind, "buttons");
  assert(menu.kind === "buttons" && menu.buttons.map((b) => b.id).join() === "plan:s_four,plan:s_yearly");
  assert(menu.body.includes("₹149") && menu.body.includes("₹1,499"));
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id, plan: "s_four" }, w.deps);
  assert(w.sent.at(-1)!.body.includes("https://pay/sub1?amt=14900"));
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  assertEquals(w.subs.get("sub1")!.status, "active");
  assertEquals(w.commissions.map((c) => [c.teacher_id, c.amount_paise]), [[w.teacher.id, 4470]]);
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
    const st = await w.repo.upsertStudent(w.teacher.id, `${30 + i}`, {});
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

  // The referrer buys ₹149: ₹300 credit covers it fully, no payment link, no commission.
  const before = w.commissions.length;
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: referrer.id, plan: "s_four" }, w.deps);
  assertEquals(w.subs.get("sub11")!.status, "active");
  assertEquals(w.accounts.creditRows[0].remaining_paise, 15100);
  assertEquals(w.commissions.length, before);
});

Deno.test("a refunded referral does not count", async () => {
  const w = await world();
  const c = await w.repo.getOrCreateContact("930");
  const p = await w.repo.getOrCreateParent(c.id);
  const st = await w.repo.upsertStudent(w.teacher.id, "40", {});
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
  assertEquals(w.commissions.map((c) => [c.institution_id, c.amount_paise]), [[inst.id, 5970]]);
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
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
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
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  const second = await w.repo.createCopy({
    uploaded_by: w.teacher.contact_id,
    source: "teacher",
    paper_id: w.copy.paper_id,
    student_id: w.student.id,
    page_paths: w.copy.page_paths,
  });
  await runJob("mark_copy", { copy_id: second.id }, w.deps);
  await runJob("send_report", { copy_id: second.id }, w.deps);
  const call = w.ai.calls.findLast((c) => c.system.includes("reports"))!;
  assert(call.prompt.includes("Earlier checked tests"));
});

Deno.test("learn_from_fix adds a teacher marking rule", async () => {
  const w = await world();
  await runJob("learn_from_fix", { teacher_id: w.teacher.id, reason: "units missing", ai_mark: 2, mark: 1.5 }, w.deps);
  assertEquals(w.repo.teachers.get(w.teacher.id)!.rules, ["Deduct half a mark for missing units"]);
});
