// Background jobs run by the worker function. Each job is small enough to finish well inside
// the Edge Function time limit; long work is split across jobs.

import { seatState, type StaffStore, subjectAllowed } from "./staff.ts";
import type { Accounts } from "./accounts.ts";
import { type AIProvider, type AIRequest, type ImagePart, RecordingAI } from "./ai.ts";
import type { BatchClient } from "./batch.ts";
import { institutionNumbers, institutionSuggestions, sheetNumbers, sheetText, teacherSuggestions } from "./analysis.ts";
import { answerQuestion } from "./assistant.ts";
import {
  addMonths,
  addonCharge,
  applyCredits,
  commissionFor,
  type CommissionSource,
  CREDIT_VALID_MONTHS,
  dayIST,
  isPlanCode,
  MINUTES_SAVED_PER_COPY,
  parentPlans,
  PLANS,
  REFERRAL_BONUS_PAISE,
  referralBonusesDue,
  REFUND_WINDOW_DAYS,
  teacherAllowance,
  teacherIsPro,
  TESTS_ADDON,
  TEXT_REPLIES_PER_DAY,
  VOICE_REPLIES_PER_DAY,
} from "./billing.ts";
import { subjectName, t } from "./i18n.ts";
import { draftScheme, markCopy, readCopy, runPipeline } from "./marking.ts";
import { compareReadings } from "./compare.ts";
import { expandDocs } from "./doc_pages.ts";
import { type CheckedDeps, checkedLink, ensureChecked, hasPens } from "./checked_store.ts";
import type { PaymentGateway } from "./payments.ts";
import type { MediaStore, Repo } from "./repo.ts";
import { writeReport } from "./report.ts";
import { dashLink, noteCopyChecked, sendDigest } from "./teacher_notice.ts";
import { type Lang, type OutMsg, type SchemeItem, SUBJECTS } from "./types.ts";
import type { PlanCode, TeacherAddon } from "./billing.ts";
import type { ScanStore } from "./scan_api.ts";
import { jobScanSort } from "./scan_jobs.ts";
import type { PracticeStore } from "./practice.ts";
import {
  jobMiniTestMake,
  jobNightlyFanout,
  jobNightlyParent,
  jobPracticeCheck,
  miniTestScheme,
  recordCopyTopics,
  recordMiniTestAnswers,
} from "./practice_jobs.ts";

export interface Sender {
  send(msg: OutMsg): Promise<void>;
  sendVoice(to: string, ogg: Uint8Array): Promise<void>;
  /** Image with a caption (used for reports with the class logo). */
  sendImage?(to: string, image: ImagePart, caption: string): Promise<void>;
}

export interface SubscriptionRow {
  id: string;
  parent_id: string | null;
  student_id: string | null;
  teacher_id: string | null;
  plan: string;
  amount_paise: number;
  status: string;
  provider_ref: string | null;
  referrer_parent_id: string | null;
  credit_used_paise: number;
  activated_at: string | null;
  refunded_at: string | null;
  current_period_end: string | null;
  period_start: string | null;
  main_subscription_id: string | null;
}

export interface JobDeps {
  repo: Repo;
  /** Staff access for schools and colleges (₹49 a year, 2 subjects). */
  staff?: StaffStore;
  accounts: Accounts;
  media: MediaStore;
  ai: AIProvider;
  sender: Sender;
  tts?: (text: string, lang: Lang) => Promise<Uint8Array>;
  payments?: PaymentGateway;
  /** Gemini batch mode for copies of students without a plan; when absent they are checked straight away. */
  batch?: BatchClient;
  /** Weekly email with the dashboard link (Brevo); optional. */
  email?: (to: string, subject: string, html: string) => Promise<void>;
  /** Links in emails: website and Supabase functions base. */
  siteUrl?: string;
  /** A link to a page of the person's dashboard, e.g. "/check/<copy id>" (teacher_notice.ts). */
  siteLink?: (contactId: string, route: string) => Promise<string>;
  apiBase?: string;
  /** Business WhatsApp number, for class join links in messages. */
  businessNumber?: string;
  /** Flairbary Scan sessions. */
  scans?: ScanStore;
  /** Value between tests: taught topics, the 9 pm practice, mini-tests (practice.ts). */
  practice?: PracticeStore;
  /** Approved WhatsApp template names for the 9 pm message (free text is used until they exist). */
  templates?: { nightly?: string; nightlySunday?: string; report?: string; held?: string };
  /** Pen-checked copies: making, keeping and short links (checked_store.ts). */
  checked?: CheckedDeps;
  /** GST rate taken out before commission (0 while not GST-registered). */
  gstRate?: number;
  /** Extra DB operations the Repo interface does not cover. */
  ops: {
    createSubscription(s: {
      parent_id?: string | null;
      student_id?: string | null;
      teacher_id?: string | null;
      plan: string;
      amount_paise: number;
      track: string;
      referrer_parent_id?: string | null;
      credit_used_paise?: number;
      main_subscription_id?: string | null;
    }): Promise<string>;
    /** The parent's active plan for exactly this student record. */
    findActiveSub(parentId: string, studentId: string): Promise<SubscriptionRow | null>;
    /** Did this student record ever have a half-price add-on (so renewals offer it again)? */
    hadAddon(parentId: string, studentId: string): Promise<boolean>;
    attachPaymentLink(subscriptionId: string, linkId: string): Promise<void>;
    getSubscription(id: string): Promise<SubscriptionRow | null>;
    activateSubscription(id: string, periodEnd: Date, activatedAt: Date): Promise<void>;
    /** Has this parent ever had a plan activated (referrals count only a parent's first plan). */
    parentHasPaid(parentId: string): Promise<boolean>;
    addCommission(c: {
      teacher_id?: string | null;
      institution_id?: string | null;
      division_id?: string | null;
      subscription_id: string;
      amount_paise: number;
      month: string;
      note: string;
    }): Promise<void>;
    setTeacherPro(teacherId: string, until: Date): Promise<void>;
    setPaperMaker(teacherId: string, until: Date): Promise<void>;
    setLessonPlanner(teacherId: string, until: Date): Promise<void>;
    markReferralQualified(subscriptionId: string, at: Date): Promise<void>;
    /** Deletes the person's profile (profile_delete.ts); `blocked` says why it couldn't. */
    deleteProfile(contactId: string): Promise<{ deleted: boolean; blocked: string | null }>;
    /** A free add-on given from the Admin page, for the message telling them about it. */
    grantNotice?(grantId: string): Promise<GrantNotice | null>;
    cancelSubscriptions(parentId: string): Promise<void>;
  };
  now?: () => Date;
}

const MAX_SCHEME_WAITS = 10;
const rupees = (paise: number) => (paise / 100).toLocaleString("en-IN");

async function loadPages(media: MediaStore, paths: string[]): Promise<ImagePart[]> {
  // Word files (question papers and keys) are opened into their text and pictures.
  return expandDocs(await Promise.all(paths.map((p) => media.read(p))));
}

