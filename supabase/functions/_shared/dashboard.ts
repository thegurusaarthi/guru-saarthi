// Data for the private dashboards (teachers, Principals / Heads of Department, paid parents).
// Everything here is arithmetic on stored results plus suggestions that were already saved: opening a
// dashboard never calls the AI, so it costs nothing extra.

import type { Accounts, CopyStat } from "./accounts.ts";
import { institutionNumbers, sheetNumbers } from "./analysis.ts";
import type { Repo } from "./repo.ts";

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** Average percent per ISO week (Monday start), oldest first. */
export function weeklyTrend(stats: CopyStat[]): { week: string; average_pct: number; copies: number }[] {
  const weeks = new Map<string, { got: number; max: number; copies: number }>();
  for (const s of stats) {
    if (!s.created_at) continue;
    const d = new Date(s.created_at);
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    const key = monday.toISOString().slice(0, 10);
    const w = weeks.get(key) ?? { got: 0, max: 0, copies: 0 };
    w.got += s.total;
    w.max += s.max_total;
    w.copies += 1;
    weeks.set(key, w);
  }
  return [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([week, w]) => ({ week, average_pct: pct(w.got, w.max), copies: w.copies }));
}

export interface DashboardDeps {
  repo: Repo;
  accounts: Accounts;
  now: Date;
  /** Download link for a copy kept in Google Drive. */
  fileLink?: (fileId: string, name: string) => Promise<string>;
  /** The short link to a pen-checked copy (works as long as the copy is kept). */
  copyLink?: (copyId: string) => Promise<string>;
}

export async function teacherDashboard(teacherId: string, d: DashboardDeps) {
  const teacher = await d.repo.getTeacher(teacherId);
  if (!teacher) return null;
  const contact = await d.repo.getContact(teacher.contact_id);
  const since = new Date(d.now.getTime() - 120 * 864e5).toISOString();
  const stats = await d.accounts.copyStats({ teacherId, sinceIso: since });
  const papers = await d.accounts.teacherPapers(teacherId, 12);
  const paperViews = papers.map((p) => {
    const ps = stats.filter((s) => s.paper_id === p.id);
    return { ...p, numbers: ps.length ? sheetNumbers(ps) : null };
  }).filter((p) => p.numbers);
  // Each student's percentage on each paper, for a per-student trend.
  const students = new Map<string, { roll: string; group: string; scores: { date: string; pct: number }[] }>();
  for (const s of stats) {
    const group = s.standard_label ? `${s.standard_label}${s.division_name ?? ""}` : "";
    const key = `${group}|${s.roll_no}`;
    const e = students.get(key) ?? { roll: s.roll_no, group, scores: [] };
    e.scores.push({ date: (s.created_at ?? "").slice(0, 10), pct: pct(s.total, s.max_total) });
    students.set(key, e);
  }
  const rows = [...students.values()].map((s) => {
    s.scores.sort((a, b) => a.date.localeCompare(b.date));
    const first = s.scores[0]?.pct ?? 0;
    const last = s.scores.at(-1)?.pct ?? 0;
    return { ...s, latest_pct: last, change: s.scores.length > 1 ? last - first : null };
  }).sort((a, b) => a.group.localeCompare(b.group) || a.roll.localeCompare(b.roll, undefined, { numeric: true }));
  return {
    kind: "teacher" as const,
    title: contact?.name ? `${contact.name}'s classes` : "Your classes",
    generated_at: d.now.toISOString(),
    overall: { copies: stats.length, ...(stats.length ? { average_pct: sheetNumbers(stats).average_pct } : {}) },
    trend: weeklyTrend(stats),
    papers: paperViews,
    students: rows,
    needs_help: rows.filter((r) => r.latest_pct < 35).map((r) => `${r.group} ${r.roll}`.trim()),
  };
}

export async function institutionDashboard(institutionId: string, d: DashboardDeps) {
  const inst = await d.accounts.getInstitution(institutionId);
  if (!inst) return null;
  const since30 = new Date(d.now.getTime() - 30 * 864e5).toISOString();
  const since120 = new Date(d.now.getTime() - 120 * 864e5).toISOString();
  const recent = await d.accounts.copyStats({ institutionId, sinceIso: since30 });
  const longer = await d.accounts.copyStats({ institutionId, sinceIso: since120 });
  const saved = inst as unknown as { analysis?: string | null; analysis_at?: string | null };
  return {
    kind: "institution" as const,
    title: inst.name,
    generated_at: d.now.toISOString(),
    last_30_days: institutionNumbers(recent),
    trend: weeklyTrend(longer),
    analysis: saved.analysis ?? null,
    analysis_at: saved.analysis_at ?? null,
  };
}

