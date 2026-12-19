// Paper Maker actions behind the private web page. Each request carries a dashboard token for one teacher.

import { OFF, on } from "./live_values.ts";
import { ensureBatches } from "./batches.ts";
import type { Accounts } from "./accounts.ts";
import type { AIProvider, ImagePart } from "./ai.ts";
import { cleanFigure, cleanParts } from "./paper_figures.ts";
import { monthStartIST } from "./billing.ts";
import {
  type Access,
  answerKey,
  generateQuestions,
  institutionAccess,
  type PaperQuestion,
  type PaperSpec,
  type Pattern,
  planHolder,
  REGENERATIONS_PER_PAPER,
  rewriteQuestion,
  syllabusTopics,
  tooSimilar,
  tuitionAccess,
  validateSpec,
} from "./papermaker.ts";
import { LESSON_LOOKBACK_DAYS, lessonAccess, lessonForClass, type OutlineFn, testedTopics } from "./lessonplan.ts";
import type { ClassRef, PracticeStore } from "./practice.ts";
import type { Repo } from "./repo.ts";
import { type Board, type SchemeItem, SUBJECTS, type Teacher } from "./types.ts";

export interface Draft {
  id: string;
  teacher_id: string;
  institution_id: string | null;
  board: Board | null;
  standard: string;
  subject: string;
  spec: PaperSpec;
  questions: PaperQuestion[];
  answer_key: SchemeItem[] | null;
  regenerations: number;
  status: "draft" | "approved";
  paper_id: string | null;
  created_at: string;
}

export interface PaperStore {
  cachedTopics(board: Board | null, standard: string, subject: string): Promise<string[] | null>;
  saveTopics(board: Board | null, standard: string, subject: string, topics: string[]): Promise<void>;
  patterns(board: Board | null, standard: number | null, subject: string): Promise<Pattern[]>;
  storedQuestions(standard: number | null, subject: string, limit: number): Promise<string[]>;
  /** Papers made by this teacher and their class's staff (the class shares its 30 a month). */
  countTeacherDrafts(teacherId: string, sinceIso: string): Promise<number>;
  countInstitutionDrafts(institutionId: string, standard: string, sinceIso: string): Promise<number>;
  /** Teachers' own figure pictures: a link to upload one, and links to show them (private storage). */
  figureUploadUrl(path: string): Promise<string>;
  figureViewUrls(paths: string[]): Promise<Record<string, string>>;
  /** Standards (with board) of a school or college that have Paper Maker this academic year. */
  enabledStandards(
    institutionId: string,
    feature?: "paper_maker" | "lesson_planner",
  ): Promise<{ standard: string; board: Board | null }[]>;
  createDraft(
    d: Omit<Draft, "id" | "created_at" | "answer_key" | "regenerations" | "status" | "paper_id">,
  ): Promise<Draft>;
  getDraft(id: string): Promise<Draft | null>;
  updateDraft(id: string, patch: Partial<Draft>): Promise<void>;
  recentDrafts(teacherId: string, limit: number): Promise<Draft[]>;
}

export interface ApiDeps {
  repo: Repo;
  accounts: Accounts;
  store: PaperStore;
  ai: AIProvider;
  now: Date;
  /** Taught topics: a paper the teacher approves counts its topics as taught for that class. */
  practice?: PracticeStore;
  /** Teaching notes for a chapter (written once per chapter and shared), for the lesson planner. */
  outline?: OutlineFn;
  /** Reads a teacher's own figure pictures, so the answer key is written from them. */
  readPicture?: (path: string) => Promise<ImagePart>;
}

export interface LessonClass {
  id: string; // "d:<division id>" or "s:<standard>"
  label: string;
  ref: ClassRef;
  board: Board | null;
  standard: string;
  /** Every subject of the class; copies = checked copies in the last 120 days. */
  subjects: { key: string; label: string; copies: number }[];
}

/** Classes a teacher can plan lessons for: the lesson planner add-on (tuition), or standards with the lesson
 *  planner (schools and colleges). */
