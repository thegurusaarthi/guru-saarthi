import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import { type PaperSpec, specTotal, tooSimilar, validateSpec } from "../supabase/functions/_shared/papermaker.ts";
import {
  ApiError,
  type Draft,
  paperMakerAccess,
  paperMakerAction,
  type PaperStore,
} from "../supabase/functions/_shared/papermaker_api.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryRepo } from "./memory_repo.ts";

class PaperAI implements AIProvider {
  calls: AIRequest[] = [];
  n = 0;
  async json<T>(req: AIRequest): Promise<T> {
    this.calls.push(req);
    if (req.purpose === "syllabus_topics") return { topics: ["Fractions", "Decimals", "Geometry"] } as T;
    if (req.purpose === "paper_generate") {
      const count = (req.prompt.match(/(\d+) question\(s\)/g) ?? []).reduce((a, m) => a + Number(m.split(" ")[0]), 0);
      const groups = (req.prompt.match(/(\d+) grouped question\(s\)/g) ?? []).reduce(
        (a, m) => a + Number(m.split(" ")[0]),
        0,
      );
      return {
        questions: [
          ...Array.from({ length: count }, (_, i) => ({
            topic: "x",
            difficulty: "easy",
            type: "short",
            marks: 1,
            // Question 1 copies a stored question; the rest are new.
            question: i === 0 ? "Add 1/2 and 1/4 and simplify." : `New question ${i + 1}`,
          })),
          ...Array.from({ length: groups }, (_, i) => ({
            topic: "x",
            difficulty: "medium",
            type: "case",
            marks: 5,
            question: `Study the figure and answer ${i + 1}:`,
            figure: i === 0
              ? { kind: "geometry", triangle: { names: "ABC", AB: 6, BC: 8, B: 60 }, unit: "cm" }
              : { kind: "diagram", name: "human_heart", labels: "numbers", onclick: "alert(1)" },
            parts: [{ question: "Find AC.", marks: 2 }, { question: "Find the area.", marks: 2 }, {
              question: "Name it.",
              marks: 2,
            }],
          })),
        ],
      } as T;
    }
    if (req.purpose === "paper_regenerate") return { question: `Rewritten ${++this.n}`, type: "short" } as T;
    if (req.purpose === "paper_key") {
      const ids = [...req.prompt.matchAll(/^(Q\d+(?:\([a-z]\))?) /gm)].map((m) => m[1]);
      return { items: ids.map((q) => ({ q, answer: `answer ${q}`, points: ["step (1)"] })) } as T;
    }
    throw new Error("unexpected " + req.purpose);
  }
}

class MemoryPapers implements PaperStore {
  drafts = new Map<string, Draft>();
  topics = new Map<string, string[]>();
  stored = ["Add 1/2 and 1/4 and simplify."];
  enabled: { standard: string; board: null }[] = [];
  async cachedTopics(_b: unknown, standard: string, subject: string) {
    return this.topics.get(`${standard}|${subject}`) ?? null;
  }
  async saveTopics(_b: unknown, standard: string, subject: string, topics: string[]) {
    this.topics.set(`${standard}|${subject}`, topics);
  }
  async patterns() {
    return [{ type: "short", questions: 40, avg_marks: 2, score_pct: 58 }];
  }
  async storedQuestions() {
    return this.stored;
  }
  staffOf = new Map<string, string[]>(); // class owner → staff teacher ids
  async figureUploadUrl(path: string) {
    return `https://upload/${path}`;
  }
  async figureViewUrls(paths: string[]) {
    return Object.fromEntries(paths.map((p) => [p, `https://view/${p}`]));
  }
  async countTeacherDrafts(teacherId: string) {
    const ids = [teacherId, ...(this.staffOf.get(teacherId) ?? [])];
    return [...this.drafts.values()].filter((d) => ids.includes(d.teacher_id)).length;
  }
  async countInstitutionDrafts(institutionId: string, standard: string) {
    return [...this.drafts.values()].filter((d) => d.institution_id === institutionId && d.standard === standard)
      .length;
  }
  async enabledStandards() {
    return this.enabled;
  }
  async createDraft(d: Omit<Draft, "id" | "created_at" | "answer_key" | "regenerations" | "status" | "paper_id">) {
    const draft: Draft = {
      ...d,
      id: `d${this.drafts.size + 1}`,
      created_at: "2026-12-12",
      answer_key: null,
      regenerations: 0,
      status: "draft",
      paper_id: null,
    };
    this.drafts.set(draft.id, structuredClone(draft));
    return draft;
  }
  async getDraft(id: string) {
    return structuredClone(this.drafts.get(id) ?? null);
  }
  async updateDraft(id: string, patch: Partial<Draft>) {
    Object.assign(this.drafts.get(id)!, structuredClone(patch));
  }
  async recentDrafts(teacherId: string) {
    return [...this.drafts.values()].filter((d) => d.teacher_id === teacherId);
  }
}