async function waOf(repo: Repo, contactId: string): Promise<{ wa: string; lang: Lang; name: string | null }> {
  const c = await repo.getContact(contactId);
  if (!c) throw new Error(`contact ${contactId} missing`);
  return { wa: c.wa_id, lang: c.ui_lang, name: c.name };
}

function nowOf(deps: JobDeps): Date {
  return (deps.now ?? (() => new Date()))();
}

export async function runJob(kind: string, payload: Record<string, unknown>, deps: JobDeps): Promise<void> {
  switch (kind) {
    // A message an admin typed in the Admin page (Jobs, copies and messages). WhatsApp delivers free text only within
    // 24 hours of the person's last message; outside that the job fails and shows in the Admin page.
    case "admin_message": {
      const { wa } = await waOf(deps.repo, String(payload.contact_id));
      await deps.sender.send({ kind: "text", to: wa, body: String(payload.text ?? "").slice(0, 4000) });
      return;
    }
    case "draft_scheme": {
      // A safety net queued by "Check a test": read the paper only if nobody asked for it since.
      if (payload.if_missing && (await deps.repo.getPaper(payload.paper_id as string))?.scheme?.length) return;
      return await jobDraftScheme(payload.paper_id as string, deps, Boolean(payload.force));
    }
    // One message to the teacher about a test's checked copies (teacher_notice.ts).
    case "teacher_digest":
      return await sendDigest(payload.paper_id as string, deps);
    case "mark_copy":
      return await jobMarkCopy(payload.copy_id as string, Number(payload.waits ?? 0), deps, {
        fromBatch: Boolean(payload.from_batch),
        instant: Boolean(payload.instant),
      });
    case "remark_copy":
      return await jobRemarkCopy(payload.copy_id as string, deps);
    case "batch_tick":
      return await jobBatchTick(deps);
    case "weekly_digest":
      return await jobWeeklyDigest(deps);
    case "send_report":
      return await jobSendReport(payload.copy_id as string, deps, (payload.parent_id as string | undefined) ?? null, {
        full: Boolean(payload.full),
      });
    case "checked_copy":
      return await jobCheckedCopy(payload.copy_id as string, deps);
    case "send_plans":
      return await jobSendPlans(
        payload.contact_id as string,
        payload.parent_id as string,
        (payload.plan as string | undefined) ?? null,
        deps,
        (payload.student_id as string | undefined) ?? null,
      );
    case "send_teacher_pro":
      return await jobSendTeacherPro(
        payload.teacher_id as string,
        payload.contact_id as string,
        deps,
        (payload.plan as "teacher_pro" | TeacherAddon | undefined) ?? "teacher_pro",
      );
    case "payment_paid":
      return await jobPaymentPaid(payload.subscription_id as string, deps);
    case "referral_check":
      return await jobReferralCheck(payload.subscription_id as string, deps);
    case "assistant_reply":
      return await jobAssistant(payload, deps);
    case "class_sheet":
      return await jobClassSheet(
        payload.paper_id as string,
        payload.teacher_id as string,
        payload.contact_id as string,
        deps,
      );
    case "institution_report":
      return await jobInstitutionReport(payload.institution_id as string, payload.contact_id as string, deps);
    case "monthly_digest":
      return await jobMonthlyDigest(deps);
    case "learn_from_fix":
      return await jobLearnFromFix(payload, deps);
    case "cancel_request":
      return await deps.ops.cancelSubscriptions(payload.parent_id as string);
    case "scan_sort":
      return await jobScanSort(payload.session_id as string, Boolean(payload.final), deps);
    case "delete_request":
      return await jobDeleteProfile(payload.contact_id as string, deps);
    case "grant_notice":
      return await jobGrantNotice(payload.grant_id as string, deps);
    case "nightly_fanout":
      return await jobNightlyFanout(deps);
    case "nightly_parent":
      return await jobNightlyParent(payload, deps);
    case "practice_check":
      return await jobPracticeCheck(payload, deps);
    case "mini_test_make":
      return await jobMiniTestMake(payload, deps);
    default:
      throw new Error(`unknown job ${kind}`);
  }
}

// ---------- deleting a profile, free add-ons ----------

export interface GrantNotice {
  wa_id: string;
  lang: Lang;
  kind: "teacher_pro" | "paper_maker" | "lesson_planner" | "tests_addon" | "plan";
  plan: string | null;
  ends_at: string;
  child: string | null;
}

async function jobDeleteProfile(contactId: string, deps: JobDeps) {
  const c = await deps.repo.getContact(contactId);
  if (!c) return; // already gone
  const r = await deps.ops.deleteProfile(contactId);
  const key = r.deleted
    ? "delete_done"
    : r.blocked === "paid_families"
    ? "delete_blocked_paid"
    : r.blocked === "commissions"
    ? "delete_blocked_commissions"
    : null;
  if (!key) return;
  try {
    await deps.sender.send({ kind: "text", to: c.wa_id, body: t(c.ui_lang, key) });
  } catch (e) {
    console.error("delete message not sent", e); // the profile is deleted (or kept) either way
  }
}

/** "A gift from Flairbary": sent when a free add-on starts. WhatsApp delivers it only within 24 hours of their last
 * message, so a miss is logged, not retried. */
