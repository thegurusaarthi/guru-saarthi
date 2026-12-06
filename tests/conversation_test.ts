import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import { handleMessage, parentJoinLink } from "../supabase/functions/_shared/conversation.ts";
import type { InMsg, OutMsg } from "../supabase/functions/_shared/types.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

const BUSINESS = "15556532287";

function setup() {
  const repo = new MemoryRepo();
  const media = new MemoryMedia();
  let n = 0;
  const send = async (from: string, m: Partial<InMsg>): Promise<OutMsg[]> =>
    await handleMessage({ from, id: `m${++n}`, type: "text", ...m } as InMsg, {
      repo,
      media,
      businessNumber: BUSINESS,
      now: () => new Date("2026-12-07T10:00:00Z"),
    });
  return { repo, media, send };
}

function bodyOf(out: OutMsg[]): string {
  return out.map((o) => o.body).join("\n");
}

async function signUpTeacher(env: ReturnType<typeof setup>, wa = "919800000001") {
  await env.send(wa, { text: "Hi" });
  await env.send(wa, { type: "interactive", replyId: "ui_lang:mr" });
  await env.send(wa, { type: "interactive", replyId: "role:teacher" });
  await env.send(wa, { text: "Sunita Patil" });
  await env.send(wa, { text: "Andheri" });
  await env.send(wa, { text: "1,2" });
  await env.send(wa, { text: "9-10" });
  return await env.send(wa, { text: "5,6" });
}

Deno.test("teacher signs up in Marathi and gets a parent link", async () => {
  const env = setup();
  const out = await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  assertEquals(teacher.boards, ["STATE", "CBSE"]);
  assertEquals(teacher.standards, [9, 10]);
  assertEquals(teacher.subjects, ["science", "maths"]);
  assert(bodyOf(out).includes(parentJoinLink(BUSINESS, teacher.consent_link_code)));
  assert(bodyOf(out).includes("सर्व तयार")); // Marathi
});

Deno.test("teacher uploads a paper, a key and a two-page copy, then marking is queued", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  await env.send(wa, { type: "image", mediaId: "q1", text: "paper" });
  await env.send(wa, { type: "image", mediaId: "q2" });
  await env.send(wa, { type: "image", mediaId: "k1", text: "key" });
  await env.send(wa, { text: "done" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "draft_scheme");
  const paper = [...env.repo.papers.values()][0];
  assertEquals(paper.question_image_paths.length, 2);
  assertEquals(paper.key_image_paths.length, 1);

  await env.send(wa, { type: "image", mediaId: "a1", text: "12" });
  await env.send(wa, { type: "image", mediaId: "a2" });
  await env.send(wa, { text: "done" });
  const copy = [...env.repo.copies.values()][0];
  assertEquals(copy.page_paths.length, 2);
  assertEquals(copy.status, "queued");
  assertEquals(env.repo.jobs.at(-1), { kind: "mark_copy", payload: { copy_id: copy.id } });
});

Deno.test("copy without a roll number caption is refused politely", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  await env.send(wa, { type: "image", mediaId: "q1", text: "paper" });
  await env.send(wa, { text: "done" });
  const out = await env.send(wa, { type: "image", mediaId: "a1" });
  assert(bodyOf(out).includes("रोल नंबर"));
});

Deno.test("teacher fix updates marks and stores a correction", async () => {
  const env = setup();
  const wa = "919800000001";
  await signUpTeacher(env, wa);
  await env.send(wa, { type: "image", mediaId: "q1", text: "paper" });
  await env.send(wa, { text: "done" });
  const paper = [...env.repo.papers.values()][0];
  await env.repo.updatePaper(paper.id, {
    subject: "science",
    scheme: [{ q: "3", max: 2, type: "numerical", question: "Find speed", points: [] }],
  });
  await env.send(wa, { type: "image", mediaId: "a1", text: "12" });
  await env.send(wa, { text: "done" });
  const copy = [...env.repo.copies.values()][0];
  await env.repo.updateCopy(copy.id, {
    reading_a: [{ q: "3", text: "v = 20", illegible: false }],
    result: {
      marks: [{ q: "3", awarded: 2, max: 2, confidence: 0.9, lost: "", good: "", needs_teacher: false }],
      total: 2,
      max_total: 2,
      needs_teacher: false,
      handwriting_score: 4,
      weakest_topic: "",
      practice_questions: [],
    },
  });
  const out = await env.send(wa, { text: "fix 12 q3 1 unit missing" });
  assert(bodyOf(out).includes("1"));
  const updated = env.repo.copies.get(copy.id)!;
  assertEquals(updated.result?.total, 1);
  assertEquals(env.repo.corrections.length, 1);
  assertEquals(env.repo.corrections[0].reason, "unit missing");
  assertEquals(env.repo.corrections[0].student_answer_text, "v = 20");
  assert(env.repo.jobs.some((j) => j.kind === "send_report"));
});