const spec: PaperSpec = {
  board: "STATE",
  standard: "7",
  subject: "Mathematics",
  total_marks: 10,
  language: "English",
  sections: [
    { topic: "Fractions", count: 3, marks_each: 2, difficulty: "easy" },
    { topic: "Geometry", count: 1, marks_each: 4, difficulty: "hard", type: "long" },
  ],
};

async function setup() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const store = new MemoryPapers();
  const ai = new PaperAI();
  const c = await repo.getOrCreateContact("91T");
  const teacher = await repo.createTeacher(c.id, {});
  const t = repo.teachers.get(teacher.id)!;
  t.plan = "pro";
  t.plan_until = "2027-02-01T00:00:00Z";
  t.paper_maker_until = "2027-01-01T00:00:00Z";
  const deps = { repo, accounts, store, ai, now: new Date("2026-12-12T10:00:00Z") };
  const call = (action: string, body: Record<string, unknown> = {}) => paperMakerAction(teacher.id, action, body, deps);
  return { repo, accounts, store, ai, teacher: t, deps, call };
}

Deno.test("spec must add up to the total marks", () => {
  assertEquals(specTotal(spec), 10);
  assertEquals(validateSpec(spec), null);
  assert(validateSpec({ ...spec, total_marks: 20 })!.includes("add up to 10"));
  assert(validateSpec({ ...spec, sections: [{ ...spec.sections[0], marks_each: 0.3 }] })!.includes("halves"));
});

Deno.test("near-copies of stored questions are caught", () => {
  const q = {
    id: "Q1",
    topic: "",
    difficulty: "easy" as const,
    type: "short",
    marks: 1,
    question: "Add 1/2 and 1/4, and simplify",
  };
  assertEquals(tooSimilar([q], ["Add 1/2 and 1/4 and simplify."]), [0]);
  assertEquals(tooSimilar([q], ["Name three types of triangles."]), []);
});

Deno.test("Paper Maker: topics, generate, edit, rewrite, approve -> ready-to-check paper", async () => {
  const w = await setup();
  const init = await w.call("init") as { access: { allowed: boolean; limit: number }; standards: unknown[] };
  assertEquals([init.access.allowed, init.access.limit, init.standards.length], [true, 30, 8]);
  const topics = await w.call("topics", { board: "STATE", standard: "7", subject: "Mathematics" });
  assertEquals(topics, { topics: ["Fractions", "Decimals", "Geometry"] });
  await w.call("topics", { board: "STATE", standard: "7", subject: "Mathematics" });
  assertEquals(w.ai.calls.filter((c) => c.purpose === "syllabus_topics").length, 1); // cached

  const draft = await w.call("generate", { spec }) as Draft;
  assertEquals(draft.questions.map((q) => [q.id, q.topic, q.marks, q.difficulty]), [
    ["Q1", "Fractions", 2, "easy"],
    ["Q2", "Fractions", 2, "easy"],
    ["Q3", "Fractions", 2, "easy"],
    ["Q4", "Geometry", 4, "hard"],
  ]);
  assert(draft.questions[0].question.startsWith("Rewritten")); // the copied question was replaced
  const gen = w.ai.calls.find((c) => c.purpose === "paper_generate")!;
  assert(gen.prompt.includes("students scored 58%"));

  // Teacher edits Q2 directly, then asks for a new Q3.
  const edited = draft.questions.map((q) =>
    q.id === "Q2" ? { ...q, question: "My own question", difficulty: "medium" } : q
  );
  const saved = await w.call("save", { draft_id: draft.id, questions: edited }) as Draft;
  assertEquals([saved.questions[1].question, saved.questions[1].difficulty], ["My own question", "medium"]);
  const re = await w.call("regenerate", { draft_id: draft.id, qid: "Q3", instruction: "use a word problem" }) as Draft;
  assert(re.questions[2].question.startsWith("Rewritten"));
  assertEquals(re.questions[1].question, "My own question");
  assert(w.ai.calls.findLast((c) => c.purpose === "paper_regenerate")!.prompt.includes("word problem"));

  const approved = await w.call("approve", { draft_id: draft.id }) as Draft;
  assertEquals(approved.status, "approved");
  assertEquals(approved.answer_key!.map((k) => [k.q, k.max]), [["Q1", 2], ["Q2", 2], ["Q3", 2], ["Q4", 4]]);
  const paper = await w.repo.latestPaper(w.teacher.id);
  assert(paper!.scheme_approved && paper!.scheme!.length === 4 && paper!.subject === "maths");
  await rejects(() => w.call("save", { draft_id: draft.id, questions: edited }), ApiError);
});