async function jobGrantNotice(grantId: string, deps: JobDeps) {
  const g = await deps.ops.grantNotice?.(grantId);
  if (!g || g.wa_id.startsWith("web:")) return;
  const until = new Date(g.ends_at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const child = g.child ?? t(g.lang, "your_child");
  const what = g.kind === "plan"
    ? t(g.lang, "grant_plan", { plan: planName(g.lang, g.plan), child })
    : g.kind === "tests_addon"
    ? t(g.lang, "grant_tests_addon", { n: TESTS_ADDON.tests, child })
    : t(g.lang, `grant_${g.kind}`);
  try {
    await deps.sender.send({ kind: "text", to: g.wa_id, body: t(g.lang, "grant_notice", { what, until }) });
  } catch (e) {
    console.error("free add-on message not sent", e);
  }
}

const planName = (lang: Lang, code: string | null) =>
  t(lang, code?.endsWith("_four") ? "plan_basic" : code?.endsWith("_yearly") ? "plan_yearly" : "plan_complete");

// ---------- scheme ----------

async function jobDraftScheme(paperId: string, deps: JobDeps, force = false) {
  const { repo, media, ai, sender } = deps;
  const paper = await repo.getPaper(paperId);
  if (!paper) return;
  // Questions and marks the teacher approved (and perhaps changed) are never replaced by a background read. The
  // website's "Read the paper again" clears the approval first; force: the teacher added a key and said "done".
  if (paper.scheme_approved && !force) return;
  const drafted = await draftScheme(
    ai,
    await loadPages(media, paper.question_image_paths),
    await loadPages(media, paper.key_image_paths),
  );
  await repo.updatePaper(paperId, {
    scheme: drafted.items,
    title: drafted.title || null,
    board: drafted.board,
    standard: drafted.standard,
    // A subject chosen when the paper was added (website) stays; otherwise the one read from the paper.
    subject: paper.subject ?? (paper.subject_name ? null : drafted.subject),
  });
  if (!paper.teacher_id) return; // a parent's own paper: no teacher to ask for approval
  const teacher = await repo.getTeacher(paper.teacher_id);
  if (!teacher) return;
  const { wa } = await waOf(repo, teacher.contact_id);
  if (teacher.institution_id && deps.staff) {
    const st = seatState(await deps.staff.seatOf(teacher.id), new Date());
    const subject = paper.subject ?? drafted.subject;
    if (!subjectAllowed(st.subjects, subject, paper.subject_name ?? null)) {
      await sender.send({
        kind: "text",
        to: wa,
        body:
          `This paper looks like ${subject}, which isn't one of your subjects this year (${st.subjects.join(", ")}). ` +
          "Its copies won't be checked. If your subjects are wrong, raise a ticket on flairbary.in (Settings).",
      });
      return;
    }
  }
  // A short summary with a link to the questions and marks on the dashboard, where every one can be changed.
  const { lang } = await waOf(repo, teacher.contact_id);
  const total = Math.round(drafted.items.reduce((s, i) => s + i.max, 0) * 2) / 2;
  const marks = drafted.items.map((i) => `Q${i.q.replace(/^q\.?\s*/i, "")} ${i.max}`).join(" · ");
  const subject = paper.subject_name ??
    ((paper.subject ?? drafted.subject) ? subjectName(lang, (paper.subject ?? drafted.subject)!) : t(lang, "the_test"));
  await sender.send({
    kind: "buttons",
    to: wa,
    body: t(lang, "scheme_read", {
      subject,
      n: drafted.items.length,
      total,
      marks: marks.length > 300 ? `${marks.slice(0, 297)}…` : marks,
      link: await dashLink(deps, teacher.contact_id, `/papers/${paperId}/scheme`),
    }),
    buttons: [{ id: `scheme_ok:${paperId}`, title: t(lang, "btn_approve") }],
  });
}

// ---------- marking ----------

/** Replays the two readings that came back from batch mode; everything else goes to the live model. */
class ReplayAI implements AIProvider {
  constructor(private live: AIProvider, private readings: { A: unknown; B: unknown }) {}
  json<T>(req: AIRequest): Promise<T> {
    if (req.purpose === "photo_check") return Promise.resolve({ pages: [{ readable: true, issues: [] }] } as T);
    if (req.purpose === "read") {
      return Promise.resolve(structuredClone(req.temperature ? this.readings.B : this.readings.A) as T);
    }
    return this.live.json<T>(req);
  }
}

async function jobMarkCopy(
  copyId: string,
  waits: number,
  deps: JobDeps,
  opts: { fromBatch?: boolean; instant?: boolean } = {},
) {
  const { repo, media, sender, accounts } = deps;
  let ai = deps.ai;
  const copy = await repo.getCopy(copyId);
  if (!copy) return;
  const uploader = await waOf(repo, copy.uploaded_by);
  // A parent without a plan gets one full report with the pen-checked copy: that copy is checked straight away,
  // with red-pen positions, instead of in the cheaper batch.
  const taste = copy.priority !== "instant" && Boolean(copy.student_id) && Boolean(deps.checked) &&
    (await tasteDue(copy.student_id!, deps));
  const useBatch = copy.priority === "batch" && Boolean(deps.batch) && !opts.fromBatch && !opts.instant && !taste;
  let pages: ImagePart[] = [];
  if (opts.fromBatch) {
    const items = await accounts.batchItemsForCopy(copyId);
    const a = items.find((i) => i.variant === "A" && i.status === "done");
    const b = items.find((i) => i.variant === "B" && i.status === "done");
    if (!a || !b) {
      // Batch did not deliver both readings: check it the normal way instead.
      return await jobMarkCopy(copyId, waits, deps, { instant: true });
    }
    ai = new ReplayAI(deps.ai, { A: a.response, B: b.response });
  } else {
    pages = await loadPages(media, copy.page_paths);
  }
  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const student = copy.student_id ? await repo.getStudentById(copy.student_id) : null;
  const teacherId = paper?.teacher_id ?? student?.teacher_id ?? null;
  const teacher = teacherId ? await repo.getTeacher(teacherId) : null;

  let scheme: SchemeItem[] | null = paper?.scheme ?? (await miniTestScheme(copy, deps));
  let board = paper?.board ?? student?.board ?? null;
  let standard = paper?.standard ?? student?.standard ?? null;
  let subject = paper?.subject ?? copy.subject ?? null;

  if (!scheme && paper) {
    // The scheme is still being drafted; try again shortly.
    if (waits >= MAX_SCHEME_WAITS) throw new Error("marking scheme not ready");
    await repo.enqueue("mark_copy", { copy_id: copyId, waits: waits + 1 }, 30);
    return;
  }
  // School and college staff: access paid for this year, and the paper in one of their 2 subjects.
  if (paper && teacher?.institution_id && deps.staff) {
    const st = seatState(await deps.staff.seatOf(teacher.id), new Date());
    if (!st.active || !subjectAllowed(st.subjects, paper.subject, paper.subject_name ?? null)) {
      await repo.updateCopy(copyId, { status: "not_allowed" });
      return;
    }
  }
  if (!scheme) {
    // Parent upload of a school test: question and answers are usually on the same sheets.
    const drafted = await draftScheme(ai, pages, []);
    scheme = drafted.items;
    board = board ?? drafted.board;
    standard = standard ?? drafted.standard;
    subject = subject ?? drafted.subject;
  }

  if (useBatch) {
    try {
      // Record the two reading requests, upload the pages once, and queue them for the next batch.
      const rec = new RecordingAI({ answers: [] });
      const ctx = {
        subject,
        questionLabels: scheme.map((x) => x.q),
        handwritingNotes: student?.handwriting_notes ?? [],
      };
      await readCopy(rec, pages, ctx, "A");
      await readCopy(rec, pages, ctx, "B");
      const bodies = await deps.batch!.prepare(rec.requests);
      const model = deps.batch!.model("read");
      await accounts.addBatchItems(copyId, [
        { variant: "A", model, body: bodies[0] },
        { variant: "B", model, body: bodies[1] },
      ]);
      await repo.updateCopy(copyId, { status: "batch_wait" });
      return;
    } catch (e) {
      console.error("batch prepare failed, checking now instead", e);
    }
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
    checkRules: paper?.check_rules ?? teacher?.check_rules ?? null,
    // Families on a plan, parents' own tests, free trials and free tastes: red-pen positions, step marks, kinds of
    // mistakes, and notes for the pen-checked copy.
    rich: copy.priority === "instant" || taste,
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

  if (copy.mini_test_id) {
    await deps.practice?.updateMiniTest(copy.mini_test_id, { status: "marked", copy_id: copyId });
    await recordMiniTestAnswers(copy.mini_test_id, out.result, deps);
  } else await recordCopyTopics(copy, paper, scheme, deps);

  // Class tests: parents get reports only after the teacher has looked at the copies and tapped "Send to parents".
  const classTest = Boolean(paper?.teacher_id) && !copy.mini_test_id;
  if (classTest) await repo.updateCopy(copyId, { report_hold: "teacher" });
  if (deps.checked && (copy.priority === "instant" || taste)) await repo.enqueue("checked_copy", { copy_id: copyId });

  if (classTest && paper) {
    // The teacher hears once per test (not once per copy), with a link to any copy that needs their check.
    await noteCopyChecked(paper.id, deps);
    return;
  }
  // Parents' own tests and mini-tests go straight out, with flagged answers marked as uncertain in the report.
  if (out.status === "done" || copy.source === "parent") await repo.enqueue("send_report", { copy_id: copyId });
}

/** True when a parent of this student has no plan and hasn't had their one full report yet. */
async function tasteDue(studentId: string, deps: JobDeps): Promise<boolean> {
  const parents = await deps.repo.getParentsOfStudent(studentId);
  return !parents.some((p) => p.subscribed) && parents.some((p) => !p.free_report_used);
}

/** Makes the pen-checked PDF ahead of the report, so the teacher can look at it and the report goes quickly. */
async function jobCheckedCopy(copyId: string, deps: JobDeps) {
  if (!deps.checked) return;
  const copy = await deps.repo.getCopy(copyId);
  if (!copy?.student_id || !copy.result) return;
  const parents = await deps.repo.getParentsOfStudent(copy.student_id);
  const planned = parents.some((p) => p.subscribed);
  if (!planned && !parents.some((p) => !p.free_report_used) && !copy.checked_at) return; // nobody would get it
  await ensureChecked(copyId, deps.checked, { taste: !planned });
}

/**
 * Marks a copy again from its stored readings, after the teacher changed the paper's questions, marks or rules for
 * checking. The pages are not read again, so this costs one short marking call.
 */
async function jobRemarkCopy(copyId: string, deps: JobDeps) {
  const { repo, ai } = deps;
  const copy = await repo.getCopy(copyId);
  if (!copy || !copy.reading_a || !copy.paper_id) return;
  const paper = await repo.getPaper(copy.paper_id);
  if (!paper?.scheme) return;
  const student = copy.student_id ? await repo.getStudentById(copy.student_id) : null;
  const teacher = paper.teacher_id ? await repo.getTeacher(paper.teacher_id) : null;
  const result = await markCopy(ai, {
    board: paper.board,
    standard: paper.standard,
    subject: paper.subject,
    scheme: paper.scheme,
    readings: copy.reading_a,
    agreement: compareReadings(copy.reading_a, copy.reading_b ?? copy.reading_a),
    memory: [],
    teacherRules: teacher?.rules ?? [],
    checkRules: paper.check_rules ?? teacher?.check_rules ?? null,
    rich: copy.priority === "instant" || Boolean(copy.reading_a.some((r) => r.where)),
  });
  await repo.updateCopy(copyId, {
    status: result.needs_teacher ? "needs_teacher" : "done",
    result,
    total: result.total,
    max_total: result.max_total,
  });
  // The pen-checked copy shows the new marks.
  if (copy.checked_at && deps.checked) await repo.enqueue("checked_copy", { copy_id: copyId });
  void student;
}

// ---------- reports ----------

/** Name and logo shown on reports: the school or college, or the tuition class on Teacher Pro. */
async function branding(
  studentDivisionId: string | null | undefined,
  teacherId: string | null,
  deps: JobDeps,
): Promise<{ brand: string | null; logo: string | null }> {
  if (studentDivisionId) {
    const d = await deps.accounts.getDivision(studentDivisionId);
    const inst = d ? await deps.accounts.getInstitution(d.institution_id) : null;
    return { brand: inst?.name ?? null, logo: inst?.logo_path ?? null };
  }
  if (!teacherId) return { brand: null, logo: null };
  const teacher = await deps.repo.getTeacher(teacherId);
  if (!teacher) return { brand: null, logo: null };
  const now = nowOf(deps);
  const pro = teacher.plan === "pro" && teacherAllowance(teacher.plan, teacher.plan_until ?? null, now) > 150;
  // A free trial has every Teacher Pro feature, the logo too.
  const trial = Boolean(teacher.trial_until && new Date(teacher.trial_until) > now);
  return { brand: teacher.display_name ?? null, logo: pro || trial ? teacher.logo_path ?? null : null };
}

/** Seconds until 6 pm India time on the next day: when parents without a plan get their report. */
export function nextEveningDelay(now: Date): number {
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  const target = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1, 18, 0) - 5.5 * 3600e3;
  return Math.max(60, Math.round((target - now.getTime()) / 1000));
}

/** Parents on a plan get the report as soon as the copy is checked. Parents without a plan get theirs at
 *  6 pm the next day; if they take a plan in between, the full report goes out at that time. */
async function jobSendReport(
  copyId: string,
  deps: JobDeps,
  onlyParentId: string | null = null,
  opts: { full?: boolean } = {},
) {
  const { repo, ai, sender, accounts } = deps;
  const copy = await repo.getCopy(copyId);
  if (!copy?.result || !copy.student_id) return;
  // A class test waiting for the teacher's "Send to parents".
  if (copy.report_hold) return;
  const student = await repo.getStudentById(copy.student_id);
  if (!student) return;
  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const teacherId = paper?.teacher_id ?? student.teacher_id ?? null;
  const teacher = teacherId ? await repo.getTeacher(teacherId) : null;
  const teacherName = teacher ? (await repo.getContact(teacher.contact_id))?.name ?? null : null;
  const subject = paper?.subject ?? copy.subject ?? null;
  const courseSubject = paper?.subject_name ?? copy.subject_name ?? null;
  const history = await accounts.recentResults(student.id, 6, copy.id);
  const { brand, logo } = await branding(student.division_id, teacherId, deps);
  const logoImage = logo && sender.sendImage ? await deps.media.read(logo).catch(() => null) : null;
  const parents = await repo.getParentsOfStudent(student.id);
  const planned = parents.some((x) => x.subscribed);
  const now = nowOf(deps);
  const child = student.display_name ?? `Roll ${student.roll_no}`;

  for (const p of parents) {
    if (onlyParentId && p.parent.id !== onlyParentId) continue;
    if (!onlyParentId && !p.subscribed) {
      await repo.enqueue("send_report", { copy_id: copyId, parent_id: p.parent.id }, nextEveningDelay(now));
      continue;
    }
    if (student.track === "degree") {
      if (courseSubject && p.course_subjects?.length && !p.course_subjects.includes(courseSubject)) continue;
    } else if (subject && p.subjects.length && !p.subjects.includes(subject)) continue;
    const lang = p.parent.report_lang;
    const subjectLabel = courseSubject ?? (subject ? subjectName(lang, subject) : t(lang, "the_test"));
    const full = opts.full || p.subscribed || !p.free_report_used;
    if (!full) {
      // Free summary from a template: no AI cost.
      const r = copy.result;
      await sender.send({
        kind: "buttons",
        to: p.wa_id,
        body: t(lang, "free_summary", {
          child,
          total: r.total,
          max: r.max_total,
          subject: courseSubject ?? (subject ? subjectName(lang, subject) : "the test"),
          weak: r.weakest_topic ? t(lang, "free_summary_weak", { topic: r.weakest_topic }) : "",
        }),
        buttons: [{ id: "plans", title: t(lang, "btn_full_report") }],
      });
      continue;
    }
    // The pen-checked copy: families on a plan every time, others with their one full report.
    let link: string | null = null;
    if (deps.checked && hasPens(copy)) {
      try {
        if (await ensureChecked(copy.id, deps.checked, { taste: !planned })) {
          link = await checkedLink(copy.id, deps.checked);
        }
      } catch (e) {
        console.error("pen-checked copy failed", copy.id, e);
      }
    }
    // Outside WhatsApp's 24 hours only an approved template reaches the parent: the marks, a button to open the
    // pen-checked copy and a "Full report" button that brings the report (and opens the 24 hours again).
    const last = p.last_inbound_at ? new Date(p.last_inbound_at).getTime() : 0;
    const inWindow = now.getTime() - last < 23.5 * 3600e3;
    if (!inWindow && !opts.full && deps.templates?.report && link) {
      await sender.send({
        kind: "template",
        to: p.wa_id,
        name: deps.templates.report,
        lang: ["en", "mr", "hi"].includes(lang) ? lang : "en",
        params: [child, subjectLabel, marksLabel(copy.result.total), marksLabel(copy.result.max_total)],
        buttons: [{ type: "url", param: link.split("/c/")[1] }, { type: "quick_reply", payload: `report:${copy.id}` }],
        body: "",
      });
      if (!p.subscribed) await repo.updateParentLink(p.parent.id, student.id, { free_report_used: true });
      continue;
    }
    const report = await writeReport(ai, {
      lang,
      childName: student.display_name,
      standard: student.standard,
      standardLabel: student.standard_label ?? null,
      subject,
      subjectName: courseSubject,
      teacherName,
      result: copy.result,
      history,
      brand,
      maxChars: logoImage ? 880 : 1200,
    }, p.parent.voice_lang);
    {
      let body = p.subscribed ? report.full : `${report.full}\n\n${t(lang, "free_report_note")}`;
      if (link) {
        body += `\n\n${
          t(lang, "checked_copy_line", {
            subject: subjectLabel,
            total: marksLabel(copy.result.total),
            max: marksLabel(copy.result.max_total),
            link,
          })
        }`;
      }
      if (logoImage && sender.sendImage && body.length <= 1024) await sender.sendImage(p.wa_id, logoImage, body);
      else await sender.send({ kind: "text", to: p.wa_id, body: brand ? `*${brand}*\n${body}` : body });
      if (deps.tts && report.voice_script) {
        try {
          await sender.sendVoice(p.wa_id, await deps.tts(report.voice_script, p.parent.voice_lang));
        } catch (e) {
          console.error("voice note failed", e);
        }
      }
      if (!p.subscribed) await repo.updateParentLink(p.parent.id, student.id, { free_report_used: true });
    }
  }
}

/** 7.5 → "7½" (marks in messages). */
export function marksLabel(n: number): string {
  const whole = Math.floor(n);
  return n - whole >= 0.5 ? `${whole || ""}½` : String(whole);
}

// ---------- payments ----------

async function jobSendPlans(
  contactId: string,
  parentId: string,
  planCode: string | null,
  deps: JobDeps,
  studentId: string | null = null,
) {
  const { repo, sender, payments, ops, accounts } = deps;
  const { wa, lang } = await waOf(repo, contactId);
  const links = await repo.getParentLinks(parentId);
  if (!links.length || !payments) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "invalid") });
    return;
  }

  // Same child enrolled a second time (tuition + school/college): offer the half-price add-on.
  if (planCode === "addon" || !planCode) {
    const candidates = studentId ? links.filter((l) => l.student.id === studentId) : links;
    for (const l of candidates) {
      if (!l.child_ref) continue;
      if (await ops.findActiveSub(parentId, l.student.id)) continue;
      const main = await ops.findActiveSub(parentId, l.child_ref);
      if (!main || !isPlanCode(main.plan) || PLANS[main.plan].track === "teacher" || !main.current_period_end) continue;
      return await sendAddon(contactId, parentId, l, main, planCode === "addon", deps);
    }
    if (planCode === "addon") {
      await sender.send({ kind: "text", to: wa, body: t(lang, "invalid") });
      return;
    }
  }
  const link = links.find((l) => !l.child_ref) ?? links[0];
  const track = link.student.track ?? "school";
  let chosen: number;
  let total: number;
  if (track === "degree") {
    const d = link.student.division_id ? await accounts.getDivision(link.student.division_id) : null;
    total = d ? (await accounts.courseSubjects(d.institution_id, d.standard_label)).length : 0;
    chosen = link.course_subjects?.length ?? 0;
  } else {
    total = SUBJECTS.length;
    chosen = link.subjects.length;
  }
  const options = parentPlans(track, chosen, total);
  const child = link.student.display_name ?? `roll ${link.student.roll_no}`;

  if (!planCode) {
    await sender.send({
      kind: "buttons",
      to: wa,
      body: t(lang, "plans_menu", {
        child,
        monthly_label: options.monthly.label,
        monthly: rupees(options.monthly.amount_paise),
        yearly_label: options.yearly.label,
        yearly: rupees(options.yearly.amount_paise),
      }),
      buttons: [
        {
          id: `plan:${options.monthly.code}`,
          title: t(lang, "btn_monthly", { amount: rupees(options.monthly.amount_paise) }).slice(0, 20),
        },
        {
          id: `plan:${options.yearly.code}`,
          title: t(lang, "btn_yearly", { amount: rupees(options.yearly.amount_paise) }).slice(0, 20),
        },
      ],
    });
    return;
  }
  if (!isPlanCode(planCode) || PLANS[planCode].track !== track) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "invalid") });
    return;
  }
  const plan = PLANS[planCode];
  const now = nowOf(deps);
  const { charge_paise, uses } = applyCredits(plan.amount_paise, await accounts.credits(parentId), now);
  // Referral rewards count a referred parent's first plan only.
  const referrer = (await ops.parentHasPaid(parentId)) ? null : (link.referred_by_parent ?? null);
  const subId = await ops.createSubscription({
    parent_id: parentId,
    student_id: link.student.id,
    plan: plan.code,
    amount_paise: plan.amount_paise,
    track,
    referrer_parent_id: referrer,
    credit_used_paise: plan.amount_paise - charge_paise,
  });

  if (charge_paise === 0) {
    // Fully paid with referral credit: no payment link, no commission (no money was paid).
    await accounts.useCredits(uses);
    const end = addMonths(now, plan.months);
    await ops.activateSubscription(subId, end, now);
    await sender.send({
      kind: "text",
      to: wa,
      body: t(lang, "paid_by_credit", { label: plan.label, date: end.toISOString().slice(0, 10) }),
    });
    return;
  }
  const created = await payments.createLink({
    plan: { code: plan.code, amount_paise: charge_paise },
    reference: subId,
    description: `Flairbary ${plan.label} – ${child}`,
    phone: wa,
  });
  await ops.attachPaymentLink(subId, created.id);
  const credit = plan.amount_paise - charge_paise;
  await sender.send({
    kind: "text",
    to: wa,
    body: t(lang, "plan_link", { label: plan.label, amount: rupees(charge_paise), url: created.url }) +
      (credit > 0 ? `\n${t(lang, "credit_used", { credit: rupees(credit) })}` : ""),
  });
}

