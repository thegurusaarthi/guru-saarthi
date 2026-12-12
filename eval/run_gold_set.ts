// Gold-set evaluation: run the real marking pipeline on teacher-marked copies and score it.
//
// Data layout (kept out of git, children's work is private):
//   eval/data/cases.json  -> [{ "id", "board", "standard", "subject", "scheme": [...SchemeItem],
//                               "pages": ["case1/p1.jpg", ...], "teacher_marks": { "1": 2, "2a": 0.5 } }]
//   eval/data/<files>     -> page images referenced above
//
// Run: GEMINI_API_KEY=... deno task eval            (or the "Gold-set evaluation" GitHub Action)
// Output: eval/results.json and a summary table printed to the console / Action summary.

import { GeminiProvider } from "../supabase/functions/_shared/ai.ts";
import { runPipeline } from "../supabase/functions/_shared/marking.ts";
import type { Board, SchemeItem, Subject } from "../supabase/functions/_shared/types.ts";

interface Case {
  id: string;
  board: Board | null;
  standard: number | null;
  subject: Subject;
  scheme: SchemeItem[];
  pages: string[];
  teacher_marks: Record<string, number>;
}

const dir = new URL("./data/", import.meta.url);
const cases: Case[] = JSON.parse(await Deno.readTextFile(new URL("cases.json", dir)));
const model = Deno.env.get("GEMINI_MODEL_MARK") ?? "gemini-3.5-flash-lite";
const ai = new GeminiProvider({
  apiKey: Deno.env.get("GEMINI_API_KEY")!,
  models: { read: Deno.env.get("GEMINI_MODEL_READ") ?? model, mark: model, write: model },
});

function mime(p: string) {
  return p.endsWith(".png") ? "image/png" : p.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
}

interface Row {
  case: string;
  subject: Subject;
  q: string;
  type: string;
  teacher: number;
  ai: number;
  flagged: boolean;
}
const rows: Row[] = [];
const failures: string[] = [];

for (const c of cases) {
  try {
    const pages = await Promise.all(
      c.pages.map(async (p) => ({ bytes: await Deno.readFile(new URL(p, dir)), mime: mime(p) })),
    );
    const out = await runPipeline(ai, {
      pages,
      board: c.board,
      standard: c.standard,
      subject: c.subject,
      scheme: c.scheme,
      handwritingNotes: [],
      teacherRules: [],
      findMemory: async () => [],
    });
    if (out.status === "photo_rejected") {
      failures.push(`${c.id}: photo rejected (${out.issues.join(", ")})`);
      continue;
    }
    for (const m of out.result.marks) {
      const teacher = c.teacher_marks[m.q];
      if (teacher === undefined) continue;
      rows.push({
        case: c.id,
        subject: c.subject,
        q: m.q,
        type: c.scheme.find((s) => s.q === m.q)?.type ?? "",
        teacher,
        ai: m.awarded,
        flagged: m.needs_teacher,
      });
    }
  } catch (e) {
    failures.push(`${c.id}: ${e}`);
  }
}

function score(rs: Row[]) {
  const n = rs.length || 1;
  const auto = rs.filter((r) => !r.flagged);
  return {
    answers: rs.length,
    within_half_mark: +(rs.filter((r) => Math.abs(r.ai - r.teacher) <= 0.5).length / n).toFixed(3),
    exact: +(rs.filter((r) => r.ai === r.teacher).length / n).toFixed(3),
    flagged_share: +(rs.filter((r) => r.flagged).length / n).toFixed(3),
    // What parents would see without a teacher check: accuracy on answers NOT flagged.
    unflagged_within_half_mark: +(auto.filter((r) => Math.abs(r.ai - r.teacher) <= 0.5).length / (auto.length || 1))
      .toFixed(3),
  };
}

const bySubject: Record<string, ReturnType<typeof score>> = {};
for (const s of new Set(rows.map((r) => r.subject))) bySubject[s] = score(rows.filter((r) => r.subject === s));
const byType: Record<string, ReturnType<typeof score>> = {};
for (const t of new Set(rows.map((r) => r.type))) byType[t] = score(rows.filter((r) => r.type === t));

const result = { model, overall: score(rows), bySubject, byType, failures, rows };
await Deno.writeTextFile(new URL("./results.json", import.meta.url), JSON.stringify(result, null, 2));

const GATE = 0.9;
const lines = [
  `## Gold-set results (${model})`,
  "",
  "| Group | Answers | Within ½ mark | Exact | Flagged | Unflagged within ½ | Passes gate (${GATE * 100}%)? |".replace(
    "${GATE * 100}",
    String(GATE * 100),
  ),
  "| --- | --- | --- | --- | --- | --- | --- |",
  ...Object.entries({
    overall: result.overall,
    ...bySubject,
    ...Object.fromEntries(Object.entries(byType).map(([k, v]) => [`type: ${k}`, v])),
  })
    .map(([k, v]) =>
      `| ${k} | ${v.answers} | ${v.within_half_mark} | ${v.exact} | ${v.flagged_share} | ${v.unflagged_within_half_mark} | ${
        v.unflagged_within_half_mark >= GATE ? "yes" : "no"
      } |`
    ),
  "",
  failures.length ? `Failures:\n${failures.map((f) => `- ${f}`).join("\n")}` : "No failures.",
];
console.log(lines.join("\n"));
const summary = Deno.env.get("GITHUB_STEP_SUMMARY");
if (summary) await Deno.writeTextFile(summary, lines.join("\n"), { append: true });