Deno.test("Paper Maker access: needs Pro and the add-on; 30 papers a month; schools need the standard enabled", async () => {
  const w = await setup();
  w.teacher.paper_maker_until = null;
  await rejects(() => w.call("generate", { spec }), (e: ApiError) => e.status === 402 && e.message === "need_addon");
  w.teacher.paper_maker_until = "2027-01-01T00:00:00Z";
  for (let i = 0; i < 30; i++) await w.call("generate", { spec });
  await rejects(() => w.call("generate", { spec }), (e: ApiError) => e.message === "limit");

  // Another teacher cannot open this teacher's paper.
  const c2 = await w.repo.getOrCreateContact("92T");
  const t2 = await w.repo.createTeacher(c2.id, {});
  await rejects(() => paperMakerAction(t2.id, "get", { draft_id: "d1" }, w.deps), (e: ApiError) => e.status === 404);

  // School staff: only enabled standards.
  const inst = w.accounts.addInstitution("school", "Sunrise");
  const c3 = await w.repo.getOrCreateContact("93T");
  const staff = await w.repo.createTeacher(c3.id, { institution_id: inst.id });
  await rejects(() => paperMakerAction(staff.id, "generate", { spec }, w.deps), (e: ApiError) => e.status === 402);
  w.store.enabled = [{ standard: "7", board: null }];
  const d = await paperMakerAction(staff.id, "generate", { spec }, w.deps) as Draft;
  assertEquals(d.institution_id, inst.id);
});

Deno.test("Paper Maker access: class staff use the owner's plan and share the 30; a free trial includes it", async () => {
  const w = await setup();
  // The owner has Teacher Pro and the add-on (setup); their staff member has no plan of their own.
  const c2 = await w.repo.getOrCreateContact("95T");
  const staff = await w.repo.createTeacher(c2.id, { class_owner_id: w.teacher.id } as never);
  w.store.staffOf.set(w.teacher.id, [staff.id]);
  const a = await paperMakerAccess(staff.id, w.deps);
  assert(a.allowed);
  for (let i = 0; i < 20; i++) await w.call("generate", { spec });
  for (let i = 0; i < 10; i++) await paperMakerAction(staff.id, "generate", { spec }, w.deps);
  await rejects(() => paperMakerAction(staff.id, "generate", { spec }, w.deps), (e: ApiError) => e.message === "limit");
  // Owner without the add-on: staff are refused too.
  w.teacher.paper_maker_until = null;
  assertEquals((await paperMakerAccess(staff.id, w.deps)).reason, "need_addon");

  // A teacher on the free trial (no Pro, no add-on) can make papers.
  const c3 = await w.repo.getOrCreateContact("96T");
  const trial = await w.repo.createTeacher(c3.id, { trial_until: "2026-12-20T00:00:00Z" } as never);
  assert((await paperMakerAccess(trial.id, w.deps)).allowed);
  w.repo.teachers.get(trial.id)!.trial_until = "2026-12-01T00:00:00Z";
  assertEquals((await paperMakerAccess(trial.id, w.deps)).reason, "need_pro");
});

