// Study helper for parents and students on a paid plan.
// It answers syllabus questions and gives parents advice drawn from the child's own results.
// It guides rather than hands over answers, so teachers and schools see it as help, not a way to copy.

import type { AIProvider, ImagePart } from "./ai.ts";
import type { ResultSummary } from "./accounts.ts";
import { LANG_NAMES } from "./i18n.ts";
import type { Lang } from "./types.ts";

export interface AssistantInput {
  question: string; // typed text; empty when only a voice note was sent
  audio?: ImagePart; // the parent's or student's voice note, if any
  lang: Lang; // language to answer in
  child: {
    name: string | null;
    standard: string; // "8" or "FY BCom"
    board: string | null;
    track: "school" | "degree";
    subjects: string[];
  };
  recent: ResultSummary[];
  wantVoice: boolean;
}

export interface AssistantReply {
  text: string; // WhatsApp message, under 900 characters
  voice_script: string; // spoken version, about 40 seconds; empty when no voice is wanted
  off_topic: boolean;
}

const SYSTEM = [
  "You are Flairbary's study helper on WhatsApp for Indian school and college students and their parents.",
  "Answer questions about the student's current syllabus (Maharashtra State Board, CBSE, ICSE, or the degree course given), and give parents practical advice on helping their child improve.",
  "Teach, do not do the work: if asked to solve homework, a test, or an assignment, explain the idea, give a similar worked example or the first step, and ask the student to try the rest. Never write a full graded answer to copy.",
  "Use the child's recent results when advising parents: name the weak topics and suggest short daily practice.",
  "Keep advice to study habits, practice, revision and encouragement. For worries about health, stress, mental wellbeing, safety or anything not about studies, reply kindly that this is best discussed with the class teacher, school counsellor or a doctor, and set off_topic to true.",
  "Be warm, simple and correct. If you are not sure, say so and suggest asking the teacher. Never invent marks or facts about the child.",
].join(" ");

export async function answerQuestion(ai: AIProvider, input: AssistantInput): Promise<AssistantReply> {
  const recent = input.recent.slice(0, 8).map((r) =>
    `${r.created_at.slice(0, 10)} ${r.subject ?? "test"}: ${r.total}/${r.max_total}; weakest: ${
      r.weakest_topic ?? "-"
    }; lost: ${r.lost.slice(0, 3).join("; ") || "-"}`
  );
  const res = await ai.json<AssistantReply>({
    role: "write",
    purpose: "assistant",
    system: SYSTEM,
    prompt: [
      `Student: ${input.child.name ?? "the student"}, ${
        input.child.track === "degree" ? "course" : "Std"
      } ${input.child.standard}${input.child.board ? ", " + input.child.board : ""}. Subjects: ${
        input.child.subjects.join(", ") || "not set"
      }.`,
      recent.length ? `Recent results:\n${recent.join("\n")}` : "No checked tests yet.",
      input.question
        ? `Question: """${input.question.slice(0, 1500)}"""`
        : "The question is in the attached voice note.",
      `Reply in ${LANG_NAMES[input.lang]}, in its native script.`,
      input.wantVoice
        ? '"voice_script": the same answer as a teacher would say it in about 40 seconds: only the words to be spoken, no stage directions or tone instructions, no symbols or lists.'
        : '"voice_script": "".',
      'Return JSON {"text": "...", "voice_script": "...", "off_topic": false}. "text" under 900 characters, WhatsApp formatting (*bold*) sparingly.',
    ].join("\n\n"),
    images: input.audio ? [input.audio] : undefined,
    temperature: 0.4,
  });
  return {
    text: String(res.text ?? "").slice(0, 1500),
    voice_script: input.wantVoice ? String(res.voice_script ?? "") : "",
    off_topic: Boolean(res.off_topic),
  };
}

/** Words that ask for a spoken answer. */
export function wantsVoice(text: string): boolean {
  return /\b(voice|audio|bolo|sunao)\b|आवाज|बोलून|सांगा ऐकू|सुनाओ|बोलकर/i.test(text);
}