export async function lessonClasses(
  teacher: Teacher,
  d: ApiDeps,
): Promise<{ allowed: boolean; reason?: string; classes: LessonClass[] }> {
  if (!d.practice) return { allowed: false, reason: "unavailable", classes: [] };
  const since = new Date(d.now.getTime() - LESSON_LOOKBACK_DAYS * 864e5).toISOString();
  const refs: Omit<LessonClass, "subjects">[] = [];
  const names = new Map<string, string[]>(); // standard -> subject names
  if (teacher.institution_id) {
    const inst = await d.accounts.getInstitution(teacher.institution_id);
    const enabled = new Map(
      (await d.store.enabledStandards(teacher.institution_id, "lesson_planner")).map((e) => [e.standard, e.board]),
    );
    if (!enabled.size) return { allowed: false, reason: "standard_not_enabled", classes: [] };
    for (const div of await d.accounts.listDivisions(teacher.institution_id)) {
      if (!enabled.has(div.standard_label)) continue;
      if (!names.has(div.standard_label)) {
        const course = inst?.kind === "degree" ? await d.accounts.courseSubjects(inst.id, div.standard_label) : [];
        names.set(div.standard_label, course);
      }
      refs.push({
        id: `d:${div.id}`,
        label: `${/^\d+$/.test(div.standard_label) ? `Std ${div.standard_label}` : div.standard_label} ${div.name}`
          .trim(),
        ref: { teacher_id: teacher.id, division_id: div.id },
        board: enabled.get(div.standard_label) ?? null,
        standard: div.standard_label,
      });
    }
  } else {
    const a = lessonAccess(teacher, d.now);
    if (!a.allowed) return { allowed: false, reason: a.reason, classes: [] };
    for (const n of teacher.standards.length ? teacher.standards : [5, 6, 7, 8, 9, 10, 11, 12]) {
      refs.push({
        id: `s:${n}`,
        label: `Std ${n}`,
        ref: { teacher_id: teacher.id, standard: n },
        board: teacher.boards?.[0] ?? null,
        standard: String(n),
      });
    }
  }
  const classes: LessonClass[] = [];
  for (const r of refs) {
    const counts = new Map((await d.practice.classSubjects(r.ref, since)).map((x) => [x.subject, x.copies]));
    const course = names.get(r.standard) ?? [];
    const keys: string[] = course.length
      ? course
      : (!teacher.institution_id && teacher.subjects?.length ? teacher.subjects : SUBJECTS);
    for (const k of counts.keys()) if (!keys.includes(k)) keys.push(k);
    classes.push({
      ...r,
      subjects: keys.map((k) => ({ key: k, label: SUBJECT_NAMES[k] ?? k, copies: counts.get(k) ?? 0 })),
    });
  }
  return { allowed: true, classes };
}