async function sendAddon(
  contactId: string,
  parentId: string,
  link: Awaited<ReturnType<Repo["getParentLinks"]>>[number],
  main: SubscriptionRow,
  buy: boolean,
  deps: JobDeps,
) {
  const { repo, sender, payments, ops, accounts } = deps;
  const { wa, lang } = await waOf(repo, contactId);
  const now = nowOf(deps);
  const end = new Date(main.current_period_end!);
  const start = new Date(main.period_start ?? main.activated_at ?? now.toISOString());
  const { full_paise, charge_paise } = addonCharge(main.plan as PlanCode, start, end, now);
  const child = link.student.display_name ?? `roll ${link.student.roll_no}`;
  const vars = {
    child,
    amount: rupees(charge_paise),
    full: rupees(full_paise),
    date: end.toISOString().slice(0, 10),
  };
  if (!buy) {
    await sender.send({
      kind: "buttons",
      to: wa,
      body: t(lang, "addon_offer", vars),
      buttons: [{ id: `addon:${link.student.id}`, title: t(lang, "btn_addon", vars).slice(0, 20) }],
    });
    return;
  }
  const { charge_paise: toPay, uses } = applyCredits(charge_paise, await accounts.credits(parentId), now);
  const subId = await ops.createSubscription({
    parent_id: parentId,
    student_id: link.student.id,
    plan: "addon",
    amount_paise: charge_paise,
    track: link.student.track ?? "school",
    credit_used_paise: charge_paise - toPay,
    main_subscription_id: main.id,
  });
  if (toPay === 0) {
    await accounts.useCredits(uses);
    await ops.activateSubscription(subId, end, now);
    await sender.send({ kind: "text", to: wa, body: t(lang, "addon_active", vars) });
    return;
  }
  const created = await payments!.createLink({
    plan: { code: "addon", amount_paise: toPay },
    reference: subId,
    description: `Flairbary second class – ${child}`,
    phone: wa,
  });
  await ops.attachPaymentLink(subId, created.id);
  await sender.send({
    kind: "text",
    to: wa,
    body: t(lang, "plan_link", { label: t(lang, "addon_label", vars), amount: rupees(toPay), url: created.url }),
  });
}

