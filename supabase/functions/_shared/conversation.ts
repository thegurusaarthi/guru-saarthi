// WhatsApp conversation engine: sign-up for teachers and parents, copy intake, corrections.
// Pure logic over the Repo and MediaStore interfaces; returns the messages to send.

import { OFF, on } from "./live_values.ts";
import { planHolder, tuitionAccess } from "./papermaker.ts";
import { CORRECTED_REPORT_DELAY_S, correctedReportDue } from "./report_again.ts";
import { releaseReports } from "./report_release.ts";
import { dashLink } from "./teacher_notice.ts";
import { readableUpload } from "./doc_pages.ts";
import { chooseSubjects, seatState, type StaffStore } from "./staff.ts";
import { AuthError } from "./user_auth.ts";
import { defaultMarkBy } from "./questions.ts";
import { type Accounts, type Division, hashToken, newToken } from "./accounts.ts";
import { SCAN_LINK_DAYS, type ScanStore } from "./scan_api.ts";
import {
  academicYearEnd,
  dayIST,
  DIVISION_CAP,
  divisionAllowance,
  monthStartIST,
  parentUploads,
  teacherAllowance,
  teacherIsPro,
  TESTS_ADDON,
} from "./billing.ts";
import {
  countdownDate,
  looksLikeAnswers,
  parseDay,
  type PracticeStore,
  type Scope,
  splitTopics,
  subjectLabel,
  takeStandard,
  weekStartIST,
} from "./practice.ts";
import { coveredSubjects } from "./practice_jobs.ts";
import { lessonAccess } from "./lessonplan.ts";
import { LANG_NAMES, subjectName, t } from "./i18n.ts";
import type { MediaStore, Paper, ParentLink, Repo } from "./repo.ts";
import { ensureBatches } from "./batches.ts";
import {
  type Batch,
  type Board,
  BOARDS,
  type Contact,
  type InMsg,
  type Lang,
  LANGS,
  type OutMsg,
  type Student,
  type Subject,
  SUBJECTS,
  type Teacher,
} from "./types.ts";

export interface EngineDeps {
  repo: Repo;
  media: MediaStore;
  /** Business WhatsApp number in international format without +, for wa.me links. */
  businessNumber: string;
  accounts: Accounts;
  /** Public website, for referral links. */
  siteUrl?: string;
  /** Supabase functions base URL, e.g. https://<ref>.supabase.co/functions/v1 (for dashboard links). */
  apiBase?: string;
  now?: () => Date;
  /** Flairbary Scan sessions (scan link and check-and-fix link). */
  scans?: ScanStore;
  /** Download link for a copy kept in Google Drive. */
  fileLink?: (fileId: string, name: string) => Promise<string>;
  /** Value between tests: taught topics, tests, the 9 pm practice and mini-tests. */
  practice?: PracticeStore;
  /** Staff access for schools, colleges and tuition classes (₹49 a year, 2 subjects). */
  staff?: StaffStore;
  /** Copies kept in Drive for a student (newest first). */
  /** A parent's own paper (their "Check a test" on WhatsApp). */
  parentPaper?: (
    parentId: string,
    f: { board: Board | null; standard: number | null; subject: Subject | null; subject_name: string | null },
  ) => Promise<{ id: string }>;
  keptCopies?: (
    studentId: string,
    limit: number,
  ) => Promise<
    { id: string; drive_file_id: string | null; drive_name: string | null; created_at: string; checked: boolean }[]
  >;
  /** The short link to a kept pen-checked copy (flairbary.in/c/...). */
  copyLink?: (copyId: string) => Promise<string>;
  /** A one-time link to set a password for the website ("login"). */
  loginLink?: (contactId: string) => Promise<{ link: string }>;
  /** A link to a page of the person's dashboard, e.g. "/papers/<id>/results" (teacher_notice.ts). */
  siteLink?: (contactId: string, route: string) => Promise<string>;
}

const SITE = "https://flairbary.in";

const CONSENT_VERSION = "2026-12-v2"; // v2: plain wording, same terms

// ---------- small parsers (exported for tests) ----------

/** "1,2" or "1 2" or "1-3" -> [1,2,3]. Ignores junk. */
export function parseNumberList(input: string): number[] {
  const out = new Set<number>();
  for (const part of input.split(/[\s,]+/).filter(Boolean)) {
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const [a, b] = [Number(range[1]), Number(range[2])];
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
    } else if (/^\d+$/.test(part)) out.add(Number(part));
  }
  return [...out].sort((a, b) => a - b);
}

/** "fix 12 q3 2 because units missing" */
export function parseFix(
  input: string,
): { roll: string; q: string; mark: number; reason: string } | null {
  const m = input.trim().match(/^fix\s+(\S+)\s+q?([\w.()-]+)\s+(\d+(?:\.\d+)?)\s*(.*)$/i);
  if (!m) return null;
  return { roll: m[1], q: m[2].toLowerCase(), mark: Number(m[3]), reason: m[4].trim() };
}

/** A caption that looks like a roll number: "12", "A-12", "roll 12". */
export function parseRoll(caption: string): string | null {
  const c = caption.trim().replace(/^roll\s*(no\.?)?\s*/i, "");
  return /^[A-Za-z]?-?\d{1,4}$/.test(c) ? c.toUpperCase() : null;
}

export function subjectFromText(text: string): Subject | null {
  const s = text.trim().toLowerCase();
  const aliases: Record<string, Subject> = {
    english: "english",
    eng: "english",
    इंग्रजी: "english",
    अंग्रेज़ी: "english",
    अंग्रेजी: "english",
    hindi: "hindi",
    हिंदी: "hindi",
    हिन्दी: "hindi",
    marathi: "marathi",
    मराठी: "marathi",
    sanskrit: "sanskrit",
    संस्कृत: "sanskrit",
    science: "science",
    sci: "science",
    physics: "science",
    chemistry: "science",
    biology: "science",
    विज्ञान: "science",
    maths: "maths",
    math: "maths",
    mathematics: "maths",
    algebra: "maths",
    geometry: "maths",
    गणित: "maths",
    history: "history",
    इतिहास: "history",
    civics: "history",
    geography: "geography",
    geo: "geography",
    भूगोल: "geography",
  };
  return aliases[s] ?? null;
}

function subjectListText(lang: Lang): string {
  return SUBJECTS.map((s, i) => `${i + 1}. ${subjectName(lang, s)}`).join("\n");
}

function langList(to: string, lang: Lang, idPrefix: string, bodyKey: string): OutMsg {
  return {
    kind: "list",
    to,
    body: t(lang, bodyKey),
    button: t(lang, "pick_lang_btn"),
    rows: LANGS.map((l) => ({ id: `${idPrefix}:${l}`, title: LANG_NAMES[l].slice(0, 24) })),
  };
}

/** "Which batch is your child in?" (up to 10 batches; WhatsApp lists hold 10 rows). */
function batchList(to: string, lang: Lang, batches: Batch[]): OutMsg {
  return {
    kind: "list",
    to,
    body: t(lang, "pick_batch"),
    button: t(lang, "pick_batch_btn"),
    rows: batches.slice(0, 10).map((b) => ({ id: `batch:${b.id}`, title: b.name.slice(0, 24) })),
  };
}

function text(to: string, body: string): OutMsg {
  return { kind: "text", to, body };
}

/** "Hi", "Hello", "Namaste", "menu", "help"… (short, not a question): answered with the menu. */
export function isGreeting(lower: string): boolean {
  return lower.length <= 40 && !lower.includes("?") &&
    /^(hi+|hello|helo|hlo|hey|namaste|namaskar|good (morning|afternoon|evening)|menu|help|start|options|नमस्ते|नमस्कार|हाय|हॅलो|हेलो|मेनू|मदत|मदद)(?=$|[\s,!.])/i
      .test(lower);
}

/** Who the first message says they are (the chat's starters, or their own words). */
function roleHint(lower: string): string | null {
  if (/\b(school|college)\b|शाळा|स्कूल|कॉलेज/.test(lower)) return "school";
  if (/\b(teacher|tuition|sir|madam)\b|शिक्षक/.test(lower)) return "teacher";
  if (/\bparent\b|पालक|अभिभावक/.test(lower)) return "parent";
  return null;
}

type Row = { id: string; title: string; description?: string };
const row = (lang: Lang, cmd: string, key: string, desc?: string): Row => ({
  id: `cmd:${cmd}`,
  title: t(lang, key),
  description: desc ?? t(lang, `${key}_d`),
});

/** The teacher's (or school staff member's) tap menu: the common jobs first. */
async function teacherMenu(contact: Contact, teacher: Teacher, deps: EngineDeps, intro: string): Promise<OutMsg> {
  const lang = contact.ui_lang;
  const rows: Row[] = [row(lang, "check", "m_check")];
  if (on("scanner") && deps.scans) rows.push(row(lang, "scan", "m_scan"));
  rows.push(row(lang, "sheet", "m_sheet"), row(lang, "code", "m_code"));
  if (teacher.institution_id) {
    const d = teacher.current_division_id ? await deps.accounts.getDivision(teacher.current_division_id) : null;
    rows.push(row(
      lang,
      "class",
      "m_class",
      d ? t(lang, "m_now", { now: `${d.standard_label}${d.name}` }) : t(lang, "m_class_none"),
    ));
  } else {
    const batches = await deps.repo.listBatches(teacher.class_owner_id ?? teacher.id);
    const b = batches.find((x) => x.id === teacher.current_batch_id);
    if (batches.length > 1) rows.push(row(lang, "class", "m_batch", b ? t(lang, "m_now", { now: b.name }) : ""));
  }
  rows.push(row(lang, "dashboard", "m_dashboard"));
  if (on("paper_maker")) rows.push(row(lang, "paper maker", "m_paper"));
  if (on("lesson_planner")) rows.push(row(lang, "lesson", "m_lesson"));
  if (deps.practice) rows.push(row(lang, "howto tests", "m_tests"));
  rows.push(row(lang, "commands", "m_all"));
  return { kind: "list", to: contact.wa_id, body: intro, button: t(lang, "menu_btn"), rows: rows.slice(0, 10) };
}

/** The parent's tap menu: what a plan gives, or what is free and how plans help. */
function parentMenu(contact: Contact, subscribed: boolean, deps: EngineDeps, intro: string): OutMsg {
  const lang = contact.ui_lang;
  const rows: Row[] = subscribed
    ? [
      ...(on("study_helper") ? [row(lang, "howto ask", "m_ask")] : []),
      row(lang, "progress", "m_progress"),
      ...(on("parent_tests") ? [row(lang, "check", "m_check")] : []),
      ...(deps.practice ? [row(lang, "mini test", "m_mini"), row(lang, "howto practice", "m_practice")] : []),
      row(lang, "copies", "m_copies"),
      row(lang, "refer", "m_refer"),
      row(lang, "language", "m_language"),
      row(lang, "subjects", "m_subjects"),
      row(lang, "account", "m_account"),
    ]
    : [
      row(lang, "plans", "m_plans"),
      row(lang, "howto free", "m_free"),
      row(lang, "copies", "m_copies"),
      row(lang, "language", "m_language"),
      row(lang, "subjects", "m_subjects"),
      row(lang, "privacy", "m_privacy"),
    ];
  return { kind: "list", to: contact.wa_id, body: intro, button: t(lang, "menu_btn"), rows: rows.slice(0, 10) };
}

/** "Delete everything?" with Yes / No: deleting can't be undone, so it's never one word away. */
const deleteConfirm = (to: string, lang: Lang, who: "parent" | "teacher" | "staff"): OutMsg => ({
  kind: "buttons",
  to,
  body: t(lang, `delete_confirm_${who}`),
  buttons: [
    { id: "cmd:delete yes", title: t(lang, "btn_delete_yes") },
    { id: "cmd:delete no", title: t(lang, "btn_delete_no") },
  ],
});

const hello = (contact: Contact) =>
  t(contact.ui_lang, "menu_hi", { name: contact.name ? ` ${contact.name.split(/\s+/)[0]}` : "" });

export function parentJoinLink(businessNumber: string, code: string): string {
  return `https://wa.me/${businessNumber}?text=${encodeURIComponent(`JOIN ${code}`)}`;
}

/** Referral link on the website; it opens WhatsApp with "JOIN <class code> REF <parent code>". */
export function referralLink(siteUrl: string, classCode: string, refCode: string): string {
  return `${siteUrl}/join.html?code=${encodeURIComponent(classCode)}&ref=${encodeURIComponent(refCode)}`;
}

/** "8A", "8 a", "FY BCom B" -> a key that ignores spaces and case. */
export function divisionKey(standard: string, name: string): string {
  return `${standard}${name}`.replace(/\s+/g, "").toLowerCase();
}

export function findDivision(divisions: Division[], input: string): Division | null {
  const want = input.replace(/\s+/g, "").toLowerCase();
  return divisions.find((d) => divisionKey(d.standard_label, d.name) === want) ?? null;
}

const DASHBOARD_DAYS = 7;

