// Parent reports, written by the AI directly in the parent's chosen language.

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
}

export interface WrittenReport {
  preview: string; // free: total + biggest mistake, 2 lines
  full: string; // paid: question-wise, where marks were lost, practice questions, handwriting tip
  voice_script: string; // ~60 seconds when spoken
}

/** Marks and numbers are kept language-neutral; the AI only writes the words around them. */
export async function writeReport(ai: AIProvider, input: ReportInput, voiceLang: Lang): Promise<WrittenReport> {
  const r = input.result;
  const subject = input.subject ? subjectName("en", input.subject) : "the test";
  const lines = r.marks.map((m) => `Q${m.q}: ${m.awarded}/${m.max}. Lost: ${m.lost || "-"}. Good: ${m.good || "-"}`);
  const res = await ai.json<WrittenReport>({
    role: "write",
    system:
      "You write short, warm, practical school test reports for Indian parents on WhatsApp. Plain words, no jargon, no blame. Never change any mark or number you are given. Use WhatsApp formatting (*bold*) sparingly. This is practice feedback, not official marks.",
    prompt: [
      `Write in ${LANG_NAMES[input.lang]} for the written parts ("preview" and "full"), and in ${
        LANG_NAMES[voiceLang]
      } for "voice_script". Use the native script of each language.`,
      `Child: ${input.childName ?? "your child"}, Std ${
        input.standard ?? ""
      }, subject: ${subject}. Checked with teacher ${input.teacherName ?? ""}.`,
      `Total: ${r.total}/${r.max_total}. Handwriting and presentation: ${r.handwriting_score}/5. Weakest topic: ${r.weakest_topic}.`,
      `Question-wise (English notes):\n${lines.join("\n")}`,
      `Practice questions (translate them): ${JSON.stringify(r.practice_questions)}`,
      '"preview": 2 lines: total marks, and the single most important thing to fix.',
      '"full": total; then each question with marks and one line on where marks were lost; then the 3 practice questions numbered; then one handwriting/presentation tip; end with one encouraging line. Under 1,200 characters.',
      '"voice_script": what a kind teacher would say in about 60 seconds: total, two things done well, two things to fix, and one tip. No symbols or lists.',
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
