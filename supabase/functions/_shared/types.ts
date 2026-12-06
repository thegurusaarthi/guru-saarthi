// Shared domain types for Guru Saarthi.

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
}

export interface Student {
  id: string;
  teacher_id: string;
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
}

/** One question in a marking scheme. */
export interface SchemeItem {
  q: string; // question label, e.g. "1a", "Q3"
  max: number; // maximum marks
  type: string; // short | long | numerical | diagram | map | essay | grammar | translation | mcq
  question?: string; // question text if known
  points: string[]; // what earns marks, in order
}

/** What the AI read for one question. */
export interface QuestionReading {
  q: string;
  text: string; // transcription; "[?]" marks unreadable words
  illegible: boolean;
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
}

export interface MarkingResult {
  marks: QuestionMark[];
  total: number;
  max_total: number;
  needs_teacher: boolean;
  handwriting_score: number; // 1..5
  weakest_topic: string;
  practice_questions: string[];
}

/** Outgoing WhatsApp action produced by the conversation engine. */
export type OutMsg =
  | { kind: "text"; to: string; body: string }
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