async function dashboardLink(
  kind: "teacher" | "institution" | "parent",
  subjectId: string,
  contact: Contact,
  deps: EngineDeps,
): Promise<OutMsg> {
  const now = (deps.now ?? (() => new Date()))();
  const token = await deps.accounts.createDashboardToken(
    kind,
    subjectId,
    contact.id,
    new Date(now.getTime() + DASHBOARD_DAYS * 864e5).toISOString(),
  );
  const url = `${deps.siteUrl ?? SITE}/dashboard.html#t=${token}&api=${encodeURIComponent(deps.apiBase ?? "")}`;
  return text(contact.wa_id, t(contact.ui_lang, "dashboard_link", { url }));
}

/** Flairbary Scan: a link that scans a whole class for the latest paper; anyone the teacher forwards it to can scan. */
async function scanCommand(
  contact: Contact,
  teacher: Teacher,
  deps: EngineDeps,
  forPaper: Paper | null = null,
): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  if (!deps.scans) return [text(contact.wa_id, t(lang, "invalid"))];
  if (teacher.institution_id && !teacher.current_division_id) return [text(contact.wa_id, t(lang, "need_division"))];
  const paper = forPaper ?? await deps.repo.latestPaper(teacher.id, teacher.current_batch_id ?? null);
  if (!paper) return [text(contact.wa_id, t(lang, "need_paper"))];
  const division = teacher.current_division_id ? await deps.accounts.getDivision(teacher.current_division_id) : null;
  const subject = paper.subject_name ?? (paper.subject ? subjectName("en", paper.subject) : "");
  const label = [
    division ? `${division.standard_label}${division.name}` : paper.standard ? `Std ${paper.standard}` : "",
    subject,
  ].filter(Boolean).join(" ") || "Test";
  const now = (deps.now ?? (() => new Date()))();
  const token = newToken();
  await deps.scans.createSession({
    teacher_id: teacher.id,
    contact_id: contact.id,
    paper_id: paper.id,
    division_id: division?.id ?? null,
    batch_id: division ? null : paper.batch_id ?? teacher.current_batch_id ?? null,
    label,
    scan_token_hash: await hashToken(token),
    expires_at: new Date(now.getTime() + SCAN_LINK_DAYS * 864e5).toISOString(),
  });
  const link = `${deps.siteUrl ?? SITE}/scan.html#t=${token}&api=${encodeURIComponent(deps.apiBase ?? "")}`;
  // The marks come in on the dashboard while the copies are being checked.
  const dash = await dashLink(deps, contact.id, `/papers/${paper.id}/results`);
  if (forPaper) return [text(contact.wa_id, t(lang, "check_scan_link", { label, link, dash }))];
  return [text(contact.wa_id, `${t(lang, "scan_link", { label, link })}\n\n${t(lang, "scan_watch", { link: dash })}`)];
}

// ---------- "Check a test", step by step ----------
// 1. The question paper: photos (one per page), a PDF or a Word file, with the subject as the caption. Without
//    one, a tap list asks which subject. 2. The answer key (optional), the same way, kept with this paper only.
// 3. A scanner link made for this paper: every page scanned with it becomes a copy of this paper (a class's scan
//    is sorted by roll number; a parent's scan is all their child's). Teachers, school staff and parents alike.
// Pages of one paper often arrive together (an album): the first gets a reply, later ones only after a pause.

export interface GuidedCheck {
  step: "paper" | "key";
  paper_id?: string;
  pages?: number;
  at?: string; // when the last page came
  awaiting_subject?: boolean;
  student_id?: string; // a parent's check: which child
}
const QUIET_MS = 45e3; // pages within this of the last one get no reply

/** Whose test it is: a teacher's class, or a parent's child. */
type CheckOwner =
  | { kind: "teacher"; teacher: Teacher }
  | { kind: "parent"; parentId: string; link: ParentLink };

async function ownerIsDegree(o: CheckOwner, deps: EngineDeps): Promise<boolean> {
  if (o.kind === "parent") return o.link.student.track === "degree";
  return o.teacher.institution_id
    ? (await deps.accounts.getInstitution(o.teacher.institution_id))?.kind === "degree"
    : false;
}

async function ownerOwns(o: CheckOwner, paperId: string | undefined, deps: EngineDeps): Promise<Paper | null> {
  const p = paperId && /^[\w-]{1,64}$/.test(paperId) ? await deps.repo.getPaper(paperId) : null;
  if (!p) return null;
  return (o.kind === "teacher" ? p.teacher_id === o.teacher.id : p.parent_id === o.parentId) ? p : null;
}

async function checkStart(contact: Contact, teacher: Teacher, deps: EngineDeps): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  if (teacher.institution_id && !teacher.current_division_id) return [text(contact.wa_id, t(lang, "need_division"))];
  await deps.repo.updateContact(contact.id, { state_data: { check: { step: "paper" } satisfies GuidedCheck } });
  return [text(contact.wa_id, t(lang, "check_start"))];
}

/** The subjects to pick from: a school staff member's 2, the class's own, the child's, or all school subjects. */
async function subjectChoices(o: CheckOwner, deps: EngineDeps): Promise<Subject[]> {
  if (o.kind === "parent") return o.link.subjects.length ? o.link.subjects : [...SUBJECTS];
  const teacher = o.teacher;
  if (teacher.institution_id && deps.staff) {
    const st = seatState(await deps.staff.seatOf(teacher.id), (deps.now ?? (() => new Date()))());
    const mine = SUBJECTS.filter((x) => st.subjects.includes(x));
    if (mine.length) return mine;
  }
  const own = (teacher.subjects ?? []).filter((x) => (SUBJECTS as string[]).includes(x)) as Subject[];
  return own.length ? own : [...SUBJECTS];
}

function paperSubject(lang: Lang, p: Paper): string {
  return p.subject_name ?? (p.subject ? subjectName(lang, p.subject) : "");
}

/** "Science question paper received. More pages? Send them now. Then:" [Answer key] [Scan answers] */
async function paperNext(contact: Contact, p: Paper, pages: number, deps: EngineDeps): Promise<OutMsg> {
  const lang = contact.ui_lang;
  // The paper is on the dashboard at once: a teacher's opens on its own page; a parent's is on their home page.
  const link = await dashLink(deps, contact.id, p.teacher_id ? `/papers/${p.id}/paper` : "/today");
  return {
    kind: "buttons",
    to: contact.wa_id,
    body: t(lang, "check_paper_got", { subject: paperSubject(lang, p), n: pages, link }),
    buttons: [
      { id: `check_key:${p.id}`, title: t(lang, "btn_check_key") },
      { id: `check_scan:${p.id}`, title: t(lang, "btn_check_scan") },
    ],
  };
}

async function guidedPage(
  contact: Contact,
  owner: CheckOwner,
  g: GuidedCheck,
  path: string,
  caption: string,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo } = deps;
  const lang = contact.ui_lang;
  const now = (deps.now ?? (() => new Date()))();
  const quiet = g.at && now.getTime() - new Date(g.at).getTime() < QUIET_MS;
  const paper = await ownerOwns(owner, g.paper_id, deps);
  if (g.step === "key" && paper) {
    await repo.updatePaper(paper.id, { key_image_paths: [...paper.key_image_paths, path] });
    const pages = (g.pages ?? 0) + 1;
    await repo.updateContact(contact.id, {
      state_data: { check: { ...g, pages, at: now.toISOString() }, open: { type: "key", id: paper.id, pages } },
    });
    if (pages === 1) {
      return [{
        kind: "buttons",
        to: contact.wa_id,
        body: t(lang, "check_key_got", { subject: paperSubject(lang, paper) }),
        buttons: [{ id: `check_scan:${paper.id}`, title: t(lang, "btn_check_scan") }],
      }];
    }
    return quiet ? [] : [text(contact.wa_id, t(lang, "check_page_added", { n: pages }))];
  }
  if (paper) {
    // More pages of the question paper.
    await repo.updatePaper(paper.id, { question_image_paths: [...paper.question_image_paths, path] });
    const pages = (g.pages ?? 1) + 1;
    await repo.updateContact(contact.id, {
      state_data: { check: { ...g, pages, at: now.toISOString() }, open: { type: "paper", id: paper.id, pages } },
    });
    return quiet ? [] : [text(contact.wa_id, t(lang, "check_page_added", { n: pages }))];
  }
  // The first page: a new paper, with the subject from the caption.
  const degree = await ownerIsDegree(owner, deps);
  const subject = caption.trim() && !degree ? subjectFromText(caption) : null;
  const courseName = degree && caption.trim()
    ? owner.kind === "parent"
      ? (owner.link.course_subjects ?? []).find((c: string) => c.toLowerCase() === caption.trim().toLowerCase()) ??
        caption.trim().slice(0, 60)
      : caption.trim().slice(0, 60)
    : null;
  let created: Paper;
  if (owner.kind === "teacher") {
    const teacher = owner.teacher;
    const batch = teacher.current_batch_id ? await repo.getBatch(teacher.current_batch_id) : null;
    created = await repo.createPaper(teacher.id, {
      question_image_paths: [path],
      division_id: teacher.current_division_id ?? null,
      ...(batch ? { batch_id: batch.id, standard: batch.standard, board: batch.board } : {}),
      ...(subject ? { subject } : {}),
      ...(courseName ? { subject_name: courseName } : {}),
    });
  } else {
    if (!deps.parentPaper) return [text(contact.wa_id, t(lang, "invalid"))];
    const st = owner.link.student;
    const { id } = await deps.parentPaper(owner.parentId, {
      board: st.board ?? null,
      standard: st.standard ?? null,
      subject,
      subject_name: courseName,
    });
    await repo.updatePaper(id, { question_image_paths: [path] });
    created = (await repo.getPaper(id))!;
  }
  const known = Boolean(subject || courseName);
  // If they stop before "Scan answers" (and send copies another way), the paper is still read.
  await repo.enqueue("draft_scheme", { paper_id: created.id, teacher_contact_id: contact.id, if_missing: true }, 900);
  await repo.updateContact(contact.id, {
    state_data: {
      check: { ...g, step: "paper", paper_id: created.id, pages: 1, at: now.toISOString(), awaiting_subject: !known },
      open: { type: "paper", id: created.id, pages: 1 },
    },
  });
  if (known) return [await paperNext(contact, created, 1, deps)];
  if (degree) return [text(contact.wa_id, t(lang, "check_subject_type"))];
  const choices = await subjectChoices(owner, deps);
  return [{
    kind: "list",
    to: contact.wa_id,
    body: t(lang, "check_which_subject"),
    button: t(lang, "btn_subject"),
    rows: choices.slice(0, 10).map((x) => ({ id: `qsub:${x}`, title: subjectName(lang, x).slice(0, 24) })),
  }];
}

async function checkSubject(contact: Contact, owner: CheckOwner, picked: string, deps: EngineDeps): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  const g = contact.state_data.check as GuidedCheck | undefined;
  const paper = await ownerOwns(owner, g?.paper_id, deps);
  if (!g || !paper) return [text(contact.wa_id, t(lang, "check_start"))];
  const degree = await ownerIsDegree(owner, deps);
  const subject = (SUBJECTS as string[]).includes(picked) ? picked as Subject : degree ? null : subjectFromText(picked);
  if (!subject && !degree) return [text(contact.wa_id, t(lang, "check_which_subject_again"))];
  const patch = subject ? { subject, subject_name: null } : { subject: null, subject_name: picked.trim().slice(0, 60) };
  await deps.repo.updatePaper(paper.id, patch as Partial<Paper>);
  await deps.repo.updateContact(contact.id, {
    state_data: { ...contact.state_data, check: { ...g, awaiting_subject: false } },
  });
  return [
    await paperNext(contact, { ...paper, ...patch } as Paper, g.pages ?? paper.question_image_paths.length, deps),
  ];
}

async function checkKey(contact: Contact, owner: CheckOwner, paperId: string, deps: EngineDeps): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  const paper = await ownerOwns(owner, paperId, deps);
  if (!paper) return [text(contact.wa_id, t(lang, "invalid"))];
  const g = contact.state_data.check as GuidedCheck | undefined;
  await deps.repo.updateContact(contact.id, {
    state_data: {
      check: { step: "key", paper_id: paper.id, pages: 0, student_id: g?.student_id } satisfies GuidedCheck,
      open: { type: "key", id: paper.id, pages: paper.key_image_paths.length },
    },
  });
  return [text(contact.wa_id, t(lang, "check_key_ask", { subject: paperSubject(lang, paper) }))];
}

