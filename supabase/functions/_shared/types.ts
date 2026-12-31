// Shared domain types for Flairbary.

export type Board = "STATE" | "CBSE" | "ICSE";
export const BOARDS: Board[] = ["STATE", "CBSE", "ICSE"];

export type Subject =
  | "english"
  | "hindi"
  | "marathi"
  | "sanskrit"
  | "science"
  | "maths"
  | "history"
  | "geography";
export const SUBJECTS: Subject[] = [
  "english",
  "hindi",
  "marathi",
  "sanskrit",
  "science",
  "maths",
  "history",
  "geography",
];

/** Languages offered for menus, reports and voice notes. */
export type Lang = "en" | "mr" | "hi" | "gu" | "ur";
export const LANGS: Lang[] = ["en", "mr", "hi", "gu", "ur"];

export type Role = "teacher" | "parent";

export interface Contact {
  id: string;
  wa_id: string;
  role: Role | null;
  name: string | null;
  ui_lang: Lang;
  state: string;
  state_data: Record<string, unknown>;
  last_inbound_at?: string | null;
}

export interface Teacher {
  id: string;
  contact_id: string;
  town: string | null;
  boards: Board[];
  standards: number[];
  subjects: Subject[];
  referral_code: string;
  consent_link_code: string;
  plan: "free" | "pro";
  rules: string[];
  institution_id?: string | null; // set for school and college staff
  current_division_id?: string | null; // division the teacher is checking now ("class 8A")
  current_batch_id?: string | null; // tuition: the batch the teacher works on now (website switcher, "class Std 9")
  plan_until?: string | null; // Teacher Pro paid until
  trial_until?: string | null; // free web trial (Teacher Pro, copies checked straight away) until
  paper_maker_until?: string | null; // Paper Maker add-on paid until
  lesson_planner_until?: string | null; // Lesson planner add-on paid until
  logo_path?: string | null;
  display_name?: string | null; // tuition class name shown on reports
  check_rules?: { on: string[]; custom: string[] } | null; // rules for checking (questions.ts); null = defaults
  class_owner_id?: string | null; // staff of a tuition class: the class they work for
}

export interface Student {
  id: string;
  teacher_id: string | null; // tuition students
  division_id?: string | null; // school and college students
  batch_id?: string | null; // tuition students: their batch (roll numbers are unique within a batch)
  track?: "school" | "degree";
  standard_label?: string | null; // degree colleges, e.g. "FY BCom"
  roll_no: string;
  display_name: string | null;
  board: Board | null;
  standard: number | null;
  handwriting_notes: string[];
}

export interface Parent {
  id: string;
  contact_id: string;
  report_lang: Lang;
  voice_lang: Lang;
  referral_code?: string | null;
}

/** One question in a marking scheme. */
export interface SchemeItem {
  q: string; // question label, e.g. "1a", "Q3"
  max: number; // maximum marks
  type: string; // short | long | numerical | diagram | map | essay | grammar | translation | mcq
  question?: string; // question text if known
  points: string[]; // the ideas that earn marks, in order (not wording the student must copy)
  topic?: string; // chapter or topic, e.g. "Fractions"; used for "taught so far" and practice
  exact?: boolean; // teacher asked for exact wording (definitions, terms the board wants word for word)
  /** How it is marked: final answer only, each part, steps, each idea, exact words, overall quality (questions.ts). */
  mark_by?: "final" | "each" | "steps" | "points" | "exact" | "judgement";
  answer?: string; // expected answer or correct option, e.g. "(b) 7.5 cm", "True", "a-3, b-1, c-4"
  items?: number; // "each": how many blanks, pairs or parts
  per_item?: number; // "each": marks for each part
  word_limit?: number; // "answer in about 50 words"
  group?: string; // choice group, e.g. "Q3": answer any `attempt` of the questions in the group
  attempt?: number;
}

/** What the AI read for one question. */
export interface QuestionReading {
  q: string;
  text: string; // transcription; "[?]" marks unreadable words
  illegible: boolean;
  /** Where the answer is written (copies of families on a plan): page from 1, box [top, left, bottom, right] 0-1000. */
  where?: { page: number; box: [number, number, number, number] } | null;
  /** Each written line of the answer, in order: [page from 1, top, bottom] in 0-1000 (same families). */
  lines?: [number, number, number][] | null;
}