/**
 * Marks lost to each kind of mistake in the last 30 days ("8 marks lost to missing units in 3 tests"), from the
 * saved results: no AI. Families on a plan only (other copies don't record the kind).
 */
export function mistakeSummary(results: { kinds?: { kind: string; lost: number }[]; created_at: string }[], now: Date) {
  const since = now.getTime() - 30 * 864e5;
  const by = new Map<string, { marks: number; tests: number }>();
  for (const r of results) {
    if (new Date(r.created_at).getTime() < since || !r.kinds?.length) continue;
    const inTest = new Map<string, number>();
    for (const k of r.kinds) inTest.set(k.kind, (inTest.get(k.kind) ?? 0) + k.lost);
    for (const [kind, lost] of inTest) {
      const e = by.get(kind) ?? { marks: 0, tests: 0 };
      e.marks += lost;
      e.tests += 1;
      by.set(kind, e);
    }
  }
  return [...by.entries()].map(([kind, e]) => ({ kind, marks: Math.round(e.marks * 2) / 2, tests: e.tests }))
    .sort((a, b) => b.marks - a.marks);
}

function mergeMistakes(a: ReturnType<typeof mistakeSummary>, b: ReturnType<typeof mistakeSummary>) {
  const m = new Map(a.map((x) => [x.kind, { ...x }]));
  for (const x of b) {
    const e = m.get(x.kind);
    if (e) {
      e.marks += x.marks;
      e.tests += x.tests;
    } else m.set(x.kind, { ...x });
  }
  return [...m.values()].sort((p, q) => q.marks - p.marks);
}

export async function parentDashboard(parentId: string, d: DashboardDeps) {
  if (!(await d.accounts.parentHasPlan(parentId))) return { kind: "parent" as const, locked: true };
  const links = await d.repo.getParentLinks(parentId);
  const children = [];
  const seen = new Set<string>();
  for (const l of links) {
    const childKey = l.child_ref ?? l.student.id;
    const results = await d.accounts.recentResults(l.student.id, 30);
    const topics = new Map<string, number>();
    for (const r of results) if (r.weakest_topic) topics.set(r.weakest_topic, (topics.get(r.weakest_topic) ?? 0) + 1);
    const entry = {
      name: l.student.display_name ?? `Roll ${l.student.roll_no}`,
      class: l.student.standard_label ?? (l.student.standard ? `Std ${l.student.standard}` : ""),
      results: (await Promise.all(results.map(async (r) => ({
        copy_id: r.copy_id ?? null,
        date: r.created_at.slice(0, 10),
        subject: r.subject,
        total: r.total,
        max: r.max_total,
        pct: pct(r.total, r.max_total),
        weakest_topic: r.weakest_topic,
        download: r.checked && r.copy_id && d.copyLink
          ? await d.copyLink(r.copy_id)
          : r.drive_file_id && d.fileLink
          ? await d.fileLink(r.drive_file_id, r.drive_name ?? "copy.pdf")
          : null,
      })))).reverse(),
      // Class tests the teacher is still looking at: no marks until they send them.
      checking: (await d.accounts.heldTests(l.student.id)).map((h) => ({
        subject: h.subject,
        date: h.created_at.slice(0, 10),
      })),
      repeated_weak_topics: [...topics.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])
        .map(([topic, times]) => ({ topic, times })),
      mistakes: mistakeSummary(results, d.now),
    };
    if (seen.has(childKey)) {
      // Same child through a second class: merge into one card.
      const c = children.find((x) => x.key === childKey)!;
      c.mistakes = mergeMistakes(c.mistakes, entry.mistakes);
      c.results.push(...entry.results);
      c.checking.push(...entry.checking);
      c.results.sort((a, b) => a.date.localeCompare(b.date));
      continue;
    }
    seen.add(childKey);
    children.push({ key: childKey, ...entry });
  }
  return {
    kind: "parent" as const,
    locked: false,
    generated_at: d.now.toISOString(),
    children: children.map(({ key, ...c }) => ({ id: key, ...c })),
  };
}