async function jobSendTeacherPro(
  teacherId: string,
  contactId: string,
  deps: JobDeps,
  code: "teacher_pro" | TeacherAddon = "teacher_pro",
) {
  const { repo, sender, payments, ops } = deps;
  const { wa, lang } = await waOf(repo, contactId);
  if (!payments) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "invalid") });
    return;
  }
  const plan = PLANS[code];
  const subId = await ops.createSubscription({
    teacher_id: teacherId,
    plan: plan.code,
    amount_paise: plan.amount_paise,
    track: "teacher",
  });
  const created = await payments.createLink({
    plan: { code: plan.code, amount_paise: plan.amount_paise },
    reference: subId,
    description: `Flairbary ${plan.label}`,
    phone: wa,
  });
  await ops.attachPaymentLink(subId, created.id);
  await sender.send({
    kind: "text",
    to: wa,
    body: t(lang, code === "teacher_pro" ? "pro_link" : `${code}_buy_link`, { url: created.url }),
  });
}

/** Where the commission goes: the class the plan was bought through (the child's first enrolment). */
async function commissionSource(studentId: string, deps: JobDeps): Promise<CommissionSource | null> {
  const student = await deps.repo.getStudentById(studentId);
  if (!student) return null;
  if (student.division_id) {
    const d = await deps.accounts.getDivision(student.division_id);
    if (!d) return null;
    const { paying, students } = await deps.accounts.divisionPaying(d.id);
    return { type: "institution", institutionId: d.institution_id, divisionId: d.id, paying, students };
  }
  return student.teacher_id ? { type: "tuition", teacherId: student.teacher_id } : null;
}

