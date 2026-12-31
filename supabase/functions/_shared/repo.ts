// Data-access interface. The conversation engine and worker depend only on this interface,
// so they can be tested with the in-memory implementation in tests/memory_repo.ts.

import type {
  Batch,
  Board,
  Contact,
  Lang,
  MarkingResult,
  Parent,
  QuestionReading,
  SchemeItem,
  Student,
  Subject,
  Teacher,
} from "./types.ts";

export interface Paper {
  id: string;
  teacher_id: string; // null in the database for a parent's own paper (see parent_id)
  batch_id?: string | null; // tuition: the batch the paper was set for
  board: Board | null;
  standard: number | null;
  subject: Subject | null;
  question_image_paths: string[];
  key_image_paths: string[];
  scheme: SchemeItem[] | null;
  scheme_approved: boolean;
  division_id?: string | null;
  subject_name?: string | null; // degree subjects are free text
  title?: string | null;
  /** Rules for checking for this paper; null = the teacher's own. */
  check_rules?: { on: string[]; custom: string[] } | null;
  /** A parent's own paper (they check their child's test themselves); teacher_id is then empty. */
  parent_id?: string | null;
  /** When the teacher's next message about this test's checked copies is due (one message, not one per copy). */
  digest_due_at?: string | null;
}

export interface Copy {
  id: string;
  paper_id: string | null;
  student_id: string | null;
  uploaded_by: string; // contact id
  source: "teacher" | "parent";
  subject: Subject | null; // for parent uploads without a paper
  page_paths: string[];
  status: string;
  reading_a: QuestionReading[] | null;
  reading_b: QuestionReading[] | null;
  disagreements: string[] | null;
  result: MarkingResult | null;
  total: number | null;
  max_total: number | null;
  subject_name?: string | null;
  quota_scope?: string | null; // 'teacher:<id>' | 'division:<id>'; null when covered by a plan
  keep_until?: string | null;
  created_at?: string;
  priority?: "instant" | "batch";
  mini_test_id?: string | null; // a weekly home mini-test (its scheme lives on mini_tests)
  /** The copy as a PDF in Google Drive: the pen-checked copy, or the kept copy. */
  drive_file_id?: string | null;
  drive_name?: string | null;
  archived_at?: string | null;
  /** The pen-checked copy in Supabase storage, until Drive is connected. */
  checked_path?: string | null;
  checked_at?: string | null;
  checked_for?: string | null; // the marks it shows
  checked_taste?: boolean; // made only for a parent's free first full report (kept 7 days)
  /** "teacher": a class test whose reports wait for the teacher's "Send to parents". */
  report_hold?: string | null;
  report_released_at?: string | null;
  /** When the teacher was told on WhatsApp that this copy is checked. */
  teacher_told_at?: string | null;
  updated_at?: string;
}

export interface Correction {
  copy_id: string | null;
  teacher_id: string | null;
  board: Board | null;
  standard: number | null;
  subject: Subject | null;
  question_type: string;
  question_text: string;
  student_answer_text: string;
  ai_mark: number;
  correct_mark: number;
  max_mark: number;
  reason: string;
}

export interface ParentLink {
  student: Student;
  subjects: Subject[];
  learning_opt_out: boolean;
  course_subjects?: string[]; // degree colleges
  keep_year?: boolean; // keep copies for the school or college year
  free_report_used?: boolean;
  child_ref?: string | null; // first student record of the same child
  referred_by_parent?: string | null;
  tests_addon_until?: string | null; // 20 more tests a month (₹49 add-on) until
}

export interface LinkFields {
  subjects?: Subject[];
  consent_at?: string;
  consent_text_version?: string;
  course_subjects?: string[];
  child_ref?: string | null;
  referred_by_parent?: string | null;
  /** How the parent joined: the class's parents' link, an approved website request, or their own record. */
  joined_via?: "link" | "request" | "own";
}

export interface LinkPatch {
  subjects?: Subject[];
  learning_opt_out?: boolean;
  course_subjects?: string[];
  keep_year?: boolean;
  free_report_used?: boolean;
}

export interface ParentOfStudent {
  parent: Parent;
  wa_id: string;
  subjects: Subject[];
  subscribed: boolean;
  learning_opt_out: boolean;
  course_subjects?: string[];
  keep_year?: boolean;
  free_report_used?: boolean;
  /** When the parent last wrote to us (WhatsApp delivers free-form messages only within 24 hours of it). */
  last_inbound_at?: string | null;
}

export interface Repo {
  // contacts
  /**
   * The person with this WhatsApp id, created if new. A real number that first signed up on the website
   * ("web:<number>") takes over that record, so the website and WhatsApp are one account.
   */
  getOrCreateContact(waId: string, profileName?: string): Promise<Contact>;
  /** The person with exactly this id ("919820012345" or "web:919820012345"), without creating one. */
  findContactByWaId(waId: string): Promise<Contact | null>;
  getContact(id: string): Promise<Contact | null>;
  updateContact(id: string, patch: Partial<Contact>): Promise<void>;