async function checkScan(contact: Contact, owner: CheckOwner, paperId: string, deps: EngineDeps): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  const paper = await ownerOwns(owner, paperId, deps);
  if (!paper) return [text(contact.wa_id, t(lang, "invalid"))];
  if (!paper.subject && !paper.subject_name) return [text(contact.wa_id, t(lang, "check_which_subject_again"))];
  if (owner.kind === "parent") {
    // This month's tests: stop before scanning if they're used up.
    const blocked = await parentTestsLeft(owner.parentId, owner.link, deps, lang);
    if (blocked) return [text(contact.wa_id, blocked)];
  }
  // Flairbary reads the question paper (and the key) now, while the answers are being scanned: unless it has read it
  // already and no key came since, or the teacher has approved the questions and marks on the dashboard.
  const g = contact.state_data.check as GuidedCheck | undefined;
  const keyAdded = g?.step === "key" && g.paper_id === paper.id && (g.pages ?? 0) > 0;
  await deps.repo.updateContact(contact.id, { state_data: {} });
  if (!paper.scheme_approved && (!paper.scheme?.length || keyAdded)) {
    await deps.repo.enqueue("draft_scheme", { paper_id: paper.id, teacher_contact_id: contact.id });
  }
  if (!deps.scans || !on("scanner")) {
    return [text(contact.wa_id, t(lang, owner.kind === "parent" ? "check_no_scanner_parent" : "check_no_scanner"))];
  }
  if (owner.kind === "teacher") return await scanCommand(contact, owner.teacher, deps, paper);
  // A parent's scan: one child, this paper.
  const now = (deps.now ?? (() => new Date()))();
  const token = newToken();
  const child = owner.link.student.display_name ?? t(lang, "your_child");
  const label = `${child} · ${paperSubject(lang, paper)}`;
  await deps.scans.createSession({
    teacher_id: null,
    parent_id: owner.parentId,
    student_id: owner.link.student.id,
    contact_id: contact.id,
    paper_id: paper.id,
    division_id: null,
    batch_id: null,
    label,
    scan_token_hash: await hashToken(token),
    expires_at: new Date(now.getTime() + SCAN_LINK_DAYS * 864e5).toISOString(),
  });
  const link = `${deps.siteUrl ?? SITE}/scan.html#t=${token}&api=${encodeURIComponent(deps.apiBase ?? "")}`;
  return [text(contact.wa_id, t(lang, "check_scan_link_parent", { label, link }))];
}

/** A parent's "Check a test": the child (when there are several on a plan), then the question paper. */
async function parentCheckStart(contact: Contact, parentId: string, links: ParentLink[], deps: EngineDeps) {
  const lang = contact.ui_lang;
  if (!on("parent_tests")) return [text(contact.wa_id, OFF)];
  // One entry per child (a child in a school and a tuition class has two records), only children on a plan.
  const seen = new Set<string>();
  const kids: ParentLink[] = [];
  for (const l of links) {
    const key = l.child_ref ?? l.student.id;
    if (seen.has(key)) continue;
    seen.add(key);
    if (await deps.repo.hasActiveSubscription(parentId, l.student.id)) kids.push(l);
  }
  if (!kids.length) return [text(contact.wa_id, t(lang, "need_plan"))];
  if (kids.length === 1) return await parentCheckChild(contact, parentId, kids[0], deps);
  return [{
    kind: "list" as const,
    to: contact.wa_id,
    body: t(lang, "check_which_child"),
    button: t(lang, "btn_child"),
    rows: kids.slice(0, 10).map((l) => ({
      id: `pc:${l.student.id}`,
      title: (l.student.display_name ?? `Roll ${l.student.roll_no}`).slice(0, 24),
    })),
  }];
}

async function parentCheckChild(contact: Contact, parentId: string, link: ParentLink, deps: EngineDeps) {
  const lang = contact.ui_lang;
  if (!(await deps.repo.hasActiveSubscription(parentId, link.student.id))) {
    return [text(contact.wa_id, t(lang, "need_plan"))];
  }
  const blocked = await parentTestsLeft(parentId, link, deps, lang);
  if (blocked) return [text(contact.wa_id, blocked)];
  await deps.repo.updateContact(contact.id, {
    state_data: { check: { step: "paper", student_id: link.student.id } satisfies GuidedCheck },
  });
  return [text(contact.wa_id, t(lang, "check_start"))];
}

/** Null when the child has tests left this month; otherwise the message to send. */
async function parentTestsLeft(
  parentId: string,
  link: ParentLink,
  deps: EngineDeps,
  lang: Lang = "en",
): Promise<string | null> {
  const plan = deps.practice ? await deps.practice.planOf(parentId, link.student.id) : null;
  if (!plan) return null;
  const now = (deps.now ?? (() => new Date()))();
  const allowed = parentUploads(plan, link.tests_addon_until, now);
  const used = await deps.accounts.countQuotaCopies(`parent:${parentId}:${link.student.id}`, monthStartIST(now));
  return used >= allowed
    ? t(lang, "tests_used_up", { n: allowed, rupees: TESTS_ADDON.paise / 100, more: TESTS_ADDON.tests })
    : null;
}

/** Links to kept copies: pen-checked copies (short links) and copies kept in Google Drive. */
async function keptCopyLinks(studentIds: string[], lang: Lang, deps: EngineDeps): Promise<string> {
  if (!deps.keptCopies || !studentIds.length) return t(lang, "copies_none");
  const lines: string[] = [];
  for (const sid of studentIds) {
    for (const c of await deps.keptCopies(sid, 5)) {
      const link = c.checked && deps.copyLink
        ? await deps.copyLink(c.id)
        : c.drive_file_id && deps.fileLink
        ? await deps.fileLink(c.drive_file_id, c.drive_name ?? "copy.pdf")
        : null;
      if (link) lines.push(`• ${c.drive_name ?? c.created_at.slice(0, 10)}\n${link}`);
    }
  }
  return lines.length ? t(lang, "copies_list", { list: lines.join("\n") }) : t(lang, "copies_none");
}

/** Paper Maker: a private link to the paper editor, or how to get access. */
async function paperMakerCommand(contact: Contact, teacher: Teacher, deps: EngineDeps): Promise<OutMsg[]> {
  if (!on("paper_maker")) return [text(contact.wa_id, OFF)];
  const lang = contact.ui_lang;
  const now = (deps.now ?? (() => new Date()))();
  if (!teacher.institution_id) {
    // Same rules as the Paper Maker page: the class owner's plan for their staff, and free trials include it.
    const a = tuitionAccess(await planHolder(teacher, (id) => deps.repo.getTeacher(id)), 0, now);
    if (!a.allowed && teacher.class_owner_id) return [text(contact.wa_id, t(lang, "paper_maker_ask_owner"))];
    if (a.reason === "need_pro") return [text(contact.wa_id, t(lang, "paper_maker_need_pro"))];
    if (a.reason === "need_addon") return [text(contact.wa_id, t(lang, "paper_maker_offer"))];
  }
  const token = await deps.accounts.createDashboardToken(
    "teacher",
    teacher.id,
    contact.id,
    new Date(now.getTime() + DASHBOARD_DAYS * 864e5).toISOString(),
  );
  const url = `${deps.siteUrl ?? SITE}/paper-maker.html#t=${token}&api=${encodeURIComponent(deps.apiBase ?? "")}`;
  return [text(contact.wa_id, t(lang, "paper_maker_link", { url }))];
}

/** Lesson planner: a private link to the plan for the class, subject and chapter ("lesson maths Fractions std 8"). */
async function lessonCommand(contact: Contact, teacher: Teacher, body: string, deps: EngineDeps): Promise<OutMsg[]> {
  if (!on("lesson_planner")) return [text(contact.wa_id, OFF)];
  const lang = contact.ui_lang;
  const now = (deps.now ?? (() => new Date()))();
  const arg = body.trim().replace(/^lessons?(\s+plan)?\b/i, "").trim();
  const { std, rest } = takeStandard(arg);
  let cls = "";
  if (!teacher.institution_id) {
    const a = lessonAccess(teacher, now);
    if (!a.allowed) {
      return [
        text(contact.wa_id, t(lang, a.reason === "need_pro" ? "lesson_planner_need_pro" : "lesson_planner_offer")),
      ];
    }
    const s = std ?? (teacher.standards.length === 1 ? String(teacher.standards[0]) : null);
    if (rest && !s) return [text(contact.wa_id, t(lang, "lesson_which_std"))];
    if (s) cls = `s:${s}`;
  } else if (teacher.current_division_id) {
    cls = `d:${teacher.current_division_id}`;
  }
  // "maths Fractions": the first word is the subject when it is one; the rest is the chapter.
  const words = rest.split(/\s+/).filter(Boolean);
  const first = words.length ? subjectFromText(words[0]) : null;
  const subject = first ?? "";
  const chapter = (first ? words.slice(1) : words).join(" ").slice(0, 80);
  const token = await deps.accounts.createDashboardToken(
    "teacher",
    teacher.id,
    contact.id,
    new Date(now.getTime() + DASHBOARD_DAYS * 864e5).toISOString(),
  );
  const q = new URLSearchParams({ t: token, api: deps.apiBase ?? "", view: "lesson" });
  if (cls) q.set("class", cls);
  if (subject) q.set("subject", subject);
  if (chapter) q.set("chapter", chapter);
  const url = `${deps.siteUrl ?? SITE}/paper-maker.html#${q}`;
  const what = [subject ? subjectLabel(lang, subject) : "", chapter].filter(Boolean).join(", ");
  return [text(contact.wa_id, t(lang, "lesson_link", { url, what: what ? ` · ${what}` : "" }))];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

async function emailCommand(contact: Contact, arg: string, deps: EngineDeps): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  if (arg.toLowerCase() === "off") {
    await deps.accounts.setEmail(contact.id, null);
    return [text(contact.wa_id, t(lang, "email_off"))];
  }
  if (!EMAIL_RE.test(arg) || arg.length > 120) return [text(contact.wa_id, t(lang, "email_invalid"))];
  if (!(await deps.accounts.getInstitutionByAdmin(contact.id))) {
    const teacher = await deps.repo.getTeacherByContact(contact.id);
    const now = (deps.now ?? (() => new Date()))();
    if (teacher && !teacher.institution_id && !teacherIsPro(teacher.plan, teacher.plan_until ?? null, now)) {
      return [text(contact.wa_id, t(lang, "dashboard_need_pro"))];
    }
  }
  await deps.accounts.setEmail(contact.id, arg.toLowerCase());
  return [text(contact.wa_id, t(lang, "email_saved", { email: arg.toLowerCase() }))];
}

function divisionList(divisions: Division[]): string {
  return divisions.map((d) => `${d.standard_label}${d.name}`).join(", ");
}

/** Find a student for a teacher: by division for school and college staff, by teacher for tuition. */
async function findStudent(teacher: Teacher, roll: string, deps: EngineDeps): Promise<Student | null> {
  if (teacher.institution_id) {
    return teacher.current_division_id
      ? await deps.accounts.getDivisionStudent(teacher.current_division_id, roll.toUpperCase())
      : null;
  }
  return await deps.repo.getStudent(teacher.id, roll.toUpperCase(), teacher.current_batch_id ?? null);
}

// ---------- engine ----------

async function fullReportTap(contact: Contact, copyId: string, deps: EngineDeps): Promise<OutMsg[]> {
  const parent = await deps.repo.getParentByContact(contact.id);
  const copy = /^[\w-]{1,64}$/.test(copyId) ? await deps.repo.getCopy(copyId) : null;
  if (!parent || !copy?.student_id) return [text(contact.wa_id, t(contact.ui_lang, "invalid"))];
  const mine = (await deps.repo.getParentsOfStudent(copy.student_id)).some((p) => p.parent.id === parent.id);
  if (!mine) return [text(contact.wa_id, t(contact.ui_lang, "invalid"))];
  await deps.repo.enqueue("send_report", { copy_id: copy.id, parent_id: parent.id, full: true });
  return [];
}

async function releaseTap(contact: Contact, paperId: string, deps: EngineDeps): Promise<OutMsg[]> {
  const lang = contact.ui_lang;
  const teacher = await deps.repo.getTeacherByContact(contact.id);
  const paper = /^[\w-]{1,64}$/.test(paperId) ? await deps.repo.getPaper(paperId) : null;
  const mine = teacher && paper && (paper.teacher_id === teacher.id || paper.teacher_id === teacher.class_owner_id);
  if (!mine) return [text(contact.wa_id, t(lang, "invalid"))];
  const r = await releaseReports(paper.id, deps.repo, (deps.now ?? (() => new Date()))());
  const subject = paper.subject_name ?? (paper.subject ? subjectName(lang, paper.subject) : t(lang, "the_test"));
  return [
    text(
      contact.wa_id,
      t(lang, r.sent ? "released" : "released_none", { n: r.sent, waiting: r.waiting, subject }) +
        (r.waiting ? `\n${t(lang, "released_waiting", { n: r.waiting })}` : ""),
    ),
  ];
}