async function jobPaymentPaid(subscriptionId: string, deps: JobDeps) {
  const { repo, ops, payments, sender, accounts } = deps;
  const sub = await ops.getSubscription(subscriptionId);
  if (!sub || sub.status === "active" || !sub.provider_ref || !payments) return;
  // Never trust the webhook body alone: confirm with Zoho.
  if (!(await payments.isPaid(sub.provider_ref))) return;
  const now = nowOf(deps);
  const plan = isPlanCode(sub.plan) ? PLANS[sub.plan] : null;
  let end = addMonths(now, plan?.months ?? 1);
  if (sub.plan === "addon" && sub.main_subscription_id) {
    // The add-on ends with the main plan, so both renew together.
    const main = await ops.getSubscription(sub.main_subscription_id);
    if (main?.current_period_end) end = new Date(main.current_period_end);
  }
  await ops.activateSubscription(sub.id, end, now);
  const date = end.toISOString().slice(0, 10);

  if (sub.teacher_id) {
    if (sub.plan === "paper_maker") await ops.setPaperMaker(sub.teacher_id, end);
    else if (sub.plan === "lesson_planner") await ops.setLessonPlanner(sub.teacher_id, end);
    else await ops.setTeacherPro(sub.teacher_id, end);
    const teacher = await repo.getTeacher(sub.teacher_id);
    if (teacher) {
      const { wa, lang } = await waOf(repo, teacher.contact_id);
      await sender.send({
        kind: "text",
        to: wa,
        body: t(
          lang,
          sub.plan === "paper_maker" || sub.plan === "lesson_planner" ? `${sub.plan}_active` : "pro_active",
          { date },
        ),
      });
    }
    return;
  }
  if (!sub.parent_id || !sub.student_id) return;

  if (sub.credit_used_paise > 0) {
    const { uses } = applyCredits(sub.credit_used_paise, await accounts.credits(sub.parent_id), now);
    await accounts.useCredits(uses);
  }
  const paid = sub.amount_paise - sub.credit_used_paise;
  const source = await commissionSource(sub.student_id, deps);
  const c = commissionFor(paid, source, deps.gstRate ?? 0);
  if (c.amount_paise > 0 && source) {
    await ops.addCommission({
      teacher_id: source.type === "tuition" ? source.teacherId : null,
      institution_id: source.type === "institution" ? source.institutionId : null,
      division_id: source.type === "institution" ? source.divisionId : null,
      subscription_id: sub.id,
      amount_paise: c.amount_paise,
      month: dayIST(now).slice(0, 7) + "-01",
      note: c.note,
    });
  }
  if (sub.plan !== "addon") {
    // Renewal of a main plan: offer the add-on again for the child's other classes that had one.
    for (const l of await repo.getParentLinks(sub.parent_id)) {
      if (l.child_ref === sub.student_id && (await ops.hadAddon(sub.parent_id, l.student.id))) {
        await repo.enqueue("send_plans", {
          contact_id: (await repo.getParentsOfStudent(l.student.id)).find((p) => p.parent.id === sub.parent_id)?.parent
            .contact_id,
          parent_id: sub.parent_id,
          student_id: l.student.id,
        });
      }
    }
  }
  if (sub.referrer_parent_id) {
    // Referral counts once the 7-day refund window is over.
    await repo.enqueue("referral_check", { subscription_id: sub.id }, REFUND_WINDOW_DAYS * 86400 + 3600);
  }
  const parent = (await repo.getParentsOfStudent(sub.student_id)).find((p) => p.parent.id === sub.parent_id);
  if (parent) {
    await sender.send({
      kind: "text",
      to: parent.wa_id,
      body: t(parent.parent.report_lang, "payment_received", { date }),
    });
  }
}