Deno.test("Paper Maker: grouped questions with a figure; parts add up; key per part; teachers' own pictures", async () => {
  const w = await setup();
  const gspec: PaperSpec = {
    board: "STATE",
    standard: "9",
    subject: "Mathematics",
    total_marks: 14,
    language: "English",
    sections: [
      { topic: "Triangles", count: 1, marks_each: 4, difficulty: "easy" },
      { topic: "Triangles", count: 2, marks_each: 5, difficulty: "medium", parts: 3, figure: true },
    ],
  };
  const draft = await w.call("generate", { spec: gspec }) as Draft;
  const [single, g1, g2] = draft.questions;
  assertEquals(single.parts, undefined);
  // Parts keep their order and add up to the question's 5 marks (the writer gave 6).
  assertEquals(g1.parts!.map((p) => [p.id, p.marks]), [["a", 2], ["b", 2], ["c", 1]]);
  assertEquals(g1.figure, { kind: "geometry", triangle: { names: "ABC", AB: 6, BC: 8, B: 60 }, unit: "cm" });
  // Only plain data is kept in a figure (no handlers or odd keys).
  assertEquals(g2.figure, { kind: "diagram", name: "human_heart", labels: "numbers", onclick: "alert(1)" });
  const gen = w.ai.calls.find((c) => c.purpose === "paper_generate")!;
  assert(gen.prompt.includes("2 grouped question(s), each 5 marks in 3 parts (a)–(c)"));
  assert(gen.prompt.includes('"kind":"ray"'));

  // The teacher swaps g2's figure for their own picture; one outside their folder is dropped.
  const up = await w.call("figure_upload", { type: "image/jpeg" }) as { path: string; upload_url: string };
  assert(up.path.startsWith(`figures/${w.teacher.id}/`) && up.upload_url.includes(up.path));
  await rejects(() => w.call("figure_upload", { type: "image/gif" }), /JPG, PNG or WebP/);
  const edited = draft.questions.map((q, i) =>
    i === 2 ? { ...q, figure: { kind: "image", path: up.path, caption: "Fig. 2" } } : i === 1
      ? {
        ...q,
        figure: { kind: "image", path: `figures/${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}/abcdefgh.jpg` },
      }
      : q
  );
  const saved = await w.call("save", { draft_id: draft.id, questions: edited }) as Draft;
  assertEquals(saved.questions[2].figure, { kind: "image", path: up.path, caption: "Fig. 2" });
  assertEquals(saved.questions[1].figure, undefined);
  const urls = await w.call("figure_urls", { paths: [up.path, "figures/other/x.jpg"] }) as {
    urls: Record<string, string>;
  };
  assertEquals(Object.keys(urls.urls), [up.path]);

  // Approving: one key item per part, the figure described in words, the picture shown to the key writer.
  const pics: string[] = [];
  const deps = {
    ...w.deps,
    readPicture: async (p: string) => (pics.push(p), { bytes: new Uint8Array([1]), mime: "image/jpeg" }),
  };
  const approved = await paperMakerAction(w.teacher.id, "approve", { draft_id: draft.id }, deps) as Draft;
  assertEquals(approved.answer_key!.map((k) => [k.q, k.max]), [
    ["Q1", 4],
    ["Q2(a)", 2],
    ["Q2(b)", 2],
    ["Q2(c)", 1],
    ["Q3(a)", 2],
    ["Q3(b)", 2],
    ["Q3(c)", 1],
  ]);
  assertEquals(pics, [up.path]);
  const key = w.ai.calls.findLast((c) => c.purpose === "paper_key")!;
  assertEquals(key.images?.length, 1);
  assert(
    key.prompt.includes(
      "Q3(b) (2 marks, case): Study the figure and answer 2: Figure: the teacher's own picture (Fig. 2). (b) Find the area.",
    ),
  );
});