export async function handleMessage(msg: InMsg, deps: EngineDeps): Promise<OutMsg[]> {
  const { repo } = deps;
  const contact = await repo.getOrCreateContact(msg.from, msg.profileName);
  const lang = contact.ui_lang;
  // When they last wrote: WhatsApp delivers our free-form messages for 24 hours after it (templates otherwise).
  await repo.updateContact(contact.id, { last_inbound_at: (deps.now ?? (() => new Date()))().toISOString() });
  // "Full report" on a report template: the report and voice note follow now that the 24 hours are open.
  if (msg.replyId?.startsWith("report:")) return await fullReportTap(contact, msg.replyId.slice(7), deps);
  // "Send to parents" for a class test, from the first-copy message or the morning reminder.
  if (msg.replyId?.startsWith("release:")) return await releaseTap(contact, msg.replyId.slice(8), deps);
  // A tapped menu row ("cmd:plans") or WhatsApp command ("/plans") works like the typed word.
  const tapped = msg.replyId?.startsWith("cmd:") ? msg.replyId.slice(4) : null;
  const body = (tapped ?? msg.text ?? "").trim().replace(/^\/(?=[a-z])/i, "");
  const lower = body.toLowerCase();

  // A parent join link can arrive at any point and always starts the parent flow.
  const join = body.match(/^join\s+([a-z0-9]{6,12})(?:\s+ref\s+([a-z0-9]{4,10}))?$/i);
  if (join) return await startParentJoin(contact, join[1].toLowerCase(), deps, join[2]?.toUpperCase());

  // School and college staff join with the staff code we give the institution.
  const staff = body.match(/^staff\s+([a-z0-9]{6})$/i);
  if (staff) return await staffJoin(contact, staff[1].toUpperCase(), deps);

  // A link to set a password for flairbary.in (teachers, parents, Principals and Heads of Department).
  if (/^(login|log in|sign ?in|password|website)$/i.test(body) && deps.loginLink && contact.role) {
    const { link } = await deps.loginLink(contact.id);
    return [text(contact.wa_id, t(lang, "login_link", { url: link }))];
  }

  // Principal or Head of Department: whole-institution analysis and dashboard.
  if (/^(school |college |department )?(report|dashboard)$/i.test(body)) {
    const inst = await deps.accounts.getInstitutionByAdmin(contact.id);
    if (inst) {
      if (/dashboard$/i.test(body)) return [await dashboardLink("institution", inst.id, contact, deps)];
      await repo.enqueue("institution_report", { institution_id: inst.id, contact_id: contact.id });
      return [];
    }
  }
  const email = body.match(/^email\s+(\S+)$/i);
  if (email && contact.role !== "parent") return await emailCommand(contact, email[1], deps);

  // Language pick from the very first menu.
  if (msg.replyId?.startsWith("ui_lang:")) {
    const l = msg.replyId.split(":")[1] as Lang;
    await repo.updateContact(contact.id, { ui_lang: l });
    contact.ui_lang = l;
    const pending = contact.state_data.pending_join as string | undefined;
    if (pending) {
      const ref = contact.state_data.pending_ref as string | undefined;
      await repo.updateContact(contact.id, { state: "pick_role", state_data: {} });
      contact.state = "pick_role";
      return await startParentJoin(contact, pending, deps, ref);
    }
    const hint = contact.state_data.role_hint as string | undefined;
    if (hint === "teacher") {
      await repo.updateContact(contact.id, { role: "teacher", state: "t_name", state_data: {} });
      return [text(contact.wa_id, t(l, "ask_teacher_name"))];
    }
    await repo.updateContact(contact.id, { state: "pick_role", state_data: {} });
    if (hint === "parent") return [text(contact.wa_id, t(l, "parent_need_link"))];
    if (hint === "school") return [text(contact.wa_id, t(l, "school_info"))];
    return [roleButtons(contact.wa_id, l)];
  }

  switch (contact.state) {
    case "new":
      // The first message may already say who they are ("Hi, I'm a parent" from the chat's starters).
      await repo.updateContact(contact.id, { state: "pick_ui_lang", state_data: { role_hint: roleHint(lower) } });
      return [langList(contact.wa_id, lang, "ui_lang", "pick_lang")];
    case "pick_ui_lang":
      return [langList(contact.wa_id, lang, "ui_lang", "pick_lang")];
    case "pick_role":
      if (msg.replyId === "role:teacher") {
        await repo.updateContact(contact.id, { role: "teacher", state: "t_name" });
        return [text(contact.wa_id, t(lang, "ask_teacher_name"))];
      }
      if (msg.replyId === "role:parent") {
        // Parents join through their class's link (or sign up on the website) so the child is linked to a class.
        return [text(contact.wa_id, t(lang, "parent_need_link"))];
      }
      if (msg.replyId === "role:school") return [text(contact.wa_id, t(lang, "school_info"))];
      return [roleButtons(contact.wa_id, lang)];
  }

  if (contact.role === "teacher") return await teacherFlow(contact, msg, body, lower, deps);
  if (contact.role === "parent") return await parentFlow(contact, msg, body, lower, deps);
  return [text(contact.wa_id, t(lang, "invalid"))];
}

function roleButtons(to: string, lang: Lang): OutMsg {
  return {
    kind: "buttons",
    to,
    body: t(lang, "pick_role"),
    buttons: [
      { id: "role:teacher", title: t(lang, "role_teacher") },
      { id: "role:parent", title: t(lang, "role_parent") },
      { id: "role:school", title: t(lang, "role_school") },
    ],
  };
}

// ---------- teacher ----------

