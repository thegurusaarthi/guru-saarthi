import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import { type JobDeps, runJob } from "../supabase/functions/_shared/jobs.ts";
import type { OutMsg } from "../supabase/functions/_shared/types.ts";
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
    throw new Error(`unexpected AI call: ${req.system.slice(0, 60)}`);
  }
}

async function world() {
  const repo = new MemoryRepo();
  const media = new MemoryMedia();
  const ai = new FakeAI();
  const sent: OutMsg[] = [];
  const voices: string[] = [];
  const subs = new Map<
    string,
    {
      id: string;
      parent_id: string;
      student_id: string;
      plan: string;
      amount_paise: number;
      status: string;
      provider_ref: string | null;
      end?: Date;
    }
  >();
  const commissions: { teacherId: string; amount: number }[] = [];
  const deps: JobDeps = {
    repo,
    media,
    ai,
    sender: {
      send: async (m) => void sent.push(m),
      sendVoice: async (to) => void voices.push(to),
    },
    tts: async () => new Uint8Array([9]),
    payments: {
      createLink: async (o) => ({ id: `link-${o.reference}`, url: `https://pay/${o.reference}` }),
      isPaid: async () => true,
    },
    ops: {
      createSubscription: async (s) => {
        const id = `sub${subs.size + 1}`;
        subs.set(id, { id, ...s, status: "pending", provider_ref: null });
        return id;
      },
      attachPaymentLink: async (id, link) => void (subs.get(id)!.provider_ref = link),
      getSubscription: async (id) => subs.get(id) ?? null,
      activateSubscription: async (id, end) => {
        const s = subs.get(id)!;
        s.status = "active";
        s.end = end;
        repo.activeSubs.add(`${s.parent_id}:${s.student_id}`);
      },
      addCommission: async (teacherId, _sub, amount) => void commissions.push({ teacherId, amount }),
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
  return { repo, media, ai, sent, voices, deps, teacher, student, parent, copy, pc, subs, commissions };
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

Deno.test("send_report: preview for free parents, full report and voice for subscribers", async () => {
  const w = await world();
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent.length, 1);
  assertEquals(w.sent[0].kind, "buttons");
  assertEquals(w.sent[0].body, "PREVIEW 2/3");
  const writeCall = w.ai.calls.find((c) => c.system.includes("reports"))!;
  assert(writeCall.prompt.includes("Marathi"));

  w.repo.activeSubs.add(`${w.parent.id}:${w.student.id}`);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent[0].body, "FULL REPORT 2/3");
  assertEquals(w.voices, ["91P"]);
});

Deno.test("reports skip parents who did not choose that subject", async () => {
  const w = await world();
  w.repo.links[0].subjects = ["maths"];
  await runJob("mark_copy", { copy_id: w.copy.id }, w.deps);
  w.sent.length = 0;
  await runJob("send_report", { copy_id: w.copy.id }, w.deps);
  assertEquals(w.sent.length, 0);
});

Deno.test("plans and payment: link sent, payment confirmed, 30% commission booked", async () => {
  const w = await world();
  await runJob("send_plans", { contact_id: w.pc.id, parent_id: w.parent.id }, w.deps);
  assert(w.sent.at(-1)!.body.includes("https://pay/sub1"));
  assert(w.sent.at(-1)!.body.includes("₹129")); // 3 subjects chosen
  await runJob("payment_paid", { subscription_id: "sub1" }, w.deps);
  assertEquals(w.subs.get("sub1")!.status, "active");
  assertEquals(w.commissions, [{ teacherId: w.teacher.id, amount: 3870 }]);
  assert(await w.repo.hasActiveSubscription(w.parent.id, w.student.id));
});

Deno.test("learn_from_fix adds a teacher marking rule", async () => {
  const w = await world();
  await runJob("learn_from_fix", { teacher_id: w.teacher.id, reason: "units missing", ai_mark: 2, mark: 1.5 }, w.deps);
  assertEquals(w.repo.teachers.get(w.teacher.id)!.rules, ["Deduct half a mark for missing units"]);
});
