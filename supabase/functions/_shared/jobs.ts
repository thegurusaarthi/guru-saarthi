// Background jobs run by the worker function. Each job is small enough to finish well inside
// the Edge Function time limit; long work is split across jobs.

import type { AIProvider, ImagePart } from "./ai.ts";
import { t } from "./i18n.ts";
import { draftScheme, runPipeline } from "./marking.ts";
import { type PaymentGateway, PLANS } from "./payments.ts";
import type { MediaStore, Repo } from "./repo.ts";
import { teacherSummary, writeReport } from "./report.ts";
import type { Lang, OutMsg, SchemeItem } from "./types.ts";

export interface Sender {
  send(msg: OutMsg): Promise<void>;
  sendVoice(to: string, ogg: Uint8Array): Promise<void>;
}

export interface JobDeps {
  repo: Repo;
  media: MediaStore;
  ai: AIProvider;
  sender: Sender;
  tts?: (text: string, lang: Lang) => Promise<Uint8Array>;
  payments?: PaymentGateway;
  /** Extra DB operations the Repo interface does not cover. */
  ops: {
    createSubscription(
      s: { parent_id: string; student_id: string; plan: string; amount_paise: number },
    ): Promise<string>;
    attachPaymentLink(subscriptionId: string, linkId: string): Promise<void>;
    getSubscription(id: string): Promise<
      {
        id: string;
        parent_id: string;
        student_id: string;
        plan: string;
        amount_paise: number;
        status: string;
        provider_ref: string | null;
      } | null
    >;
    activateSubscription(id: string, periodEnd: Date): Promise<void>;
    addCommission(teacherId: string, subscriptionId: string, amountPaise: number, month: string): Promise<void>;
    deleteParentData(contactId: string): Promise<void>;
    cancelSubscriptions(parentId: string): Promise<void>;
  };
  now?: () => Date;
}

const MAX_SCHEME_WAITS = 10;

async function loadPages(media: MediaStore, paths: string[]): Promise<ImagePart[]> {
  return await Promise.all(paths.map((p) => media.read(p)));
}

async function waOf(repo: Repo, contactId: string): Promise<{ wa: string; lang: Lang; name: string | null }> {
  const c = await repo.getContact(contactId);
  if (!c) throw new Error(`contact ${contactId} missing`);
  return { wa: c.wa_id, lang: c.ui_lang, name: c.name };
}

export async function runJob(kind: string, payload: Record<string, unknown>, deps: JobDeps): Promise<void> {
  switch (kind) {
    case "draft_scheme":
      return await jobDraftScheme(payload.paper_id as string, deps);
    case "mark_copy":
      return await jobMarkCopy(payload.copy_id as string, Number(payload.waits ?? 0), deps);
    case "send_report":
      return await jobSendReport(payload.copy_id as string, deps);
    case "send_plans":
      return await jobSendPlans(payload.contact_id as string, payload.parent_id as string, deps);
    case "payment_paid":
      return await jobPaymentPaid(payload.subscription_id as string, deps);
    case "learn_from_fix":
      return await jobLearnFromFix(payload, deps);
    case "cancel_request":
      return await deps.ops.cancelSubscriptions(payload.parent_id as string);
    case "delete_request":
      return await deps.ops.deleteParentData(payload.contact_id as string);
    default:
      throw new Error(`unknown job ${kind}`);
  }
}

// ---------- scheme ----------

async function jobDraftScheme(paperId: string, deps: JobDeps) {
  const { repo, media, ai, sender } = deps;
  const paper = await repo.getPaper(paperId);
  if (!paper) return;
  const drafted = await draftScheme(
    ai,
    await loadPages(media, paper.question_image_paths),
    await loadPages(media, paper.key_image_paths),
  );
  await repo.updatePaper(paperId, {
    scheme: drafted.items,
    board: drafted.board,
    standard: drafted.standard,
    subject: drafted.subject,
  });
  const teacher = await repo.getTeacher(paper.teacher_id);
  if (!teacher) return;
  const { wa } = await waOf(repo, teacher.contact_id);
  const total = drafted.items.reduce((s, i) => s + i.max, 0);
  const lines = drafted.items.slice(0, 25).map((i) =>
    `${i.q} (${i.max}) ${i.type}: ${i.points.join("; ").slice(0, 90)}`
  );
  await sender.send({
    kind: "buttons",
    to: wa,
    body: `${drafted.title || "Paper"} · ${drafted.board ?? ""} Std ${drafted.standard ?? ""} ${
      drafted.subject ?? ""
    } · ${total} marks\n\n${lines.join("\n")}`.slice(0, 1000),
    buttons: [{ id: `scheme_ok:${paperId}`, title: "Approve ✅" }],
  });
}