async function teacherFlow(
  contact: Contact,
  msg: InMsg,
  body: string,
  lower: string,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo } = deps;
  const lang = contact.ui_lang;
  const to = contact.wa_id;
  const sd = contact.state_data;
  const now = deps.now ?? (() => new Date());

  switch (contact.state) {
    case "t_name": {
      if (!body) return [text(to, t(lang, "ask_teacher_name"))];
      await repo.updateContact(contact.id, { name: body.slice(0, 60), state: "t_town" });
      return [text(to, t(lang, "ask_town"))];
    }
    case "t_town": {
      if (!body) return [text(to, t(lang, "ask_town"))];
      await repo.updateContact(contact.id, { state: "t_boards", state_data: { ...sd, town: body.slice(0, 60) } });
      return [text(to, t(lang, "ask_boards"))];
    }
    case "t_boards": {
      const boards = parseNumberList(body).filter((n) => n >= 1 && n <= 3).map((n) => BOARDS[n - 1]);
      if (!boards.length) return [text(to, t(lang, "ask_boards"))];
      await repo.updateContact(contact.id, { state: "t_standards", state_data: { ...sd, boards } });
      return [text(to, t(lang, "ask_standards"))];
    }
    case "t_standards": {
      const stds = parseNumberList(body).filter((n) => n >= 5 && n <= 12);
      if (!stds.length) return [text(to, t(lang, "ask_standards"))];
      await repo.updateContact(contact.id, { state: "t_subjects", state_data: { ...sd, standards: stds } });
      return [text(to, t(lang, "ask_subjects", { list: subjectListText(lang) }))];
    }
    case "t_subjects": {
      const subs = parseNumberList(body).filter((n) => n >= 1 && n <= 8).map((n) => SUBJECTS[n - 1]);
      if (!subs.length) return [text(to, t(lang, "ask_subjects", { list: subjectListText(lang) }))];
      const teacher = await repo.createTeacher(contact.id, {
        town: (sd.town as string) ?? null,
        boards: (sd.boards as Board[]) ?? [],
        standards: (sd.standards as number[]) ?? [],
        subjects: subs,
      });
      await repo.updateContact(contact.id, { state: "t_ready", state_data: {} });
      const intro = readyText(contact, teacher.referral_code, teacher.consent_link_code, deps);
      return [await teacherMenu(contact, teacher, deps, intro)];
    }
  }

  // Ready teacher: commands and uploads.
  const teacher = await repo.getTeacherByContact(contact.id);
  if (!teacher) {
    await repo.updateContact(contact.id, { state: "t_name" });
    return [text(to, t(lang, "ask_teacher_name"))];
  }
  // Tuition: always working on one batch (a class with none gets one per standard).
  if (!teacher.institution_id && !teacher.current_batch_id) await ensureBatches(repo, teacher);
  // Tuition class staff work on the website, on the class's own roll list and papers.
  if (teacher.class_owner_id) return [text(to, t(lang, "staff_use_website"))];
  // School and college staff: access is paid per year (₹49), and each chooses 2 subjects.
  if (teacher.institution_id && deps.staff) {
    const st = seatState(await deps.staff.seatOf(teacher.id), now());
    if (!st.active && lower !== "help") {
      const inst = await deps.accounts.getInstitution(teacher.institution_id);
      return [
        text(to, t(lang, st.paid_until ? "staff_access_ended" : "staff_access_off", { school: inst?.name ?? "" })),
      ];
    }
    const pick = lower.match(/^(?:my\s+)?subjects?\s+(.+)$/);
    if (pick) {
      try {
        const r = await chooseSubjects(
          deps.staff,
          teacher,
          pick[1].split(/[\s,]+(?:and\s+)?/).map((x) => (/^[1-8]$/.test(x) ? SUBJECTS[Number(x) - 1] : x)),
          now(),
        );
        return [
          text(to, t(lang, "staff_subjects_saved", { list: r.subjects.join(", "), until: r.locked_until ?? "" })),
        ];
      } catch (e) {
        if (e instanceof AuthError) {
          return [
            text(to, e.status === 409 ? t(lang, "staff_subjects_locked", { list: st.subjects.join(", ") }) : e.message),
          ];
        }
        throw e;
      }
    }
    if (!st.subjects.length && (msg.type === "image" || msg.type === "document")) {
      return [text(to, t(lang, "staff_choose_subjects", { list: subjectListText(lang) }))];
    }
  }
  const open = sd.open as { type: "paper" | "key" | "copy"; id: string; roll?: string; pages: number } | undefined;

  if (msg.type === "image" || msg.type === "document") {
    if (!msg.mediaId) return [text(to, t(lang, "invalid"))];
    const caption = (msg.text ?? "").trim().toLowerCase();
    if (caption === "logo") {
      const pro = teacherIsPro(teacher.plan, teacher.plan_until ?? null, now()) ||
        Boolean(teacher.trial_until && new Date(teacher.trial_until) > now());
      if (!pro && !teacher.institution_id) return [text(to, t(lang, "logo_need_pro"))];
      // A school's logo is the office's: only its Principal or Head of Department changes it from here.
      if (teacher.institution_id) {
        const admin = await deps.accounts.getInstitutionByAdmin(contact.id);
        if (admin?.id !== teacher.institution_id) return [text(to, t(lang, "logo_school_office"))];
      }
      const logo = await deps.media.saveWhatsAppMedia(msg.mediaId, `logos/${teacher.id}`);
      if (teacher.institution_id) await deps.accounts.updateInstitution(teacher.institution_id, { logo_path: logo });
      else await repo.updateTeacher(teacher.id, { logo_path: logo });
      return [text(to, t(lang, "logo_saved"))];
    }
    if (teacher.institution_id && !teacher.current_division_id) return [text(to, t(lang, "need_division"))];
    const guided = sd.check as GuidedCheck | undefined;
    if (guided && !readableUpload(msg.mimeType)) return [text(to, t(lang, "check_bad_file"))];
    const path = await deps.media.saveWhatsAppMedia(msg.mediaId, `t/${teacher.id}`);
    // "Check a test": every file is a page of the question paper, then of the answer key.
    if (guided) return await guidedPage(contact, { kind: "teacher", teacher }, guided, path, msg.text ?? "", deps);

    if (caption === "paper") {
      const batch = teacher.current_batch_id ? await repo.getBatch(teacher.current_batch_id) : null;
      const paper = await repo.createPaper(teacher.id, {
        question_image_paths: [path],
        division_id: teacher.current_division_id ?? null,
        ...(batch ? { batch_id: batch.id, standard: batch.standard, board: batch.board } : {}),
      });
      await repo.updateContact(contact.id, { state_data: { open: { type: "paper", id: paper.id, pages: 1 } } });
      return [text(to, t(lang, "paper_started", { n: 1 }))];
    }
    if (caption === "key") {
      const paper = open?.type === "paper" || open?.type === "key"
        ? await repo.getPaper(open.id)
        : await repo.latestPaper(teacher.id, teacher.current_batch_id ?? null);
      if (!paper) return [text(to, t(lang, "need_paper"))];
      await repo.updatePaper(paper.id, { key_image_paths: [...paper.key_image_paths, path] });
      const n = paper.key_image_paths.length + 1;
      await repo.updateContact(contact.id, { state_data: { open: { type: "key", id: paper.id, pages: n } } });
      return [text(to, t(lang, "key_added", { n }))];
    }
    const roll = caption ? parseRoll(caption) : null;
    if (roll) {
      const paper = await repo.latestPaper(teacher.id, teacher.current_batch_id ?? null);
      if (!paper) return [text(to, t(lang, "need_paper"))];
      const student = teacher.current_division_id
        ? await deps.accounts.upsertDivisionStudent(teacher.current_division_id, roll, {
          board: paper.board,
          standard: paper.standard,
        })
        : await repo.upsertStudent(teacher.id, roll, paper.batch_id ?? teacher.current_batch_id ?? null, {
          board: paper.board,
          standard: paper.standard,
        });
      const copy = await repo.createCopy({
        uploaded_by: contact.id,
        source: "teacher",
        paper_id: paper.id,
        student_id: student.id,
        page_paths: [path],
      });
      await repo.updateContact(contact.id, {
        state_data: { open: { type: "copy", id: copy.id, roll, pages: 1 } },
      });
      return [text(to, t(lang, "copy_started", { roll, n: 1 }))];
    }
    // No caption: add to whatever is open.
    if (!open) return [text(to, t(lang, "need_roll"))];
    const pages = open.pages + 1;
    if (open.type === "copy") {
      const copy = await repo.getCopy(open.id);
      if (copy) await repo.updateCopy(copy.id, { page_paths: [...copy.page_paths, path] });
      await repo.updateContact(contact.id, { state_data: { open: { ...open, pages } } });
      return [text(to, t(lang, "copy_started", { roll: open.roll ?? "", n: pages }))];
    }
    const paper = await repo.getPaper(open.id);
    if (paper && open.type === "paper") {
      await repo.updatePaper(paper.id, { question_image_paths: [...paper.question_image_paths, path] });
    } else if (paper) {
      await repo.updatePaper(paper.id, { key_image_paths: [...paper.key_image_paths, path] });
    }
    await repo.updateContact(contact.id, { state_data: { open: { ...open, pages } } });
    return [text(to, t(lang, open.type === "paper" ? "paper_started" : "key_added", { n: pages }))];
  }

  if (isGreeting(lower)) {
    // "Hi, I'm a parent" from a teacher's number: say why it can't, then the menu.
    const intro = /\bparent\b|पालक|अभिभावक/.test(lower) ? t(lang, "teacher_not_parent") : hello(contact);
    return [await teacherMenu(contact, teacher, deps, intro)];
  }
  if (lower === "commands") return [text(to, t(lang, teacher.institution_id ? "help_staff" : "help_teacher"))];
  if (lower === "delete") {
    return [deleteConfirm(to, lang, teacher.institution_id || teacher.class_owner_id ? "staff" : "teacher")];
  }
  if (lower === "delete no") return [text(to, t(lang, "delete_kept"))];
  if (lower === "delete yes") {
    await repo.enqueue("delete_request", { contact_id: contact.id });
    return [text(to, t(lang, "delete_requested"))];
  }
  if (lower === "howto check") return [text(to, t(lang, "howto_check"))];
  if (/^(check|check a test|new test|test check)$/.test(lower)) return await checkStart(contact, teacher, deps);
  const me: CheckOwner = { kind: "teacher", teacher };
  if (msg.replyId?.startsWith("qsub:")) return await checkSubject(contact, me, msg.replyId.slice(5), deps);
  if (msg.replyId?.startsWith("check_key:")) return await checkKey(contact, me, msg.replyId.slice(10), deps);
  if (msg.replyId?.startsWith("check_scan:")) return await checkScan(contact, me, msg.replyId.slice(11), deps);
  // During "Check a test", a typed subject name answers "Which subject?".
  if ((sd.check as GuidedCheck | undefined)?.awaiting_subject && body) {
    return await checkSubject(contact, me, body, deps);
  }
  if (lower === "howto tests") return [text(to, t(lang, "howto_tests"))];
  if (lower === "class") return [await classPicker(contact, teacher, deps)];
  const cls = lower.match(/^class\s+(.+)$/);
  if (cls && teacher.institution_id) {
    const divisions = await deps.accounts.listDivisions(teacher.institution_id);
    const d = findDivision(divisions, cls[1]);
    if (!d) return [text(to, t(lang, "division_unknown", { list: divisionList(divisions) }))];
    await repo.updateTeacher(teacher.id, { current_division_id: d.id });
    return [text(
      to,
      t(lang, "division_set", {
        division: `${d.standard_label}${d.name}`,
        link: parentJoinLink(deps.businessNumber, d.join_code),
      }),
    )];
  }
  if (cls && !teacher.institution_id) {
    // Tuition: "class Std 9" switches batch.
    const owner = teacher.class_owner_id ?? teacher.id;
    const batches = await repo.listBatches(owner);
    const key = (x: string) => x.toLowerCase().replace(/\s+/g, "");
    const b = batches.find((x) => key(x.name) === key(cls[1])) ??
      batches.find((x) => key(x.name).includes(key(cls[1])) || (x.standard && key(cls[1]) === String(x.standard)));
    if (!b) return [text(to, t(lang, "batch_unknown", { list: batches.map((x) => x.name).join(", ") }))];
    await repo.updateTeacher(teacher.id, { current_batch_id: b.id });
    return [text(to, t(lang, "batch_set", { batch: b.name, link: parentJoinLink(deps.businessNumber, b.join_code) }))];
  }
  if (lower === "code") {
    if (!teacher.institution_id && teacher.current_batch_id) {
      const b = await repo.getBatch(teacher.current_batch_id);
      if (b) return [text(to, parentJoinLink(deps.businessNumber, b.join_code))];
    }
    if (teacher.institution_id) {
      const d = teacher.current_division_id ? await deps.accounts.getDivision(teacher.current_division_id) : null;
      if (!d) return [text(to, t(lang, "need_division"))];
      return [text(to, parentJoinLink(deps.businessNumber, d.join_code))];
    }
    return [text(to, readyText(contact, teacher.referral_code, teacher.consent_link_code, deps))];
  }
  if (lower === "dashboard") {
    // The private dashboard (and its Monday email) is for Teacher Pro and for school and college teachers.
    if (!teacher.institution_id && !teacherIsPro(teacher.plan, teacher.plan_until ?? null, now())) {
      return [text(to, t(lang, "dashboard_need_pro"))];
    }
    return [await dashboardLink("teacher", teacher.id, contact, deps)];
  }
  if (/^(paper ?maker|make (a )?paper|papers)$/.test(lower)) return await paperMakerCommand(contact, teacher, deps);
  if (/^(scan|scan cop(y|ies)|scanner)$/.test(lower)) {
    if (!on("scanner")) return [text(contact.wa_id, OFF)];
    return await scanCommand(contact, teacher, deps);
  }
  const copyCmd = lower.match(/^copy\s+(\S+)$/);
  if (copyCmd) {
    const st = await findStudent(teacher, copyCmd[1], deps);
    return [text(to, await keptCopyLinks(st ? [st.id] : [], lang, deps))];
  }
  if (lower === "buy paper maker" && !teacher.institution_id) {
    await repo.enqueue("send_teacher_pro", { teacher_id: teacher.id, contact_id: contact.id, plan: "paper_maker" });
    return [];
  }
  if (/^buy (the )?lesson ?planner$/.test(lower) && !teacher.institution_id) {
    await repo.enqueue("send_teacher_pro", { teacher_id: teacher.id, contact_id: contact.id, plan: "lesson_planner" });
    return [];
  }
  if (lower === "pro" && !teacher.institution_id) {
    await repo.enqueue("send_teacher_pro", { teacher_id: teacher.id, contact_id: contact.id });
    return [];
  }
  if (/^(lesson|lesson plan|lessons)\b/.test(lower)) return await lessonCommand(contact, teacher, body, deps);
  if (deps.practice && /^(taught|test|exact)\b/.test(lower)) {
    return await teacherPracticeCommand(teacher, body, lang, to, now(), deps);
  }
  if (lower === "sheet") {
    const paper = await repo.latestPaper(teacher.id, teacher.current_batch_id ?? null);
    if (!paper) return [text(to, t(lang, "need_paper"))];
    await repo.enqueue("class_sheet", { paper_id: paper.id, teacher_id: teacher.id, contact_id: contact.id });
    return [];
  }
  if (lower === "done") {
    if (!open) return [text(to, t(lang, "nothing_open"))];
    await repo.updateContact(contact.id, { state_data: {} });
    if (open.type === "copy") {
      const blocked = await checkCopyLimit(teacher, open.id, open.roll ?? "", deps);
      if (blocked) return [text(to, blocked)];
      await repo.updateCopy(open.id, { status: "queued" });
      await repo.enqueue("mark_copy", { copy_id: open.id });
      const batch = (await repo.getCopy(open.id))?.priority === "batch";
      return [
        text(to, t(lang, batch ? "copy_queued_free" : "copy_done", { roll: open.roll ?? "", pages: open.pages })),
      ];
    }
    // A key added to a paper: read it again with the key, even if the questions were approved.
    await repo.enqueue("draft_scheme", {
      paper_id: open.id,
      teacher_contact_id: contact.id,
      force: open.type === "key",
    });
    return [text(to, t(lang, "paper_done"))];
  }
  if (msg.replyId?.startsWith("scheme_ok:")) {
    const paperId = msg.replyId.split(":")[1];
    await repo.updatePaper(paperId, { scheme_approved: true });
    return [text(to, "✅")];
  }
  const ok = lower.match(/^ok\s+(\S+)$/);
  if (ok) {
    const student = await findStudent(teacher, ok[1], deps);
    const copy = student ? await repo.latestCopyForStudent(student.id) : null;
    if (!copy?.result) return [text(to, t(lang, "fix_bad"))];
    for (const m of copy.result.marks) m.needs_teacher = false;
    copy.result.needs_teacher = false;
    await repo.updateCopy(copy.id, { result: copy.result, status: "done" });
    await repo.enqueue("send_report", { copy_id: copy.id });
    return [text(to, "✅")];
  }
  if (lower.startsWith("fix")) {
    const fix = parseFix(body);
    if (!fix) return [text(to, t(lang, "fix_bad"))];
    return await applyFix(contact, teacher, fix, deps);
  }
  return [await teacherMenu(contact, teacher, deps, t(lang, "menu_unknown"))];
}

/** "Which class?": the school's classes or the tuition's batches as a tap list (WhatsApp lists hold 10). */
async function classPicker(contact: Contact, teacher: Teacher, deps: EngineDeps): Promise<OutMsg> {
  const lang = contact.ui_lang;
  const names = teacher.institution_id
    ? (await deps.accounts.listDivisions(teacher.institution_id)).map((d) => `${d.standard_label}${d.name}`)
    : (await deps.repo.listBatches(teacher.class_owner_id ?? teacher.id)).map((b) => b.name);
  if (names.length > 10 || names.length === 0) {
    return text(
      contact.wa_id,
      t(lang, teacher.institution_id ? "division_unknown" : "batch_unknown", {
        list: names.join(", "),
      }),
    );
  }
  return {
    kind: "list",
    to: contact.wa_id,
    body: t(lang, "pick_class"),
    button: t(lang, "pick_class_btn"),
    rows: names.map((n) => ({ id: `cmd:class ${n}`, title: n.slice(0, 24) })),
  };
}

/**
 * Copies of students without a paid plan count towards the monthly limit. Returns a message when blocked.
 * divisionId: the class the copy belongs to (the teacher's current class unless given, e.g. a scan session's class).
 */
export async function checkCopyLimit(
  teacher: Teacher,
  copyId: string,
  roll: string,
  deps: Pick<EngineDeps, "repo" | "accounts" | "now"> & { businessNumber?: string },
  divisionId: string | null = teacher.current_division_id ?? null,
): Promise<string | null> {
  const { repo, accounts } = deps;
  const copy = await repo.getCopy(copyId);
  if (!copy?.student_id) return null;
  if (await accounts.studentHasPlan(copy.student_id)) {
    await repo.updateCopy(copyId, { priority: "instant" });
    return null;
  }
  const now = (deps.now ?? (() => new Date()))();
  const lang = (await repo.getContact(teacher.contact_id))?.ui_lang ?? "en";
  let scope: string;
  let allowance: number;
  let more: string;
  let instTrial = false;
  if (teacher.institution_id && divisionId) {
    const inst = await accounts.getInstitution(teacher.institution_id);
    const d = await accounts.getDivision(divisionId);
    const { paying } = await accounts.divisionPaying(divisionId);
    scope = `division:${divisionId}`;
    instTrial = Boolean(inst?.trial_until && new Date(inst.trial_until) > now);
    allowance = instTrial ? DIVISION_CAP[inst?.kind ?? "school"] : divisionAllowance(inst?.kind ?? "school", paying);
    more = t(lang, "quota_more_division", {
      link: d && deps.businessNumber ? parentJoinLink(deps.businessNumber, d.join_code) : "",
    });
  } else {
    scope = `teacher:${teacher.id}`;
    allowance = teacherAllowance(teacher.plan, teacher.plan_until ?? null, now);
    more = t(lang, "quota_more_teacher");
  }
  const used = await accounts.countQuotaCopies(scope, monthStartIST(now));
  if (used >= allowance) {
    await repo.updateCopy(copyId, { status: "over_limit" });
    return t(lang, "quota_reached", { n: allowance, roll, more });
  }
  // Students without a plan are checked too, in batch mode (half the AI cost, results within 24 hours).
  // Free web trials are checked straight away, so the teacher sees results the same day.
  const onTrial = instTrial || Boolean(teacher.trial_until && new Date(teacher.trial_until) > now);
  await repo.updateCopy(copyId, { quota_scope: scope, priority: onTrial ? "instant" : "batch" });
  return null;
}

function readyText(contact: Contact, ref: string, consentCode: string, deps: EngineDeps): string {
  return t(contact.ui_lang, "teacher_ready", {
    name: contact.name ?? "",
    ref,
    parentLink: parentJoinLink(deps.businessNumber, consentCode),
  });
}