/** A red-pen note on a line of an answer: line number in that answer's transcription, from 1. */
export interface PenNote {
  line: number;
  note: string; // a teacher's margin note, a few words, in the language the student wrote in
}

/** Why marks were lost, written for the student in the language they wrote in (the "where marks were lost" pages). */
export interface LostExplained {
  wrote: string;
  expected: string;
  why: string;
  next: string;
}

/** Kinds of mistakes, for "marks lost to repeated mistakes". */
export const MISTAKE_KINDS = [
  "concept",
  "steps",
  "calculation",
  "units",
  "incomplete",
  "language",
  "presentation",
] as const;
export type MistakeKind = typeof MISTAKE_KINDS[number];

export interface StepMark {
  step: string; // e.g. "Wrote Q = I × t"
  awarded: number;
  max: number;
}

export interface QuestionMark {
  q: string;
  awarded: number;
  max: number;
  confidence: number; // 0..1
  lost: string; // where marks were lost, in English (translated later)
  good: string; // what was done well
  needs_teacher: boolean;
  reason_for_flag?: string;
  /** false for an extra answer in a choice question ("answer any 4") that does not count. */
  counted?: boolean;
  /** Marks step by step, for sums and long answers that lost marks (families on a plan). */
  steps?: StepMark[];
  /** The kind of mistake, when marks were lost (families on a plan). */
  kind?: MistakeKind | null;
  /** Where on the answer marks were lost, for the pen-checked copy (families on a plan). */
  pen?: PenNote[];
  explain?: LostExplained;
}

export interface MarkingResult {
  marks: QuestionMark[];
  total: number;
  max_total: number;
  needs_teacher: boolean;
  handwriting_score: number; // 1..5
  weakest_topic: string;
  practice_questions: string[];
  /** One tip on presentation: underlining, diagrams, units, neatness (families on a plan). */
  presentation_tip?: string;
  /** The language the student wrote in: the pen-checked copy's notes are in it (families on a plan). */
  pen_lang?: "en" | "mr" | "hi";
  /** The presentation tip in that language. */
  pen_tip?: string;
  /** When a corrected report is due, after a teacher changed a mark on a copy already reported. */
  resend_at?: string;
}

/** Outgoing WhatsApp action produced by the conversation engine. */
export type OutMsg =
  | { kind: "text"; to: string; body: string }
  | {
    /** A message with one button that opens a web page (the teacher's dashboard, a copy to check). */
    kind: "link";
    to: string;
    body: string;
    button: string; // up to 20 characters
    url: string;
  }
  | {
    kind: "buttons";
    to: string;
    body: string;
    buttons: { id: string; title: string }[];
  }
  | {
    kind: "list";
    to: string;
    body: string;
    button: string;
    rows: { id: string; title: string; description?: string }[];
  }
  | {
    /** An approved message template (needed outside the 24-hour window), body parameters in order. */
    kind: "template";
    to: string;
    name: string;
    lang: string; // template language code, e.g. "en", "mr", "hi"
    params: string[];
    /** Values for the template's buttons, in order: the end of a link button's address, or a quick reply's id. */
    buttons?: ({ type: "url"; param: string } | { type: "quick_reply"; payload: string })[];
    body: string; // the same content as plain text, for logs (not sent)
  };

/** Inbound WhatsApp message, normalised. */
export interface InMsg {
  from: string; // wa_id
  id: string; // WhatsApp message id
  type: "text" | "image" | "interactive" | "document" | "audio" | "other";
  text?: string; // text body or caption
  replyId?: string; // id of tapped button / list row
  mediaId?: string; // WhatsApp media id for images/documents
  mimeType?: string;
  profileName?: string;
}

/** A tuition class's batch: its own standard, roll list, papers, results and parents' join code. */
export interface Batch {
  id: string;
  teacher_id: string;
  name: string;
  standard: number | null;
  board: Board | null;
  join_code: string;
  archived_at: string | null;
  created_at: string;
}