// ---------- marking ----------

async function jobMarkCopy(copyId: string, waits: number, deps: JobDeps) {
  const { repo, media, ai, sender } = deps;
  const copy = await repo.getCopy(copyId);
  if (!copy) return;
  const uploader = await waOf(repo, copy.uploaded_by);
  const pages = await loadPages(media, copy.page_paths);
  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const student = copy.student_id ? await repo.getStudentById(copy.student_id) : null;
  const teacher = student ? await repo.getTeacher(student.teacher_id) : null;

  let scheme: SchemeItem[] | null = paper?.scheme ?? null;
  let board = paper?.board ?? student?.board ?? null;
  let standard = paper?.standard ?? student?.standard ?? null;
  let subject = paper?.subject ?? copy.subject ?? null;

  if (!scheme && paper) {
    // The scheme is still being drafted; try again shortly.
    if (waits >= MAX_SCHEME_WAITS) throw new Error("marking scheme not ready");
    await repo.enqueue("mark_copy", { copy_id: copyId, waits: waits + 1 }, 30);
    return;
  }
  if (!scheme) {
    // Parent upload of a school test: question and answers are usually on the same sheets.
    const drafted = await draftScheme(ai, pages, []);
    scheme = drafted.items;
    board = board ?? drafted.board;
    standard = standard ?? drafted.standard;
    subject = subject ?? drafted.subject;
  }

  await repo.updateCopy(copyId, { status: "marking" });
  const out = await runPipeline(ai, {
    pages,
    board,
    standard,
    subject,
    scheme,
    handwritingNotes: student?.handwriting_notes ?? [],
    teacherRules: teacher?.rules ?? [],
    findMemory: (item) =>
      repo.findSimilarCorrections(
        { board, standard, subject, question_type: item.type, question_text: item.question ?? "" },
        3,
      ),
  });

  if (out.status === "photo_rejected") {
    await repo.updateCopy(copyId, { status: "photo_rejected" });
    await sender.send({
      kind: "text",
      to: uploader.wa,
      body: t(uploader.lang, "photo_retake", { issues: out.issues.join(", ") }),
    });
    return;
  }

  await repo.updateCopy(copyId, {
    status: out.status,
    reading_a: out.readingA,
    reading_b: out.readingB,
    disagreements: out.agreement.filter((a) => !a.agree).map((a) => a.q),
    result: out.result,
    total: out.result.total,
    max_total: out.result.max_total,
  });

  if (copy.source === "teacher" && student) {
    await sender.send({ kind: "text", to: uploader.wa, body: teacherSummary(student.roll_no, out.result) });
  }
  // Teacher-uploaded copies wait for confirmation of flagged answers; parent uploads go straight out,
  // with flagged answers marked as uncertain in the report.
  if (out.status === "done" || copy.source === "parent") await repo.enqueue("send_report", { copy_id: copyId });
}

// ---------- reports ----------