async function jobReferralCheck(subscriptionId: string, deps: JobDeps) {
  const { ops, accounts, repo, sender } = deps;
  const sub = await ops.getSubscription(subscriptionId);
  if (!sub?.referrer_parent_id || !sub.activated_at || sub.refunded_at) return;
  const now = nowOf(deps);
  await ops.markReferralQualified(sub.id, now);
  const referrer = sub.referrer_parent_id;
  const due = referralBonusesDue(
    await accounts.countQualifiedReferrals(referrer),
    await accounts.countReferralBonuses(referrer),
  );
  if (due <= 0) return;
  const expires = addMonths(now, CREDIT_VALID_MONTHS);
  for (let i = 0; i < due; i++) await accounts.grantCredit(referrer, REFERRAL_BONUS_PAISE, expires.toISOString());
  const links = await repo.getParentLinks(referrer);
  const studentId = links[0]?.student.id;
  const p = studentId ? (await repo.getParentsOfStudent(studentId)).find((x) => x.parent.id === referrer) : undefined;
  if (p) {
    await sender.send({
      kind: "text",
      to: p.wa_id,
      body: t(p.parent.report_lang, "credit_granted", { date: expires.toISOString().slice(0, 10) }),
    });
  }
}

// ---------- study helper ----------

async function jobAssistant(payload: Record<string, unknown>, deps: JobDeps) {
  const { repo, accounts, ai, sender, media } = deps;
  const contactId = payload.contact_id as string;
  const parentId = payload.parent_id as string;
  const { wa } = await waOf(repo, contactId);
  const links = await repo.getParentLinks(parentId);
  const link = links[0];
  if (!link) return;
  const p = (await repo.getParentsOfStudent(link.student.id)).find((x) => x.parent.id === parentId);
  if (!p) return;
  const lang = p.parent.report_lang;
  if (!(await accounts.parentHasPlan(parentId))) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "need_plan") });
    return;
  }
  const day = dayIST(nowOf(deps));
  if ((await accounts.useAssistant(contactId, day, false, TEXT_REPLIES_PER_DAY)) < 0) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "assistant_limit") });
    return;
  }
  let wantVoice = Boolean(payload.want_voice) && Boolean(deps.tts);
  let voiceNote = "";
  if (wantVoice && (await accounts.useAssistant(contactId, day, true, VOICE_REPLIES_PER_DAY)) < 0) {
    wantVoice = false;
    voiceNote = t(lang, "assistant_voice_limit");
  }
  const audioPath = payload.audio_path as string | undefined;
  const audio = audioPath ? await media.read(audioPath) : undefined;
  const subjects = link.student.track === "degree"
    ? link.course_subjects ?? []
    : link.subjects.map((s) => subjectName("en", s));
  const answer = await answerQuestion(ai, {
    question: String(payload.text ?? ""),
    audio,
    lang: wantVoice ? p.parent.voice_lang : lang,
    child: {
      name: link.student.display_name,
      standard: link.student.standard_label ?? String(link.student.standard ?? ""),
      board: link.student.board,
      track: link.student.track ?? "school",
      subjects,
    },
    recent: await accounts.recentResults(link.student.id, 8),
    wantVoice,
  });
  await sender.send({ kind: "text", to: wa, body: voiceNote ? `${voiceNote}\n\n${answer.text}` : answer.text });
  if (wantVoice && answer.voice_script && deps.tts) {
    try {
      await sender.sendVoice(wa, await deps.tts(answer.voice_script, p.parent.voice_lang));
    } catch (e) {
      console.error("assistant voice failed", e);
    }
  }
}

// ---------- analysis ----------

async function jobClassSheet(paperId: string, teacherId: string, contactId: string, deps: JobDeps) {
  const { repo, accounts, ai, sender } = deps;
  const { wa, lang } = await waOf(repo, contactId);
  const paper = await repo.getPaper(paperId);
  const teacher = await repo.getTeacher(teacherId);
  if (!paper || !teacher) return;
  const stats = await accounts.copyStats({ paperId, sinceIso: "1970-01-01T00:00:00Z" });
  if (!stats.length) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "sheet_none") });
    return;
  }
  const n = sheetNumbers(stats);
  const subject = paper.subject_name ?? (paper.subject ? subjectName("en", paper.subject) : "Test");
  const title = `${subject}${paper.standard ? ` · Std ${paper.standard}` : ""} · ${dayIST(nowOf(deps))}`;
  let body = sheetText(title, n, true);
  const detailed = Boolean(teacher.institution_id) ||
    teacherAllowance(teacher.plan, teacher.plan_until ?? null, nowOf(deps)) > 150;
  if (detailed) {
    const tips = await teacherSuggestions(ai, n, subject, lang);
    await accounts.savePaperSuggestions(paperId, tips); // shown again on the dashboard at no extra cost
    body += `\n\n${tips}`;
  }
  await sender.send({ kind: "text", to: wa, body: body.slice(0, 4000) });
}

async function jobInstitutionReport(institutionId: string, contactId: string, deps: JobDeps) {
  const { repo, accounts, ai, sender } = deps;
  const inst = await accounts.getInstitution(institutionId);
  if (!inst || inst.admin_contact_id !== contactId) return; // Principal or Head of Department only
  const { wa, lang } = await waOf(repo, contactId);
  const since = new Date(nowOf(deps).getTime() - 30 * 864e5).toISOString();
  const stats = await accounts.copyStats({ institutionId, sinceIso: since });
  if (!stats.length) {
    await sender.send({ kind: "text", to: wa, body: t(lang, "sheet_none") });
    return;
  }
  const nums = institutionNumbers(stats);
  const table = nums.rows.map((r) => `${r.group}: ${r.average_pct}% (${r.copies})`).join("\n");
  const analysis = await institutionSuggestions(ai, inst.name, nums, lang);
  await accounts.saveInstitutionAnalysis(inst.id, analysis, nowOf(deps).toISOString());
  await sender.send({
    kind: "text",
    to: wa,
    body:
      `*${inst.name}* · last 30 days\nCopies: ${nums.copies} · Overall: ${nums.overall_pct}%\n\n${table}\n\n${analysis}`
        .slice(0, 4000),
  });
}