async function lessonClass(teacher: Teacher, body: Record<string, unknown>, d: ApiDeps) {
  if (!d.practice) throw new ApiError(503, "lesson plans are not available");
  const classes = await lessonClasses(teacher, d);
  if (!classes.allowed) throw new ApiError(402, classes.reason ?? "not allowed");
  const cls = classes.classes.find((c) => c.id === String(body.class ?? ""));
  if (!cls) throw new ApiError(404, "class not found");
  const subject = String(body.subject ?? "").trim();
  if (!subject) throw new ApiError(400, "subject");
  return { cls, subject, label: SUBJECT_NAMES[subject] ?? subject, practice: d.practice };
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const SUBJECT_NAMES: Record<string, string> = {
  english: "English",
  hindi: "Hindi",
  marathi: "Marathi",
  sanskrit: "Sanskrit",
  science: "Science",
  maths: "Mathematics",
  history: "History",
  geography: "Geography",
};

/** Our database stores the 8 school subjects by key ("maths"); degree subjects by name. */
function subjectDbKey(name: string): string {
  return SUBJECTS.find((s) => SUBJECT_NAMES[s].toLowerCase() === name.toLowerCase()) ?? name;
}

function stdNumber(standard: string): number | null {
  const n = Number.parseInt(standard, 10);
  return n >= 5 && n <= 12 && /^\d+$/.test(standard.trim()) ? n : null;
}

/** Can this teacher make papers now (and why not)? Used by the page itself, the website app and WhatsApp. */
export async function paperMakerAccess(
  teacherId: string,
  d: Pick<ApiDeps, "repo" | "store" | "now">,
): Promise<Access> {
  return await access(teacherId, null, d);
}

async function access(teacherId: string, standard: string | null, d: Pick<ApiDeps, "repo" | "store" | "now">) {
  const teacher = await d.repo.getTeacher(teacherId);
  if (!teacher) throw new ApiError(404, "teacher not found");
  const since = monthStartIST(d.now);
  if (teacher.institution_id) {
    const enabled = await d.store.enabledStandards(teacher.institution_id);
    const ok = standard ? enabled.some((e) => e.standard === standard) : enabled.length > 0;
    const used = standard ? await d.store.countInstitutionDrafts(teacher.institution_id, standard, since) : 0;
    return institutionAccess(ok, used);
  }
  // A tuition class's staff use the class owner's plan and add-on; the 30 papers a month are the class's.
  const holder = await planHolder(teacher, (id) => d.repo.getTeacher(id));
  return tuitionAccess(holder, await d.store.countTeacherDrafts(holder.id, since), d.now);
}

function cleanQuestions(input: unknown, current: PaperQuestion[], teacherId: string): PaperQuestion[] {
  if (!Array.isArray(input)) throw new ApiError(400, "questions");
  const byId = new Map(current.map((q) => [q.id, q]));
  return input.slice(0, 60).map((raw, i) => {
    const r = raw as Partial<PaperQuestion>;
    const base = byId.get(String(r.id)) ?? current[i];
    const parts = cleanParts(r.parts);
    const marks = parts.length ? parts.reduce((a, p) => a + p.marks, 0) : Number(r.marks);
    const figure = cleanFigure(r.figure, teacherId);
    return {
      ...(figure ? { figure } : {}),
      ...(parts.length ? { parts } : {}),
      id: `Q${i + 1}`,
      topic: String(r.topic ?? base?.topic ?? "").slice(0, 120),
      difficulty: (["easy", "medium", "hard"].includes(String(r.difficulty))
        ? r.difficulty
        : base?.difficulty ?? "medium") as PaperQuestion["difficulty"],
      type: String(r.type ?? base?.type ?? "short").slice(0, 30),
      marks: marks > 0 && marks <= 20 && (marks * 2) % 1 === 0 ? marks : base?.marks ?? 1,
      question: String(r.question ?? "").slice(0, 3000).trim() || "(write this question)",
    };
  });
}

async function ownDraft(teacherId: string, id: unknown, d: ApiDeps): Promise<Draft> {
  const draft = typeof id === "string" ? await d.store.getDraft(id) : null;
  if (!draft || draft.teacher_id !== teacherId) throw new ApiError(404, "paper not found");
  return draft;
}

export async function paperMakerAction(
  teacherId: string,
  action: string,
  body: Record<string, unknown>,
  d: ApiDeps,
): Promise<unknown> {
  const teacher = await d.repo.getTeacher(teacherId);
  if (!teacher) throw new ApiError(404, "teacher not found");
  if (!on("paper_maker")) throw new ApiError(403, OFF);

  switch (action) {
    case "init": {
      const a = await access(teacherId, null, d);
      let standards: { standard: string; board: Board | null; subjects: string[] }[];
      if (teacher.institution_id) {
        const inst = await d.accounts.getInstitution(teacher.institution_id);
        const enabled = await d.store.enabledStandards(teacher.institution_id);
        standards = [];
        for (const e of enabled) {
          const course = inst?.kind === "degree" ? await d.accounts.courseSubjects(inst.id, e.standard) : [];
          standards.push({ ...e, subjects: course.length ? course : SUBJECTS.map((s) => SUBJECT_NAMES[s]) });
        }
      } else {
        standards = [5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
          standard: String(n),
          board: null,
          subjects: SUBJECTS.map((s) => SUBJECT_NAMES[s]),
        }));
      }
      return { access: a, standards, recent: await d.store.recentDrafts(teacherId, 10) };
    }
    case "topics": {
      const board = (body.board ?? null) as Board | null;
      const standard = String(body.standard ?? "");
      const subject = String(body.subject ?? "");
      if (!standard || !subject) throw new ApiError(400, "standard and subject");
      const cached = await d.store.cachedTopics(board, standard, subject);
      if (cached) return { topics: cached };
      const topics = await syllabusTopics(d.ai, board, standard, subject);
      if (topics.length) await d.store.saveTopics(board, standard, subject, topics);
      return { topics };
    }
    case "generate": {
      const spec = body.spec as PaperSpec;
      const problem = spec ? validateSpec(spec) : "Missing choices.";
      if (problem) throw new ApiError(400, problem);
      const a = await access(teacherId, spec.standard, d);
      if (!a.allowed) throw new ApiError(402, a.reason ?? "not allowed");
      const std = stdNumber(spec.standard);
      const patterns = await d.store.patterns(spec.board, std, subjectDbKey(spec.subject));
      let questions = await generateQuestions(d.ai, spec, patterns);
      // Never reuse a stored question: rewrite any that come too close to one.
      const stored = await d.store.storedQuestions(std, subjectDbKey(spec.subject), 500);
      for (const i of tooSimilar(questions, stored)) {
        questions[i] = await rewriteQuestion(d.ai, spec, questions[i], [questions[i].question, ...stored.slice(0, 10)]);
      }
      questions = questions.map((q, i) => ({ ...q, id: `Q${i + 1}` }));
      return await d.store.createDraft({
        teacher_id: teacherId,
        institution_id: teacher.institution_id ?? null,
        board: spec.board,
        standard: spec.standard,
        subject: spec.subject,
        spec,
        questions,
      });
    }
    case "get":
      return await ownDraft(teacherId, body.draft_id, d);
    case "save": {
      const draft = await ownDraft(teacherId, body.draft_id, d);
      if (draft.status === "approved") throw new ApiError(409, "already approved");
      const questions = cleanQuestions(body.questions, draft.questions, teacherId);
      await d.store.updateDraft(draft.id, { questions });
      return { ...draft, questions };
    }
    case "regenerate": {
      const draft = await ownDraft(teacherId, body.draft_id, d);
      if (draft.status === "approved") throw new ApiError(409, "already approved");
      if (draft.regenerations >= REGENERATIONS_PER_PAPER) {
        throw new ApiError(429, `You can rewrite up to ${REGENERATIONS_PER_PAPER} questions per paper.`);
      }
      const questions = body.questions ? cleanQuestions(body.questions, draft.questions, teacherId) : draft.questions;
      const i = questions.findIndex((q) => q.id === body.qid);
      if (i < 0) throw new ApiError(400, "question");
      const stored = await d.store.storedQuestions(stdNumber(draft.standard), subjectDbKey(draft.subject), 500);
      let next = await rewriteQuestion(
        d.ai,
        draft.spec,
        questions[i],
        [questions[i].question, ...questions.filter((_, j) => j !== i).map((q) => q.question)],
        typeof body.instruction === "string" ? body.instruction : undefined,
      );
      if (tooSimilar([next], stored).length) next = await rewriteQuestion(d.ai, draft.spec, next, [next.question]);
      questions[i] = next;
      await d.store.updateDraft(draft.id, { questions, regenerations: draft.regenerations + 1 });
      return { ...draft, questions, regenerations: draft.regenerations + 1 };
    }
    case "approve": {
      const draft = await ownDraft(teacherId, body.draft_id, d);
      if (draft.status === "approved") return draft;
      const questions = body.questions ? cleanQuestions(body.questions, draft.questions, teacherId) : draft.questions;
      // The teacher's own pictures go to the answer-key writer, so the key matches them.
      const pictures: ImagePart[] = [];
      for (const q of questions) {
        if (q.figure?.kind === "image" && d.readPicture && pictures.length < 8) {
          pictures.push(await d.readPicture(String(q.figure.path)).catch(() => null as never));
        }
      }
      const key = await answerKey(d.ai, draft.spec, questions, pictures.filter(Boolean));
      // A ready-to-check paper: copies the teacher sends next are marked against this key.
      const subjectKey = SUBJECTS.find((s) => SUBJECT_NAMES[s].toLowerCase() === draft.subject.toLowerCase()) ?? null;
      // Tuition: the batch it's for (the current one if its standard matches, else the batch of that standard).
      const std = stdNumber(draft.standard);
      const { batches, current } = await ensureBatches(d.repo, teacher);
      const batch = current && (!std || current.standard === std || !current.standard)
        ? current
        : batches.find((x) => x.standard === std) ?? current;
      const paper = await d.repo.createPaper(teacherId, {
        board: draft.board,
        standard: std,
        subject: subjectKey,
        subject_name: subjectKey ? null : draft.subject,
        division_id: teacher.current_division_id ?? null,
        batch_id: batch?.id ?? null,
      });
      await d.repo.updatePaper(paper.id, { scheme: key, scheme_approved: true });
      await d.store.updateDraft(draft.id, { questions, answer_key: key, status: "approved", paper_id: paper.id });
      if (d.practice) {
        const scope = teacher.current_division_id
          ? { division_id: teacher.current_division_id }
          : teacher.institution_id
          ? { institution_id: teacher.institution_id, standard: draft.standard }
          : { teacher_id: teacherId, standard: draft.standard, batch_id: batch?.id ?? null };
        const topics = [...new Set(questions.map((q) => q.topic).filter(Boolean))];
        await d.practice.addTaught(scope, subjectKey ?? draft.subject, topics, "papermaker", paper.id)
          .catch((e) => console.error("taught topics", e));
      }
      return { ...draft, questions, answer_key: key, status: "approved", paper_id: paper.id };
    }
    case "list":
      return await d.store.recentDrafts(teacherId, 20);
    // A teacher's own picture for a question: where to upload it (resized in the browser), and links to show them.
    case "figure_upload": {
      const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>)[
        String(body.type ?? "")
      ];
      if (!ext) throw new ApiError(400, "Use a JPG, PNG or WebP picture.");
      const path = `figures/${teacherId}/${crypto.randomUUID()}.${ext}`;
      return { path, upload_url: await d.store.figureUploadUrl(path) };
    }
    case "figure_urls": {
      const paths = (Array.isArray(body.paths) ? body.paths : []).map(String).filter((p) =>
        p.startsWith(`figures/${teacherId}/`)
      ).slice(0, 60);
      return { urls: paths.length ? await d.store.figureViewUrls(paths) : {} };
    }
    case "lesson_classes":
      return await lessonClasses(teacher, d);
    case "lesson_chapters": {
      // The syllabus chapters (written once per standard and subject, then cached) and the class's tested topics.
      const { cls, subject, label, practice } = await lessonClass(teacher, body, d);
      let chapters = await d.store.cachedTopics(cls.board, cls.standard, label);
      if (!chapters) {
        chapters = await syllabusTopics(d.ai, cls.board, cls.standard, label).catch(() => []);
        if (chapters.length) await d.store.saveTopics(cls.board, cls.standard, label, chapters);
      }
      return { chapters, tested: await testedTopics(practice, cls.ref, subject, d.now) };
    }
    case "lesson_plan": {
      const { cls, subject, label, practice } = await lessonClass(teacher, body, d);
      const chapter = String(body.chapter ?? "").trim().slice(0, 80);
      const outline = chapter && d.outline ? await d.outline(cls.board, cls.standard, label, chapter) : null;
      return await lessonForClass(practice, cls.ref, subject, cls.label, label, d.now, {
        chapter,
        outline,
        minutes: body.minutes as number,
      });
    }
    default:
      throw new ApiError(400, "unknown action");
  }
}