async function jobSendReport(copyId: string, deps: JobDeps) {
  const { repo, ai, sender } = deps;
  const copy = await repo.getCopy(copyId);
  if (!copy?.result || !copy.student_id) return;
  const student = await repo.getStudentById(copy.student_id);
  if (!student) return;
  const teacher = await repo.getTeacher(student.teacher_id);
  const teacherName = teacher ? (await repo.getContact(teacher.contact_id))?.name ?? null : null;
  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const subject = paper?.subject ?? copy.subject ?? null;

  for (const p of await repo.getParentsOfStudent(student.id)) {
    if (subject && p.subjects.length && !p.subjects.includes(subject)) continue;
    const report = await writeReport(ai, {
      lang: p.parent.report_lang,
      childName: student.display_name,
      standard: student.standard,
      subject,
      teacherName,
      result: copy.result,
    }, p.parent.voice_lang);
    if (p.subscribed) {
      await sender.send({ kind: "text", to: p.wa_id, body: report.full });
      if (deps.tts && report.voice_script) {
        try {
          await sender.sendVoice(p.wa_id, await deps.tts(report.voice_script, p.parent.voice_lang));
        } catch (e) {
          console.error("voice note failed", e);
        }
      }
    } else {
      await sender.send({
        kind: "buttons",
        to: p.wa_id,
        body: report.preview,
        buttons: [{ id: "plans", title: "Full report 🔓" }],
      });
    }
  }
}

// ---------- payments ----------

async function jobSendPlans(contactId: string, parentId: string, deps: JobDeps) {
  const { repo, sender, payments, ops } = deps;
  const { wa, lang } = await waOf(repo, contactId);
  const links = await repo.getParentLinks(parentId);
  const link = links[0];
  if (!link || !payments) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "invalid") });
    return;
  }
  const plan = link.subjects.length >= 8 ? PLANS.all_subjects : PLANS.three_subjects;
  const subId = await ops.createSubscription({
    parent_id: parentId,
    student_id: link.student.id,
    plan: plan.code,
    amount_paise: plan.amount_paise,
  });
  const created = await payments.createLink({
    plan,
    reference: subId,
    description: `Guru Saarthi ${
      plan.code === "all_subjects" ? "all subjects" : "3 subjects"
    } – Roll ${link.student.roll_no}`,
    phone: wa,
  });
  await ops.attachPaymentLink(subId, created.id);
  await sender.send({ kind: "text", to: wa, body: `₹${plan.amount_paise / 100}/month 👉 ${created.url}` });
}

async function jobPaymentPaid(subscriptionId: string, deps: JobDeps) {
  const { repo, ops, payments, sender } = deps;
  const sub = await ops.getSubscription(subscriptionId);
  if (!sub || sub.status === "active" || !sub.provider_ref || !payments) return;
  // Never trust the webhook body alone: confirm with Zoho.
  if (!(await payments.isPaid(sub.provider_ref))) return;
  const now = (deps.now ?? (() => new Date()))();
  const months = sub.plan === "yearly" ? 12 : 1;
  const end = new Date(now);
  end.setMonth(end.getMonth() + months);
  await ops.activateSubscription(sub.id, end);
  const student = await repo.getStudentById(sub.student_id);
  if (student) {
    await ops.addCommission(
      student.teacher_id,
      sub.id,
      Math.round(sub.amount_paise * 0.3),
      now.toISOString().slice(0, 7) + "-01",
    );
  }
  const parent = (await repo.getParentsOfStudent(sub.student_id)).find((p) => p.parent.id === sub.parent_id);
  if (parent) await sender.send({ kind: "text", to: parent.wa_id, body: "✅ Payment received. Full reports are on!" });
}

// ---------- learning ----------

async function jobLearnFromFix(payload: Record<string, unknown>, deps: JobDeps) {
  const reason = String(payload.reason ?? "").trim();
  if (!reason) return;
  const teacher = await deps.repo.getTeacher(payload.teacher_id as string);
  if (!teacher) return;
  const res = await deps.ai.json<{ rule: string | null }>({
    role: "write",
    system: "You turn a teacher's marking correction into one short, general marking preference.",
    prompt:
      `The AI gave ${payload.ai_mark} marks; the teacher changed it to ${payload.mark}. Teacher's reason: "${reason}". Existing preferences: ${
        JSON.stringify(teacher.rules)
      }. If this adds a new general preference, return {"rule": "<under 15 words>"}; if it is already covered or is a one-off, return {"rule": null}.`,
  });
  if (!res.rule) return;
  await deps.repo.updateTeacher(teacher.id, { rules: [...teacher.rules, res.rule].slice(-20) });
}