  // teachers
  createTeacher(contactId: string, fields: Partial<Teacher>): Promise<Teacher>;
  getTeacherByContact(contactId: string): Promise<Teacher | null>;
  getTeacher(id: string): Promise<Teacher | null>;
  getTeacherByConsentCode(code: string): Promise<Teacher | null>;
  updateTeacher(id: string, patch: Partial<Teacher>): Promise<void>;

  // students and parents
  /** A tuition student by roll number within a batch (null batch: a class without batches, e.g. old data). */
  upsertStudent(teacherId: string, rollNo: string, batchId: string | null, fields?: Partial<Student>): Promise<Student>;
  getStudent(teacherId: string, rollNo: string, batchId: string | null): Promise<Student | null>;
  // tuition batches
  listBatches(teacherId: string): Promise<Batch[]>;
  getBatch(id: string): Promise<Batch | null>;
  getBatchByJoinCode(code: string): Promise<Batch | null>;
  createBatch(teacherId: string, f: { name: string; standard: number | null; board: Board | null }): Promise<Batch>;
  updateBatch(id: string, patch: Partial<Pick<Batch, "name" | "standard" | "board" | "archived_at">>): Promise<void>;
  /** Puts a tuition teacher's students and papers that have no batch into one (those of a standard, or all). */
  adoptIntoBatch(teacherId: string, batchId: string, standard: number | null): Promise<void>;
  getStudentById(id: string): Promise<Student | null>;
  updateStudent(id: string, patch: Partial<Student>): Promise<void>;
  getOrCreateParent(contactId: string): Promise<Parent>;
  getParentByContact(contactId: string): Promise<Parent | null>;
  updateParent(id: string, patch: Partial<Parent>): Promise<void>;
  linkParentStudent(parentId: string, studentId: string, fields: LinkFields): Promise<void>;
  getParentLinks(parentId: string): Promise<ParentLink[]>;
  updateParentLink(parentId: string, studentId: string, patch: LinkPatch): Promise<void>;
  /** Parents (with contact wa_id and languages) who follow a student. */
  getParentsOfStudent(studentId: string): Promise<ParentOfStudent[]>;

  // papers and copies
  createPaper(teacherId: string, fields: Partial<Paper>): Promise<Paper>;
  getPaper(id: string): Promise<Paper | null>;
  updatePaper(id: string, patch: Partial<Paper>): Promise<void>;
  /** Removes a student added by mistake. Only for a student with no copies and no parent. */
  deleteStudent(id: string): Promise<void>;
  /** Removes a paper (its scan links go with it). Only for a paper with no copies. */
  deletePaper(id: string): Promise<void>;
  /** The teacher's latest paper (in the batch, when given). */
  latestPaper(teacherId: string, batchId?: string | null): Promise<Paper | null>;
  createCopy(fields: Partial<Copy> & { uploaded_by: string }): Promise<Copy>;
  getCopy(id: string): Promise<Copy | null>;
  /** Copies of a class test waiting for the teacher's "Send to parents". */
  heldCopies(paperId: string): Promise<Copy[]>;
  /** Every copy of a paper (without the readings), oldest first. */
  copiesOfPaper(paperId: string): Promise<Copy[]>;
  /**
   * Marks the paper's checked copies the teacher hasn't been told about as told, and returns them. One statement, so
   * two messages about the same copies can't go out.
   */
  claimUntold(paperId: string, at: string): Promise<Copy[]>;
  updateCopy(id: string, patch: Partial<Copy>): Promise<void>;
  latestCopyForStudent(studentId: string): Promise<Copy | null>;

  // learning loop
  saveCorrection(c: Correction): Promise<void>;
  findSimilarCorrections(
    q: {
      board: Board | null;
      standard: number | null;
      subject: Subject | null;
      question_type: string;
      question_text: string;
    },
    limit: number,
  ): Promise<Correction[]>;

  // subscriptions
  /** True when the parent has a paid plan for this child (any of the child's student records). */
  hasActiveSubscription(parentId: string, studentId: string): Promise<boolean>;

  // jobs
  enqueue(kind: string, payload: Record<string, unknown>, delaySeconds?: number): Promise<void>;
}

/** Media storage: download from WhatsApp and keep in private storage. */
export interface MediaStore {
  /** Download WhatsApp media and store it; returns a storage path. */
  saveWhatsAppMedia(mediaId: string, folder: string): Promise<string>;
  /** Read a stored file as bytes plus mime type. */
  read(path: string): Promise<{ bytes: Uint8Array; mime: string }>;
}

export type { Lang };