async function applyFix(
  contact: Contact,
  teacher: Teacher,
  fix: { roll: string; q: string; mark: number; reason: string },
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo } = deps;
  const lang = contact.ui_lang;
  const teacherId = teacher.id;
  const student = await findStudent(teacher, fix.roll, deps);
  const copy = student ? await repo.latestCopyForStudent(student.id) : null;
  const item = copy?.result?.marks.find((m) => m.q.toLowerCase().replace(/^q/, "") === fix.q.replace(/^q/, ""));
  if (!copy || !copy.result || !item) return [text(contact.wa_id, t(lang, "fix_bad"))];

  const mark = Math.max(0, Math.min(item.max, fix.mark));
  const wasWaiting = Boolean(copy.result.needs_teacher);
  const aiMark = item.awarded;
  item.awarded = mark;
  item.needs_teacher = false;
  const total = copy.result.marks.reduce((s, m) => s + m.awarded, 0);
  copy.result.total = total;
  copy.result.needs_teacher = copy.result.marks.some((m) => m.needs_teacher);
  const again = !wasWaiting && copy.status === "done" && aiMark !== mark &&
    correctedReportDue(copy.result, (deps.now ?? (() => new Date()))());
  await repo.updateCopy(copy.id, {
    result: copy.result,
    total,
    ...(wasWaiting && !copy.result.needs_teacher ? { status: "done" } : {}),
  });

  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const scheme = paper?.scheme?.find((s) => s.q.toLowerCase().replace(/^q/, "") === fix.q.replace(/^q/, ""));
  const reading = copy.reading_a?.find((r) => r.q.toLowerCase().replace(/^q/, "") === fix.q.replace(/^q/, ""));

  // Respect parents who opted out of learning.
  const parents = student ? await repo.getParentsOfStudent(student.id) : [];
  const optedOut = parents.some((p) => p.learning_opt_out);
  if (!optedOut) {
    await repo.saveCorrection({
      copy_id: copy.id,
      teacher_id: teacherId,
      board: paper?.board ?? null,
      standard: paper?.standard ?? null,
      subject: paper?.subject ?? null,
      question_type: scheme?.type ?? "short",
      question_text: scheme?.question ?? "",
      student_answer_text: reading?.text ?? "",
      ai_mark: aiMark,
      correct_mark: mark,
      max_mark: item.max,
      reason: fix.reason,
    });
  }
  if (!optedOut && fix.reason && aiMark !== mark) {
    await repo.enqueue("learn_from_fix", { teacher_id: teacherId, reason: fix.reason, ai_mark: aiMark, mark });
  }
  // One report, when the last doubtful answer is settled; not again for each later change.
  if (wasWaiting && !copy.result.needs_teacher) await repo.enqueue("send_report", { copy_id: copy.id });
  if (again) await repo.enqueue("send_report", { copy_id: copy.id }, CORRECTED_REPORT_DELAY_S);
  return [text(contact.wa_id, t(lang, "fix_saved", { roll: fix.roll, q: fix.q, mark }))];
}

// ---------- school and college staff ----------

async function staffJoin(contact: Contact, staffCode: string, deps: EngineDeps): Promise<OutMsg[]> {
  const { repo, accounts } = deps;
  const lang = contact.ui_lang;
  const inst = await accounts.getInstitutionByStaffCode(staffCode);
  if (!inst) return [text(contact.wa_id, t(lang, "unknown_code"))];
  if (contact.role === "parent") return [text(contact.wa_id, t(lang, "parent_not_staff"))];
  let teacher = await repo.getTeacherByContact(contact.id);
  if (!teacher) teacher = await repo.createTeacher(contact.id, { institution_id: inst.id });
  else await repo.updateTeacher(teacher.id, { institution_id: inst.id, current_division_id: null });
  await repo.updateContact(contact.id, { role: "teacher", state: "t_ready", state_data: {} });
  const divisions = await accounts.listDivisions(inst.id);
  const out = [text(contact.wa_id, t(lang, "staff_joined", { school: inst.name, list: divisionList(divisions) }))];
  if (deps.staff) {
    await deps.staff.saveSeat(teacher.id, { institution_id: inst.id }, {});
    const st = seatState(await deps.staff.seatOf(teacher.id), (deps.now ?? (() => new Date()))());
    out.push(text(
      contact.wa_id,
      t(lang, st.active ? "staff_choose_subjects" : "staff_access_off", {
        school: inst.name,
        list: subjectListText(lang),
      }),
    ));
  }
  return out;
}

// ---------- parent ----------

type JoinState = {
  teacher_id?: string;
  batch_id?: string; // tuition: the batch whose join link was used (or the one the parent picked)
  division_id?: string;
  ref_parent_id?: string | null;
  consent_at?: string;
  roll?: string;
  child_name?: string | null;
  board?: Board;
  same_as?: string; // student id of the same child under another class
  student_id?: string;
};

async function startParentJoin(contact: Contact, code: string, deps: EngineDeps, ref?: string): Promise<OutMsg[]> {
  const { repo, accounts } = deps;
  // A batch's own join code, the tuition class's older code (the parent then picks the batch), or a division's.
  const batch = await repo.getBatchByJoinCode(code);
  const teacher = batch ? await repo.getTeacher(batch.teacher_id) : await repo.getTeacherByConsentCode(code);
  const division = teacher ? null : await accounts.getDivisionByJoinCode(code);
  if (!teacher && !division) return [text(contact.wa_id, t(contact.ui_lang, "unknown_code"))];
  if (contact.role === "teacher") return [text(contact.wa_id, t(contact.ui_lang, "teacher_not_parent"))];
  if (contact.state === "new" || contact.state === "pick_ui_lang") {
    // Ask for a language first, then come back here.
    await repo.updateContact(contact.id, {
      state: "pick_ui_lang",
      state_data: { pending_join: code, pending_ref: ref ?? null },
    });
    return [langList(contact.wa_id, contact.ui_lang, "ui_lang", "pick_lang")];
  }
  const referrer = ref ? await accounts.getParentByReferralCode(ref) : null;
  const self = await repo.getParentByContact(contact.id);
  const state: JoinState = teacher
    ? { teacher_id: teacher.id, ...(batch ? { batch_id: batch.id } : {}) }
    : { division_id: division!.id };
  state.ref_parent_id = referrer && referrer.id !== self?.id ? referrer.id : null;
  await repo.updateContact(contact.id, { role: "parent", state: "p_consent", state_data: state });
  return [{
    kind: "buttons",
    to: contact.wa_id,
    body: t(contact.ui_lang, "consent"),
    buttons: [
      { id: "consent:yes", title: t(contact.ui_lang, "agree").slice(0, 20) },
      { id: "consent:no", title: t(contact.ui_lang, "disagree").slice(0, 20) },
    ],
  }];
}

/** Subjects offered to this child: the 8 school subjects, or the degree course's subjects. */
async function courseList(sd: JoinState, deps: EngineDeps): Promise<{ track: "school" | "degree"; course: string[] }> {
  if (!sd.division_id) return { track: "school", course: [] };
  const d = await deps.accounts.getDivision(sd.division_id);
  const inst = d ? await deps.accounts.getInstitution(d.institution_id) : null;
  if (!d || inst?.kind !== "degree") return { track: "school", course: [] };
  return { track: "degree", course: await deps.accounts.courseSubjects(inst.id, d.standard_label) };
}

function subjectsPrompt(to: string, lang: Lang, track: "school" | "degree", course: string[]): OutMsg {
  const body = track === "degree"
    ? t(lang, "ask_course_subjects", { list: course.map((c, i) => `${i + 1}. ${c}`).join("\n") })
    : t(lang, "ask_plan_subjects", { list: subjectListText(lang) });
  // Most parents want every subject: one tap instead of typing *all*.
  return { kind: "buttons", to, body, buttons: [{ id: "cmd:all", title: t(lang, "btn_all_subjects") }] };
}

/** Creates the student record and the consent link, then asks for subjects. */
async function finishChild(
  contact: Contact,
  sd: JoinState,
  fields: Partial<Student>,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo, accounts } = deps;
  const parent = await repo.getOrCreateParent(contact.id);
  const { track, course } = await courseList(sd, deps);
  let student: Student;
  if (sd.division_id) {
    const d = await accounts.getDivision(sd.division_id);
    const std = d ? Number.parseInt(d.standard_label, 10) : NaN;
    student = await accounts.upsertDivisionStudent(sd.division_id, sd.roll!, {
      ...fields,
      track,
      standard: track === "school" && std >= 5 && std <= 12 ? std : fields.standard ?? null,
      standard_label: d?.standard_label ?? null,
    });
  } else {
    const batch = sd.batch_id ? await repo.getBatch(sd.batch_id) : null;
    student = await repo.upsertStudent(sd.teacher_id!, sd.roll!, batch?.id ?? null, {
      ...fields,
      ...(batch?.standard ? { standard: batch.standard } : {}),
    });
  }
  let childRef: string | null = null;
  if (sd.same_as) {
    const prior = (await repo.getParentLinks(parent.id)).find((l) => l.student.id === sd.same_as);
    childRef = prior?.child_ref ?? sd.same_as;
  }
  await repo.linkParentStudent(parent.id, student.id, {
    consent_at: sd.consent_at,
    consent_text_version: CONSENT_VERSION,
    subjects: [],
    child_ref: childRef,
    referred_by_parent: sd.ref_parent_id ?? null,
    joined_via: "link",
  });
  await repo.updateContact(contact.id, { state: "p_subjects", state_data: { ...sd, student_id: student.id } });
  return [subjectsPrompt(contact.wa_id, contact.ui_lang, track, course)];
}

/** The end of joining: welcome with the menu (and the half-price offer for a second class of the same child). */
async function parentJoined(
  contact: Contact,
  parentId: string,
  studentId: string | undefined,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo, accounts } = deps;
  await repo.updateContact(contact.id, { state: "p_ready", state_data: {} });
  const subscribed = await accounts.parentHasPlan(parentId);
  const added = (await repo.getParentLinks(parentId)).find((x) => x.student.id === studentId);
  if (added?.child_ref && subscribed) {
    // Same child, second class, while a plan is running: offer the half-price add-on.
    await repo.enqueue("send_plans", { contact_id: contact.id, parent_id: parentId, student_id: added.student.id });
  }
  return [parentMenu(contact, subscribed, deps, t(contact.ui_lang, "parent_ready"))];
}

