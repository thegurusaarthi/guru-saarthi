// Result sheets for teachers and whole-institution analysis for Principals and Heads of Department.
// Numbers are computed here; the AI only writes the suggestions, in one short call per sheet.

import type { CopyStat } from "./accounts.ts";
import type { AIProvider } from "./ai.ts";
import { LANG_NAMES } from "./i18n.ts";
import type { Lang } from "./types.ts";

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export interface SheetNumbers {
  copies: number;
  average_pct: number;
  highest: { roll: string; pct: number } | null;
  lowest: { roll: string; pct: number } | null;
  bands: { label: string; count: number }[];
  weak_questions: { q: string; avg_pct: number }[];
  weak_topics: { topic: string; count: number }[];
  rows: { roll: string; total: number; max: number }[];
}

export function sheetNumbers(stats: CopyStat[]): SheetNumbers {
  const rows = stats.map((s) => ({ roll: s.roll_no, total: s.total, max: s.max_total }))
    .sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
  const pcts = stats.map((s) => ({ roll: s.roll_no, pct: pct(s.total, s.max_total) })).sort((a, b) => b.pct - a.pct);
  const bands = [
    { label: "75% and above", count: pcts.filter((p) => p.pct >= 75).length },
    { label: "50–74%", count: pcts.filter((p) => p.pct >= 50 && p.pct < 75).length },
    { label: "35–49%", count: pcts.filter((p) => p.pct >= 35 && p.pct < 50).length },
    { label: "below 35%", count: pcts.filter((p) => p.pct < 35).length },
  ];
  const perQ = new Map<string, { got: number; max: number }>();
  for (const s of stats) {
    for (const m of s.marks ?? []) {
      const e = perQ.get(m.q) ?? { got: 0, max: 0 };
      e.got += m.awarded;
      e.max += m.max;
      perQ.set(m.q, e);
    }
  }
  const weak_questions = [...perQ.entries()].map(([q, e]) => ({ q, avg_pct: pct(e.got, e.max) }))
    .sort((a, b) => a.avg_pct - b.avg_pct).slice(0, 3);
  const topics = new Map<string, number>();
  for (const s of stats) if (s.weakest_topic) topics.set(s.weakest_topic, (topics.get(s.weakest_topic) ?? 0) + 1);
  const weak_topics = [...topics.entries()].map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count).slice(0, 3);
  const totalGot = stats.reduce((a, s) => a + s.total, 0);
  const totalMax = stats.reduce((a, s) => a + s.max_total, 0);
  return {
    copies: stats.length,
    average_pct: pct(totalGot, totalMax),
    highest: pcts[0] ?? null,
    lowest: pcts[pcts.length - 1] ?? null,
    bands,
    weak_questions,
    weak_topics,
    rows,
  };
}

export function sheetText(title: string, n: SheetNumbers, withRows: boolean): string {
  const lines = [
    `*${title}*`,
    `Copies: ${n.copies} · Class average: ${n.average_pct}%`,
    n.highest
      ? `Highest: roll ${n.highest.roll} (${n.highest.pct}%) · Lowest: roll ${n.lowest!.roll} (${n.lowest!.pct}%)`
      : "",
    n.bands.map((b) => `${b.label}: ${b.count}`).join(" · "),
    n.weak_questions.length
      ? `Hardest questions: ${n.weak_questions.map((w) => `Q${w.q} (${w.avg_pct}%)`).join(", ")}`
      : "",
    n.weak_topics.length ? `Common weak topics: ${n.weak_topics.map((w) => `${w.topic} (${w.count})`).join(", ")}` : "",
  ].filter(Boolean);
  if (withRows) lines.push("", ...n.rows.map((r) => `${r.roll}: ${r.total}/${r.max}`));
  return lines.join("\n").slice(0, 4000);
}

/** Subject-wise suggestions for the teacher (Teacher Pro, schools and colleges). */
export async function teacherSuggestions(
  ai: AIProvider,
  n: SheetNumbers,
  subject: string,
  lang: Lang,
): Promise<string> {
  const res = await ai.json<{ suggestions: string }>({
    role: "write",
    purpose: "sheet",
    system:
      "You advise Indian school and college teachers on what to re-teach after a class test. Practical, specific, kind. Never invent numbers.",
    prompt: `Subject: ${subject}. Class results: ${JSON.stringify({ ...n, rows: undefined })}.
Write 3 or 4 short numbered suggestions for the next class: what to re-teach, which practice to give, and how to help the students below 35%. Write in ${
      LANG_NAMES[lang]
    }. Under 700 characters. Return JSON {"suggestions": "..."}.`,
    temperature: 0.3,
  });
  return String(res.suggestions ?? "");
}

export interface GroupRow {
  group: string; // "8A · maths"
  copies: number;
  average_pct: number;
}

export function institutionNumbers(stats: CopyStat[]): { rows: GroupRow[]; overall_pct: number; copies: number } {
  const groups = new Map<string, { got: number; max: number; copies: number }>();
  for (const s of stats) {
    const key = `${s.standard_label ?? "?"}${s.division_name ?? ""} · ${s.subject ?? "test"}`;
    const g = groups.get(key) ?? { got: 0, max: 0, copies: 0 };
    g.got += s.total;
    g.max += s.max_total;
    g.copies += 1;
    groups.set(key, g);
  }
  const rows = [...groups.entries()].map(([group, g]) => ({ group, copies: g.copies, average_pct: pct(g.got, g.max) }))
    .sort((a, b) => a.group.localeCompare(b.group, undefined, { numeric: true }));
  const got = stats.reduce((a, s) => a + s.total, 0);
  const max = stats.reduce((a, s) => a + s.max_total, 0);
  return { rows, overall_pct: pct(got, max), copies: stats.length };
}

/** Analysis for the Principal or Head of Department only. */
export async function institutionSuggestions(
  ai: AIProvider,
  name: string,
  nums: { rows: GroupRow[]; overall_pct: number; copies: number },
  lang: Lang,
): Promise<string> {
  const res = await ai.json<{ analysis: string }>({
    role: "write",
    purpose: "institution_report",
    system:
      "You advise the Principal or Head of Department of an Indian school or college on test results. Be specific, fair and practical. Never invent numbers, and never single out individual students.",
    prompt: `${name}, checked copies in the last 30 days: ${JSON.stringify(nums)}.
Write: 2 lines on overall performance; the classes and subjects that need attention and why; 3 numbered suggestions for teachers and for the management. Write in ${
      LANG_NAMES[lang]
    }. Under 1,200 characters. Return JSON {"analysis": "..."}.`,
    temperature: 0.3,
  });
  return String(res.analysis ?? "");
}
