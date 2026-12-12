// Parent reports, written by the AI directly in the parent's chosen language.

import type { ResultSummary } from "./accounts.ts";
import type { AIProvider } from "./ai.ts";
import { LANG_NAMES, subjectName } from "./i18n.ts";
import type { Lang, MarkingResult, Subject } from "./types.ts";

export interface ReportInput {
  lang: Lang;
  childName: string | null;
  standard: number | null;
  subject: Subject | null;
  teacherName: string | null;
  result: MarkingResult;
  /** Degree subjects are free text. */
  subjectName?: string | null;
  /** "Std 8" or "FY BCom". */
  standardLabel?: string | null;
  /** Earlier checked tests of this child, newest first (progress and weak topics). */
  history?: ResultSummary[];
  /** Tuition class, school or college name, shown at the top of the report. */
  brand?: string | null;
  /** The full report has to fit an image caption when the class logo is attached. */
  maxChars?: number;
}

export interface WrittenReport {
  preview: string; // free: total + biggest mistake, 2 lines
  full: string; // paid: question-wise, where marks were lost, practice questions, handwriting tip
  voice_script: string; // ~60 seconds when spoken
}

/** Marks and numbers are kept language-neutral; the AI only writes the words around them. */
export async function writeReport(ai: AIProvider, input: ReportInput, voiceLang: Lang): Promise<WrittenReport> {
  const r = input.result;
  const subject = input.subjectName ?? (input.subject ? subjectName("en", input.subject) : "the test");
  const maxChars = input.maxChars ?? 1200;
  const history = (input.history ?? []).slice(0, 6).map((h) =>
    `${h.created_at.slice(0, 10)} ${h.subject ?? ""}: ${h.total}/${h.max_total}${
      h.weakest_topic ? `, weakest: ${h.weakest_topic}` : ""
    }`
  );
  const lines = r.marks.map((m) => `Q${m.q}: ${m.awarded}/${m.max}. Lost: ${m.lost || "-"}. Good: ${m.good || "-"}`);
  const res = await ai.json<WrittenReport>({
    role: "write",
    purpose: "report",
    system:
      "You write short, warm, practical school test reports for Indian parents on WhatsApp. Plain words, no jargon, no blame. Never change any mark or number you are given. Use WhatsApp formatting (*bold*) sparingly. This is practice feedback, not official marks.",
    prompt: [
      `Write in ${LANG_NAMES[input.lang]} for the written parts ("preview" and "full"), and in ${
        LANG_NAMES[voiceLang]
      } for "voice_script". Use the native script of each language.`,
      `Child: ${input.childName ?? "your child"}, ${
        input.standardLabel ?? `Std ${input.standard ?? ""}`
      }, subject: ${subject}. Checked with teacher ${input.teacherName ?? ""}${
        input.brand ? ` at ${input.brand}` : ""
      }.`,
      history.length
        ? `Earlier checked tests (newest first):\n${
          history.join("\n")
        }\nIn "full", add one line on progress (better, same or lower than before, in marks or percent) and name any weak topic that keeps repeating.`
        : "This is the first checked test, so there is no progress line yet.",
      `Total: ${r.total}/${r.max_total}. Handwriting and presentation: ${r.handwriting_score}/5. Weakest topic: ${r.weakest_topic}.`,
      `Question-wise (English notes):\n${lines.join("\n")}`,
      `Practice questions (translate them): ${JSON.stringify(r.practice_questions)}`,
      '"preview": 2 lines: total marks, and the single most important thing to fix.',
      `"full": total; then each question with marks and one line on where marks were lost; then the 3 practice questions numbered; then one handwriting/presentation tip; end with one encouraging line. Under ${maxChars} characters.`,
      '"voice_script": what a kind teacher would say in about 60 seconds: total, two things done well, two things to fix, and one tip. Only the words to be spoken to the parent: no title, no stage directions, no instructions about tone or voice, no symbols or lists.',
      'Return JSON {"preview": "...", "full": "...", "voice_script": "..."}.',
    ].join("\n\n"),
    temperature: 0.3,
  });
  return {
    preview: String(res.preview ?? ""),
    full: String(res.full ?? ""),
    voice_script: String(res.voice_script ?? ""),
  };
}

/** Teacher-facing summary in the teacher's menu language (no AI needed). */
export function teacherSummary(roll: string, r: MarkingResult): string {
  const flagged = r.marks.filter((m) => m.needs_teacher);
  const lines = r.marks.map((m) => `Q${m.q}: ${m.awarded}/${m.max}${m.needs_teacher ? " ⚠️" : ""}`);
  const tail = flagged.length
    ? `\n\n⚠️ Please confirm ${
      flagged.map((m) => `Q${m.q} (${m.reason_for_flag})`).join(", ")
    }.\nReply *ok ${roll}* to accept, or *fix ${roll} q<no> <marks> <reason>*.`
    : "";
  return `Roll ${roll}: *${r.total}/${r.max_total}*\n${lines.join("\n")}${tail}`;
}