async function parentFlow(
  contact: Contact,
  msg: InMsg,
  body: string,
  lower: string,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo, accounts } = deps;
  const lang = contact.ui_lang;
  const to = contact.wa_id;
  const sd = contact.state_data as JoinState & Record<string, unknown>;
  const now = (deps.now ?? (() => new Date()))();

  switch (contact.state) {
    case "p_consent": {
      if (msg.replyId === "consent:yes") {
        // An older class link with several batches: ask which batch the child is in.
        if (sd.teacher_id && !sd.batch_id) {
          const batches = await repo.listBatches(sd.teacher_id);
          if (batches.length === 1) sd.batch_id = batches[0].id;
          else if (batches.length > 1) {
            await repo.updateContact(contact.id, {
              state: "p_batch",
              state_data: { ...sd, consent_at: now.toISOString() },
            });
            return [batchList(to, lang, batches)];
          }
        }
        await repo.updateContact(contact.id, {
          state: "p_roll",
          state_data: { ...sd, consent_at: now.toISOString() },
        });
        return [text(to, t(lang, "ask_roll"))];
      }
      if (msg.replyId === "consent:no") {
        const hasLinks = (await repo.getParentByContact(contact.id)) !== null;
        await repo.updateContact(
          contact.id,
          hasLinks ? { state: "p_ready", state_data: {} } : { state: "new", role: null, state_data: {} },
        );
        return [text(to, t(lang, "consent_declined"))];
      }
      return [text(to, t(lang, "invalid"))];
    }
    case "p_batch": {
      const batches = sd.teacher_id ? await repo.listBatches(sd.teacher_id) : [];
      const picked = batches.find((b) => msg.replyId === `batch:${b.id}`) ??
        batches.find((b) => b.name.toLowerCase() === body.toLowerCase());
      if (!picked) return [batchList(to, lang, batches)];
      await repo.updateContact(contact.id, { state: "p_roll", state_data: { ...sd, batch_id: picked.id } });
      return [text(to, t(lang, "ask_roll"))];
    }
    case "p_roll": {
      const roll = parseRoll(body);
      if (!roll) return [text(to, t(lang, "ask_roll"))];
      const parent = await repo.getParentByContact(contact.id);
      const prior = parent ? (await repo.getParentLinks(parent.id))[0] : undefined;
      if (prior) {
        // The same child may already be with us through a tuition class or school.
        await repo.updateContact(contact.id, { state: "p_same_child", state_data: { ...sd, roll } });
        return [{
          kind: "buttons",
          to,
          body: t(lang, "same_child", { name: prior.student.display_name ?? `roll ${prior.student.roll_no}` }),
          buttons: [
            { id: `same:${prior.student.id}`, title: t(lang, "btn_same_child").slice(0, 20) },
            { id: "same:no", title: t(lang, "btn_other_child").slice(0, 20) },
          ],
        }];
      }
      await repo.updateContact(contact.id, { state: "p_name", state_data: { ...sd, roll } });
      return [text(to, t(lang, "ask_child_name"))];
    }
    case "p_same_child": {
      const pick = msg.replyId?.startsWith("same:") ? msg.replyId.slice(5) : null;
      if (!pick) return [text(to, t(lang, "invalid"))];
      if (pick === "no") {
        await repo.updateContact(contact.id, { state: "p_name", state_data: sd });
        return [text(to, t(lang, "ask_child_name"))];
      }
      const prior = await repo.getStudentById(pick);
      return await finishChild(contact, { ...sd, same_as: pick }, {
        display_name: prior?.display_name ?? null,
        board: prior?.board ?? null,
        standard: prior?.standard ?? null,
      }, deps);
    }
    case "p_name": {
      const name = lower === "skip" ? null : body.split(/\s+/)[0]?.slice(0, 30) ?? null;
      const { track } = await courseList(sd, deps);
      if (track === "degree") return await finishChild(contact, sd, { display_name: name }, deps);
      await repo.updateContact(contact.id, { state: "p_board", state_data: { ...sd, child_name: name } });
      return [{
        kind: "buttons",
        to,
        body: t(lang, "ask_board"),
        buttons: [
          { id: "board:STATE", title: t(lang, "board_state") },
          { id: "board:CBSE", title: t(lang, "board_cbse") },
          { id: "board:ICSE", title: t(lang, "board_icse") },
        ],
      }];
    }
    case "p_board": {
      const b = msg.replyId?.startsWith("board:") ? (msg.replyId.split(":")[1] as Board) : null;
      if (!b) return [text(to, t(lang, "ask_board"))];
      if (sd.division_id) {
        const d = await accounts.getDivision(sd.division_id);
        const std = d ? Number.parseInt(d.standard_label, 10) : NaN;
        if (std >= 5 && std <= 12) {
          return await finishChild(contact, sd, { display_name: sd.child_name ?? null, board: b }, deps);
        }
      }
      // A tuition batch knows its standard.
      const batch = sd.batch_id ? await repo.getBatch(sd.batch_id) : null;
      if (batch?.standard) {
        return await finishChild(contact, sd, {
          display_name: sd.child_name ?? null,
          board: b,
          standard: batch.standard,
        }, deps);
      }
      await repo.updateContact(contact.id, { state: "p_standard", state_data: { ...sd, board: b } });
      return [text(to, t(lang, "ask_standard"))];
    }
    case "p_standard": {
      const std = Number(body);
      if (!Number.isInteger(std) || std < 5 || std > 12) return [text(to, t(lang, "ask_standard"))];
      return await finishChild(contact, sd, {
        display_name: sd.child_name ?? null,
        board: sd.board ?? null,
        standard: std,
      }, deps);
    }
    case "p_subjects": {
      const parent = await repo.getOrCreateParent(contact.id);
      const links = await repo.getParentLinks(parent.id);
      const studentId = sd.student_id ?? links[0]?.student.id;
      const link = links.find((l) => l.student.id === studentId);
      const degree = link?.student.track === "degree";
      if (degree) {
        const d = link?.student.division_id ? await accounts.getDivision(link.student.division_id) : null;
        const course = d ? await accounts.courseSubjects(d.institution_id, d.standard_label) : [];
        let chosen: string[];
        if (lower === "all" || course.length <= 4) chosen = [...course];
        else {
          const nums = parseNumberList(body).filter((n) => n >= 1 && n <= course.length);
          if (nums.length !== 4) return [subjectsPrompt(to, lang, "degree", course)];
          chosen = nums.map((n) => course[n - 1]);
        }
        if (studentId) await repo.updateParentLink(parent.id, studentId, { course_subjects: chosen });
      } else {
        let subs: Subject[];
        if (lower === "all") subs = [...SUBJECTS];
        else {
          const nums = parseNumberList(body).filter((n) => n >= 1 && n <= 8);
          if (nums.length !== 4) return [subjectsPrompt(to, lang, "school", [])];
          subs = nums.map((n) => SUBJECTS[n - 1]);
        }
        if (studentId) await repo.updateParentLink(parent.id, studentId, { subjects: subs });
      }
      if (sd.change) {
        // Changed from the menu: done, no more questions.
        await repo.updateContact(contact.id, { state: "p_ready", state_data: {} });
        return [text(to, t(lang, "subjects_saved"))];
      }
      await repo.updateContact(contact.id, { state: "p_report_lang", state_data: { student_id: studentId } });
      return [langList(to, lang, "report_lang", "ask_report_lang")];
    }
    case "p_report_lang": {
      const l = msg.replyId?.startsWith("report_lang:") ? (msg.replyId.split(":")[1] as Lang) : null;
      if (!l) return [langList(to, lang, "report_lang", "ask_report_lang")];
      const parent = await repo.getOrCreateParent(contact.id);
      // One question for both: reports and voice notes in the same language (*language* changes it later).
      await repo.updateParent(parent.id, { report_lang: l, voice_lang: l });
      if (!sd.student_id) {
        await repo.updateContact(contact.id, { state: "p_ready", state_data: {} });
        return [text(to, t(lang, "lang_saved", { lang: LANG_NAMES[l] }))];
      }
      return await parentJoined(contact, parent.id, sd.student_id, deps);
    }
    case "p_voice_lang": {
      // Older chats that were mid-way when the two language questions became one.
      const l = msg.replyId?.startsWith("voice_lang:") ? (msg.replyId.split(":")[1] as Lang) : null;
      if (!l) return [langList(to, lang, "voice_lang", "ask_voice_lang")];
      const parent = await repo.getOrCreateParent(contact.id);
      await repo.updateParent(parent.id, { voice_lang: l });
      return await parentJoined(contact, parent.id, sd.student_id, deps);
    }
  }

  // Ready parent.
  const parent = await repo.getOrCreateParent(contact.id);
  const open = sd.open as { id: string; pages: number } | undefined;
  const links = await repo.getParentLinks(parent.id);
  const link = links[0];
  // Study helper, voice notes, referrals, storage and the dashboard need any active plan;
  // full reports and uploads are per class (a second class needs the half-price add-on).
  const subscribed = link ? await accounts.parentHasPlan(parent.id) : false;

  // "Check a test", step by step: which child, the question paper, the answer key, then a scanner link.
  const guided = sd.check as GuidedCheck | undefined;
  const guidedLink = guided?.student_id ? links.find((l) => l.student.id === guided.student_id) : undefined;
  const mine: CheckOwner | null = guidedLink ? { kind: "parent", parentId: parent.id, link: guidedLink } : null;
  if (/^(check|check a test|new test|test check)$/.test(lower)) {
    return await parentCheckStart(contact, parent.id, links, deps);
  }
  if (msg.replyId?.startsWith("pc:")) {
    const l = links.find((x) => x.student.id === msg.replyId!.slice(3));
    if (!l) return [text(to, t(lang, "invalid"))];
    return await parentCheckChild(contact, parent.id, l, deps);
  }
  if (mine) {
    if (msg.replyId?.startsWith("qsub:")) return await checkSubject(contact, mine, msg.replyId.slice(5), deps);
    if (msg.replyId?.startsWith("check_key:")) return await checkKey(contact, mine, msg.replyId.slice(10), deps);
    if (msg.replyId?.startsWith("check_scan:")) return await checkScan(contact, mine, msg.replyId.slice(11), deps);
    if (guided?.awaiting_subject && body && msg.type === "text") return await checkSubject(contact, mine, body, deps);
    if (msg.type === "image" || msg.type === "document") {
      if (!msg.mediaId) return [text(to, t(lang, "invalid"))];
      if (!readableUpload(msg.mimeType)) return [text(to, t(lang, "check_bad_file"))];
      const path = await deps.media.saveWhatsAppMedia(msg.mediaId, `p/${parent.id}`);
      return await guidedPage(contact, mine, guided!, path, msg.text ?? "", deps);
    }
  }

  if (msg.type === "image" || msg.type === "document") {
    if (!msg.mediaId || !link) return [text(to, t(lang, "invalid"))];
    if (!(await repo.hasActiveSubscription(parent.id, link.student.id))) return [text(to, t(lang, "need_plan"))];
    const path = await deps.media.saveWhatsAppMedia(msg.mediaId, `p/${parent.id}`);
    const caption = (msg.text ?? "").trim();
    const degree = link.student.track === "degree";
    const subject = !degree && caption ? subjectFromText(caption) : null;
    const courseSubject = degree && caption
      ? (link.course_subjects ?? []).find((c) => c.toLowerCase() === caption.toLowerCase()) ?? null
      : null;
    const mini = sd.mini as { id: string } | undefined;
    if (!subject && !courseSubject && mini && !open && deps.practice) {
      // Photos of this week's mini-test answers.
      const mt = await deps.practice.getMiniTest(mini.id);
      if (mt && mt.status === "sent") {
        const school = (SUBJECTS as string[]).includes(mt.subject_key);
        const copy = await repo.createCopy({
          uploaded_by: contact.id,
          source: "parent",
          student_id: mt.student_id,
          subject: school ? mt.subject_key as Subject : null,
          subject_name: school ? null : mt.subject_key,
          page_paths: [path],
          mini_test_id: mt.id,
        });
        await deps.practice.updateMiniTest(mt.id, { status: "submitted", copy_id: copy.id });
        await repo.updateContact(contact.id, { state_data: { open: { id: copy.id, pages: 1 } } });
        const st = await repo.getStudentById(mt.student_id);
        return [text(to, t(lang, "copy_started", { roll: st?.roll_no ?? "", n: 1 }))];
      }
    }
    if (subject || courseSubject) {
      if (subject && !link.subjects.includes(subject)) return [subjectsPrompt(to, lang, "school", [])];
      // A test the parent sends counts in the child's tests for the month (Basic 4, Complete 10, add-on +25).
      if (!on("parent_tests")) return [text(to, OFF)];
      const plan = deps.practice ? await deps.practice.planOf(parent.id, link.student.id) : null;
      const scope = `parent:${parent.id}:${link.student.id}`;
      if (plan) {
        const nowD = (deps.now ?? (() => new Date()))();
        const allowed = parentUploads(plan, link.tests_addon_until, nowD);
        if ((await accounts.countQuotaCopies(scope, monthStartIST(nowD))) >= allowed) {
          return [
            text(
              to,
              t(lang, "tests_used_up", { n: allowed, rupees: TESTS_ADDON.paise / 100, more: TESTS_ADDON.tests }),
            ),
          ];
        }
      }
      const copy = await repo.createCopy({
        uploaded_by: contact.id,
        source: "parent",
        student_id: link.student.id,
        subject,
        subject_name: courseSubject,
        page_paths: [path],
      });
      if (plan) await repo.updateCopy(copy.id, { quota_scope: scope });
      await repo.updateContact(contact.id, { state_data: { open: { id: copy.id, pages: 1 } } });
      return [text(to, t(lang, "copy_started", { roll: link.student.roll_no, n: 1 }))];
    }
    if (!open) return [text(to, t(lang, "need_caption_subject"))];
    const copy = await repo.getCopy(open.id);
    if (copy) await repo.updateCopy(copy.id, { page_paths: [...copy.page_paths, path] });
    await repo.updateContact(contact.id, { state_data: { open: { ...open, pages: open.pages + 1 } } });
    return [text(to, t(lang, "copy_started", { roll: link.student.roll_no, n: open.pages + 1 }))];
  }

  if (msg.type === "audio") {
    if (!subscribed || !msg.mediaId) return [text(to, t(lang, "need_plan"))];
    const audio = await deps.media.saveWhatsAppMedia(msg.mediaId, `a/${parent.id}`);
    await repo.enqueue("assistant_reply", {
      contact_id: contact.id,
      parent_id: parent.id,
      text: "",
      audio_path: audio,
      want_voice: true,
    });
    return [];
  }

  if (lower === "done" && open) {
    await repo.updateContact(contact.id, { state_data: {} });
    await repo.updateCopy(open.id, { status: "queued" });
    await repo.enqueue("mark_copy", { copy_id: open.id });
    return [text(to, t(lang, "copy_done", { roll: "", pages: open.pages }))];
  }
  if (isGreeting(lower)) return [parentMenu(contact, subscribed, deps, hello(contact))];
  if (lower === "commands") return [text(to, t(lang, "help_parent"))];
  if (lower === "howto ask") return [text(to, t(lang, "howto_ask"))];
  if (lower === "howto send") return [text(to, t(lang, "howto_send"))];
  if (lower === "account") return [text(to, t(lang, "account_info"))];
  if (lower === "privacy") return [text(to, t(lang, "privacy_info"))];
  if (lower === "howto free") {
    return [{
      kind: "buttons",
      to,
      body: t(lang, "howto_free"),
      buttons: [{ id: "cmd:plans", title: t(lang, "btn_see_plans") }],
    }];
  }
  if (lower === "howto practice") {
    return [{
      kind: "buttons",
      to,
      body: t(lang, "howto_practice"),
      buttons: [
        { id: "cmd:practice on", title: t(lang, "btn_practice_on") },
        { id: "cmd:practice off", title: t(lang, "btn_practice_off") },
      ],
    }];
  }
  if (lower === "language" || lower === "bhasha" || lower === "भाषा") {
    await repo.updateContact(contact.id, { state: "p_report_lang", state_data: {} });
    return [langList(to, lang, "report_lang", "ask_report_lang")];
  }
  if (lower === "subjects" || lower === "विषय") {
    await repo.updateContact(contact.id, {
      state: "p_subjects",
      state_data: { student_id: link?.student.id, change: true },
    });
    if (link?.student.track === "degree" && link.student.division_id) {
      const d = await accounts.getDivision(link.student.division_id);
      const course = d ? await accounts.courseSubjects(d.institution_id, d.standard_label) : [];
      return [subjectsPrompt(to, lang, "degree", course)];
    }
    return [subjectsPrompt(to, lang, "school", [])];
  }
  if (lower === "plans" || msg.replyId === "plans") {
    await repo.enqueue("send_plans", { contact_id: contact.id, parent_id: parent.id });
    return [];
  }
  if (msg.replyId?.startsWith("addon:")) {
    await repo.enqueue("send_plans", {
      contact_id: contact.id,
      parent_id: parent.id,
      plan: "addon",
      student_id: msg.replyId.slice(6),
    });
    return [];
  }
  if (lower === "dashboard" || lower === "progress") {
    if (!subscribed) return [text(to, t(lang, "need_plan"))];
    return [await dashboardLink("parent", parent.id, contact, deps)];
  }
  if (lower === "copies" || lower === "my copies") {
    const links = await repo.getParentLinks(parent.id);
    return [text(to, await keptCopyLinks(links.map((l) => l.student.id), lang, deps))];
  }
  if (msg.replyId?.startsWith("plan:")) {
    await repo.enqueue("send_plans", { contact_id: contact.id, parent_id: parent.id, plan: msg.replyId.slice(5) });
    return [];
  }
  if (lower === "refer") {
    if (!subscribed || !link) return [text(to, t(lang, "refer_need_plan"))];
    let classCode: string | null = null;
    if (link.student.division_id) classCode = (await accounts.getDivision(link.student.division_id))?.join_code ?? null;
    else if (link.student.teacher_id) {
      classCode = (await repo.getTeacher(link.student.teacher_id))?.consent_link_code ?? null;
    }
    if (!classCode || !parent.referral_code) return [text(to, t(lang, "invalid"))];
    return [text(
      to,
      t(lang, "refer_link", {
        child: link.student.display_name ?? `roll ${link.student.roll_no}`,
        link: referralLink(deps.siteUrl ?? SITE, classCode, parent.referral_code),
      }),
    )];
  }
  if (lower === "storage") {
    if (!subscribed || !link) return [text(to, t(lang, "need_plan"))];
    const keep = !link.keep_year;
    for (const l of links) await repo.updateParentLink(parent.id, l.student.id, { keep_year: keep });
    let yearEnd: string | null = null;
    if (link.student.division_id) {
      const d = await accounts.getDivision(link.student.division_id);
      yearEnd = d ? (await accounts.getInstitution(d.institution_id))?.year_end ?? null : null;
    }
    const until = academicYearEnd(now, yearEnd).toISOString().slice(0, 10);
    return [text(to, t(lang, keep ? "storage_on" : "storage_off", { date: until }))];
  }
  if (lower === "optout") {
    for (const l of links) {
      await repo.updateParentLink(parent.id, l.student.id, { learning_opt_out: true });
    }
    return [text(to, t(lang, "optout_done"))];
  }
  if (lower === "cancel") {
    await repo.enqueue("cancel_request", { contact_id: contact.id, parent_id: parent.id });
    return [text(to, t(lang, "cancel_done"))];
  }
  if (lower === "delete") return [deleteConfirm(to, lang, "parent")];
  if (lower === "delete no") return [text(to, t(lang, "delete_kept"))];
  if (lower === "delete yes") {
    await repo.enqueue("delete_request", { contact_id: contact.id });
    return [text(to, t(lang, "delete_requested"))];
  }
  if (deps.practice) {
    const out = await parentPracticeCommand(parent.id, contact, links, subscribed, msg, body, lower, lang, now, deps);
    if (out) return out;
  }
  // Anything else from a parent on a paid plan is a question for the study helper.
  if (subscribed && body.length >= 2) {
    if (!on("study_helper")) return [text(to, OFF)];
    await repo.enqueue("assistant_reply", {
      contact_id: contact.id,
      parent_id: parent.id,
      text: body.slice(0, 1500),
      want_voice: /\bvoice\b|आवाज|बोलून|बोलकर/i.test(body),
    });
    return [];
  }
  return [parentMenu(contact, subscribed, deps, t(lang, "menu_unknown"))];
}