/** 1st of every month: copies checked, hours saved and commission earned last month. */
async function jobMonthlyDigest(deps: JobDeps) {
  const { repo, accounts, sender } = deps;
  const now = nowOf(deps);
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  const start = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1) - 5.5 * 3600e3);
  const end = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 5.5 * 3600e3);
  const month = start.toLocaleString("en-IN", { month: "long", timeZone: "Asia/Kolkata" });
  for (const teacherId of await accounts.listTeacherIds()) {
    const s = await accounts.teacherMonth(teacherId, start.toISOString(), end.toISOString());
    if (!s.copies) continue;
    const teacher = await repo.getTeacher(teacherId);
    if (!teacher) continue;
    const { wa, lang } = await waOf(repo, teacher.contact_id);
    const hours = Math.max(1, Math.round((s.copies * MINUTES_SAVED_PER_COPY) / 60));
    let body = t(lang, "teacher_month", { month, copies: s.copies, hours });
    if (s.commission_paise > 0) body += `\n${t(lang, "teacher_month_earn", { amount: rupees(s.commission_paise) })}`;
    await sender.send({ kind: "text", to: wa, body });
  }
}

// ---------- learning ----------

async function jobLearnFromFix(payload: Record<string, unknown>, deps: JobDeps) {
  const reason = String(payload.reason ?? "").trim();
  if (!reason) return;
  const teacher = await deps.repo.getTeacher(payload.teacher_id as string);
  if (!teacher) return;
  const res = await deps.ai.json<{ rule: string | null }>({
    role: "write",
    purpose: "learn_from_fix",
    system: "You turn a teacher's marking correction into one short, general marking preference.",
    prompt:
      `The AI gave ${payload.ai_mark} marks; the teacher changed it to ${payload.mark}. Teacher's reason: "${reason}". Existing preferences: ${
        JSON.stringify(teacher.rules)
      }. If this adds a new general preference, return {"rule": "<under 15 words>"}; if it is already covered or is a one-off, return {"rule": null}.`,
  });
  if (!res.rule) return;
  await deps.repo.updateTeacher(teacher.id, { rules: [...teacher.rules, res.rule].slice(-20) });
}

// ---------- batch mode ----------

/** Every 10 minutes: send waiting readings to Gemini as one batch, and collect finished batches. */
async function jobBatchTick(deps: JobDeps) {
  const { accounts, repo } = deps;
  if (!deps.batch) {
    // Batch mode switched off: check anything still waiting the normal way.
    for (const item of await accounts.pendingBatchItems(200)) {
      if (item.variant === "A") await repo.enqueue("mark_copy", { copy_id: item.copy_id, instant: true });
      await accounts.saveBatchResult(item.id, { error: "batch mode off" });
    }
    return;
  }
  const pending = await accounts.pendingBatchItems(400);
  const byModel = new Map<string, typeof pending>();
  for (const i of pending) byModel.set(i.model, [...(byModel.get(i.model) ?? []), i]);
  for (const [model, items] of byModel) {
    try {
      const name = await deps.batch.create(model, items.map((i) => ({ key: i.id, body: i.body })));
      await accounts.markBatchSubmitted(items.map((i) => i.id), name);
    } catch (e) {
      console.error("batch create failed; checking these copies now", e);
      for (const i of items) {
        await accounts.saveBatchResult(i.id, { error: String(e).slice(0, 300) });
        if (i.variant === "A") await repo.enqueue("mark_copy", { copy_id: i.copy_id, instant: true });
      }
    }
  }
  for (const name of await accounts.submittedBatchNames()) {
    let status;
    try {
      status = await deps.batch.get(name);
    } catch (e) {
      console.error("batch poll failed", name, e);
      continue;
    }
    if (status.state === "pending" || status.state === "running") continue;
    if (status.state === "failed") {
      for (const copyId of await accounts.failBatch(name, "batch failed or expired")) {
        await repo.enqueue("mark_copy", { copy_id: copyId, instant: true });
      }
      continue;
    }
    for (const r of status.results) {
      await accounts.saveBatchResult(r.key, r.error ? { error: r.error } : { json: r.json });
      if (r.input_tokens !== undefined) {
        await accounts.logAiUsage({
          role: "read",
          model: deps.batch.model("read"),
          input_tokens: r.input_tokens,
          output_tokens: r.output_tokens ?? 0,
          cached_tokens: r.cached_tokens ?? 0,
          purpose: "read_batch",
        });
      }
    }
    // Items missing from the results are failed too; mark_copy falls back to instant checking.
    for (const copyId of await accounts.copyIdsOfBatch(name)) {
      await repo.enqueue("mark_copy", { copy_id: copyId, from_batch: true });
    }
    await accounts.failBatch(name, "no result returned");
  }
}

// ---------- weekly ----------

/** Mondays: fresh analysis for each school or college (saved for the dashboard), and the dashboard link by email. */
async function jobWeeklyDigest(deps: JobDeps) {
  const { accounts, ai } = deps;
  const now = nowOf(deps);
  const since = new Date(now.getTime() - 30 * 864e5).toISOString();
  for (const id of await accounts.listInstitutionIds()) {
    const inst = await accounts.getInstitution(id);
    if (!inst) continue;
    const stats = await accounts.copyStats({ institutionId: id, sinceIso: since });
    if (!stats.length) continue;
    const admin = inst.admin_contact_id ? await deps.repo.getContact(inst.admin_contact_id) : null;
    const analysis = await institutionSuggestions(ai, inst.name, institutionNumbers(stats), admin?.ui_lang ?? "en");
    await accounts.saveInstitutionAnalysis(id, analysis, now.toISOString());
  }
  if (!deps.email) return;
  for (const r of await accounts.emailRecipients()) {
    const kind = r.institution_id ? "institution" : "teacher";
    const subjectId = r.institution_id ?? r.teacher_id;
    if (!subjectId) continue;
    if (kind === "teacher") {
      // Tuition teachers get the dashboard email with Teacher Pro only.
      const tch = await deps.repo.getTeacherByContact(r.contact_id);
      if (!tch || (!tch.institution_id && !teacherIsPro(tch.plan, tch.plan_until ?? null, now))) continue;
    }
    const token = await accounts.createDashboardToken(
      kind,
      subjectId,
      r.contact_id,
      new Date(now.getTime() + 7 * 864e5).toISOString(),
    );
    const url = `${deps.siteUrl ?? "https://flairbary.in"}/dashboard.html#t=${token}&api=${
      encodeURIComponent(deps.apiBase ?? "")
    }`;
    try {
      await deps.email(
        r.email,
        "Your Flairbary dashboard for this week",
        `<p>Namaste,</p><p>Your Flairbary dashboard with this week's results and suggestions is ready:</p>
<p><a href="${url}">Open my dashboard</a></p>
<p>The link works for 7 days. Please don't forward it: it shows your students' marks.</p>
<p>— Flairbary · <a href="https://flairbary.in">flairbary.in</a> · to stop these emails, send <b>email off</b> to Flairbary on WhatsApp</p>`,
      );
    } catch (e) {
      console.error("weekly email failed", r.email, e);
    }
  }
}