Deno.test("parent joins through the link, consents and picks languages", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";

  let out = await env.send(p, { text: `JOIN ${teacher.consent_link_code}` });
  assertEquals(out[0].kind, "list"); // language first
  out = await env.send(p, { type: "interactive", replyId: "ui_lang:hi" });
  assert(bodyOf(out).includes("गोपनीयता")); // Hindi privacy notice
  await env.send(p, { type: "interactive", replyId: "consent:yes" });
  await env.send(p, { text: "12" });
  await env.send(p, { text: "Aarav" });
  await env.send(p, { type: "interactive", replyId: "board:CBSE" });
  await env.send(p, { text: "9" });
  await env.send(p, { text: "1,5,6" });
  await env.send(p, { type: "interactive", replyId: "report_lang:en" });
  out = await env.send(p, { type: "interactive", replyId: "voice_lang:mr" });
  assert(bodyOf(out).includes("₹199"));

  const parent = [...env.repo.parents.values()][0];
  assertEquals(parent.report_lang, "en");
  assertEquals(parent.voice_lang, "mr");
  const link = env.repo.links[0];
  assertEquals(link.subjects, ["english", "science", "maths"]);
  assertEquals(link.consent_at, "2026-12-07T10:00:00.000Z");
  const student = env.repo.students.get(link.student_id)!;
  assertEquals(student.roll_no, "12");
  assertEquals(student.board, "CBSE");
  assertEquals(student.standard, 9);
});

Deno.test("parent who declines consent leaves nothing behind", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";
  await env.send(p, { text: `JOIN ${teacher.consent_link_code}` });
  await env.send(p, { type: "interactive", replyId: "ui_lang:en" });
  await env.send(p, { type: "interactive", replyId: "consent:no" });
  assertEquals(env.repo.parents.size, 0);
  assertEquals(env.repo.links.length, 0);
});

Deno.test("parent opt-out and delete are recorded", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";
  for (
    const m of [
      { text: `JOIN ${teacher.consent_link_code}` },
      { type: "interactive", replyId: "ui_lang:en" },
      { type: "interactive", replyId: "consent:yes" },
      { text: "7" },
      { text: "skip" },
      { type: "interactive", replyId: "board:STATE" },
      { text: "6" },
      { text: "all" },
      { type: "interactive", replyId: "report_lang:mr" },
      { type: "interactive", replyId: "voice_lang:mr" },
    ] as Partial<InMsg>[]
  ) await env.send(p, m);
  assertEquals(env.repo.links[0].subjects.length, 8);
  await env.send(p, { text: "optout" });
  assertEquals(env.repo.links[0].learning_opt_out, true);
  await env.send(p, { text: "delete" });
  assertEquals(env.repo.jobs.at(-1)?.kind, "delete_request");
});

Deno.test("unsubscribed parent cannot upload copies", async () => {
  const env = setup();
  await signUpTeacher(env);
  const teacher = [...env.repo.teachers.values()][0];
  const p = "919800000099";
  for (
    const m of [
      { text: `JOIN ${teacher.consent_link_code}` },
      { type: "interactive", replyId: "ui_lang:en" },
      { type: "interactive", replyId: "consent:yes" },
      { text: "7" },
      { text: "skip" },
      { type: "interactive", replyId: "board:STATE" },
      { text: "6" },
      { text: "all" },
      { type: "interactive", replyId: "report_lang:en" },
      { type: "interactive", replyId: "voice_lang:en" },
    ] as Partial<InMsg>[]
  ) await env.send(p, m);
  const before = env.repo.copies.size;
  await env.send(p, { type: "image", mediaId: "x", text: "maths" });
  assertEquals(env.repo.copies.size, before);

  const parent = [...env.repo.parents.values()][0];
  env.repo.activeSubs.add(`${parent.id}:${env.repo.links[0].student_id}`);
  await env.send(p, { type: "image", mediaId: "x", text: "maths" });
  await env.send(p, { text: "done" });
  assertEquals(env.repo.copies.size, before + 1);
  assertEquals(env.repo.jobs.at(-1)?.kind, "mark_copy");
});