// ---------- value between tests: parent and teacher commands ----------

async function parentPracticeCommand(
  parentId: string,
  contact: Contact,
  links: Awaited<ReturnType<Repo["getParentLinks"]>>,
  subscribed: boolean,
  msg: InMsg,
  body: string,
  lower: string,
  lang: Lang,
  now: Date,
  deps: EngineDeps,
): Promise<OutMsg[] | null> {
  const store = deps.practice!;
  const to = contact.wa_id;
  if (lower === "practice off" || lower === "stop practice") {
    await store.setNightlyOff(parentId, true);
    return [text(to, t(lang, "practice_off"))];
  }
  if (lower === "practice on" || lower === "start practice") {
    await store.setNightlyOff(parentId, false);
    return [text(to, t(lang, "practice_on"))];
  }
  const wantsMini = ["mini test", "minitest", "mini-test", "mini", "मिनी टेस्ट", "छोटी चाचणी"].includes(lower) ||
    Boolean(msg.replyId?.startsWith("mini:"));
  if (wantsMini) {
    if (!subscribed) return [text(to, t(lang, "need_plan"))];
    // The first child with a plan.
    let child: (typeof links)[number] | undefined;
    for (const l of links) {
      if (await deps.repo.hasActiveSubscription(parentId, l.student.id)) {
        child = l;
        break;
      }
    }
    if (!child) return [text(to, t(lang, "need_plan"))];
    const student = child.student;
    const name = student.display_name ?? `Roll ${student.roll_no}`;
    const week = weekStartIST(now);
    const existing = await store.miniTest(student.id, week);
    if (existing && existing.status !== "failed") return [text(to, t(lang, "mini_used"))];
    const plan = (await store.planOf(parentId, student.id)) ?? "s_all";
    const subjects = await coveredSubjects(parentId, student, plan, deps);
    const taught = await store.taught(student.id);
    const ready = subjects.filter((s) => taught.some((x) => x.subject_key.toLowerCase() === s.toLowerCase()));
    if (!ready.length) return [text(to, t(lang, "mini_none"))];
    const picked = msg.replyId?.startsWith("mini:")
      ? ready.find((s) => s === msg.replyId!.slice(5)) ?? null
      : ready.length === 1
      ? ready[0]
      : null;
    if (!picked) {
      return [{
        kind: "list",
        to,
        body: t(lang, "mini_pick", { child: name }),
        button: "Choose subject",
        rows: ready.slice(0, 10).map((s) => ({ id: `mini:${s}`, title: subjectLabel(lang, s) })),
      }];
    }
    let mt = existing;
    if (mt) await store.updateMiniTest(mt.id, { subject_key: picked, status: "making", questions: [], scheme: null });
    else {mt = await store.createMiniTest({
        student_id: student.id,
        parent_id: parentId,
        week_start: week,
        subject_key: picked,
      });}
    if (!mt) return [text(to, t(lang, "mini_used"))];
    await deps.repo.enqueue("mini_test_make", { mini_test_id: mt.id, contact_id: contact.id });
    return [text(to, t(lang, "mini_making", { child: name, subject: subjectLabel(lang, picked) }))];
  }
  // A reply to tonight's 2-minute fix.
  if (subscribed && body && !msg.replyId && looksLikeAnswers(body)) {
    const set = await store.openSet(parentId, new Date(now.getTime() - 26 * 3600e3).toISOString());
    if (set) {
      await deps.repo.enqueue("practice_check", {
        parent_id: parentId,
        sent_on: set.sent_on,
        contact_id: contact.id,
        text: body.slice(0, 2000),
      });
      return [];
    }
  }
  return null;
}

/** First word(s) as a subject: a degree course subject of the teacher's class, or a school subject. */
async function subjectPrefix(
  teacher: Teacher,
  text: string,
  deps: EngineDeps,
): Promise<{ key: string; rest: string } | null> {
  if (teacher.current_division_id) {
    const d = await deps.accounts.getDivision(teacher.current_division_id);
    const course = d ? await deps.accounts.courseSubjects(d.institution_id, d.standard_label) : [];
    const hit = course.sort((a, b) => b.length - a.length).find((c) => text.toLowerCase().startsWith(c.toLowerCase()));
    if (hit) return { key: hit, rest: text.slice(hit.length).trim() };
  }
  const [first, ...more] = text.split(/\s+/);
  const subject = first ? subjectFromText(first) : null;
  return subject ? { key: subject, rest: more.join(" ").trim() } : null;
}

async function teacherPracticeCommand(
  teacher: Teacher,
  body: string,
  lang: Lang,
  to: string,
  now: Date,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const store = deps.practice!;
  const m = body.trim().match(/^(taught|test|exact)\b\s*([\s\S]*)$/i)!;
  const cmd = m[1].toLowerCase();
  const rest = m[2].trim();

  if (cmd === "exact") {
    const q = rest.replace(/^q\.?\s*/i, "").trim().toLowerCase();
    if (!q) return [text(to, t(lang, "exact_usage"))];
    const paper = await deps.repo.latestPaper(teacher.id, teacher.current_batch_id ?? null);
    if (!paper?.scheme) return [text(to, t(lang, "need_paper"))];
    const item = paper.scheme.find((i) => i.q.toLowerCase().replace(/^q\.?\s*/, "") === q);
    if (!item) return [text(to, t(lang, "exact_usage"))];
    item.exact = !item.exact;
    item.mark_by = item.exact ? "exact" : item.mark_by === "exact" ? defaultMarkBy(item.type) : item.mark_by;
    await deps.repo.updatePaper(paper.id, { scheme: paper.scheme });
    return [text(to, t(lang, "exact_set", { q: item.q.replace(/^q\.?\s*/i, ""), state: item.exact ? "ON" : "OFF" }))];
  }

  const { std, rest: text2 } = takeStandard(rest);
  let scope: Scope;
  let where: string;
  if (teacher.institution_id) {
    if (!teacher.current_division_id) return [text(to, t(lang, "need_class"))];
    const d = await deps.accounts.getDivision(teacher.current_division_id);
    scope = { division_id: teacher.current_division_id };
    where = d ? `${d.standard_label}${d.name}` : "class";
  } else {
    // Tuition: the batch the teacher is working on ("class Std 9" switches).
    const batch = teacher.current_batch_id ? await deps.repo.getBatch(teacher.current_batch_id) : null;
    if (batch && !std) {
      scope = { teacher_id: teacher.id, batch_id: batch.id, standard: batch.standard ? String(batch.standard) : null };
      where = batch.name;
    } else {
      const s = std ?? (teacher.standards.length === 1 ? String(teacher.standards[0]) : null);
      scope = { teacher_id: teacher.id, standard: s };
      where = s ? `Std ${s}` : "all standards";
    }
  }

  if (cmd === "taught") {
    if (!text2) {
      const rows = await store.listTaught(scope);
      if (!rows.length) return [text(to, t(lang, "taught_none", { scope: where }))];
      const by = new Map<string, string[]>();
      for (const r of rows) by.set(r.subject_key, [...(by.get(r.subject_key) ?? []), r.topic]);
      const list = [...by.entries()].map(([k, v]) => `• ${subjectLabel(lang, k)}: ${v.join(", ")}`).join("\n");
      return [text(to, t(lang, "taught_list", { scope: where, list }).slice(0, 3900))];
    }
    const subj = await subjectPrefix(teacher, text2, deps);
    const topics = subj ? splitTopics(subj.rest) : [];
    if (!subj || !topics.length) return [text(to, t(lang, "taught_usage"))];
    await store.addTaught(scope, subj.key, topics, "teacher");
    return [
      text(
        to,
        t(lang, "taught_added", { scope: where, subject: subjectLabel(lang, subj.key), topics: topics.join(", ") }),
      ),
    ];
  }

  // test <subject> <date> <chapters>
  const subj = await subjectPrefix(teacher, text2, deps);
  if (!subj) return [text(to, t(lang, "test_usage"))];
  const today = dayIST(now);
  const words = subj.rest.split(/\s+/).filter(Boolean);
  let day: string | null = null;
  let used = 0;
  for (const n of [2, 1]) {
    if (words.length >= n) {
      day = parseDay(words.slice(0, n).join(" "), today);
      if (day) {
        used = n;
        break;
      }
    }
  }
  if (!day || day < today) return [text(to, t(lang, "test_usage"))];
  const chapters = splitTopics(words.slice(used).join(" "));
  await store.addTest(scope, subj.key, day, chapters);
  if (chapters.length) await store.addTaught(scope, subj.key, chapters, "test");
  return [text(
    to,
    t(lang, "test_added", {
      subject: subjectLabel(lang, subj.key),
      date: countdownDate(lang, day),
      chapters: chapters.length ? ` (${chapters.join(", ")})` : "",
    }),
  )];
}
