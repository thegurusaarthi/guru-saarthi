// Flairbary Scan: reading the top of each scanned page, and sorting a class's pages into copies.
//
// The scanner sends the tops of a few pages stacked into one image (cheaper than one image per page).
// A page with a name or roll number at the top starts a copy; the pages after it belong to that copy.
// A copy whose roll number and name match the class list goes straight to marking; anything doubtful
// waits for the teacher on the check-and-fix page.

import type { AIProvider, ImagePart } from "./ai.ts";

export interface RosterEntry {
  id: string;
  roll: string;
  name: string | null;
  standard: number | null;
}

export interface ScanSession {
  id: string;
  /** A class's scan; null for a parent's scan of one child's answer pages. */
  teacher_id: string | null;
  parent_id?: string | null;
  student_id?: string | null;
  contact_id: string;
  paper_id: string;
  division_id: string | null;
  /** Tuition: the batch whose roll list the pages are sorted against. */
  batch_id?: string | null;
  label: string;
  status: "open" | "sorting" | "sorted";
  expires_at: string;
  created_at: string;
  sorted_at?: string | null;
}

export interface ScanPage {
  seq: number;
  path: string;
  thumb_path: string;
  uploaded: boolean;
  new_copy: boolean;
  read_at: string | null;
  first_page: boolean | null;
  read_roll: string | null;
  read_name: string | null;
  roll_sure: boolean | null;
  not_page: boolean;
  student_id: string | null;
  assigned_by: "auto" | "teacher" | null;
  removed: boolean;
  copy_id: string | null;
}

export type DoubtReason =
  | "no_first_page" // pages scanned before any first page
  | "unreadable" // name and roll number could not be read
  | "unsure" // roll number read, but not for certain
  | "name_mismatch" // roll number belongs to one student, the name to another
  | "roll_not_in_class" // roll number not in the class list, but the name matches a student
  | "duplicate"; // a second, separate copy for a student who already has one

export interface SortedCopy {
  key: string; // student id, "new:<roll>" or "doubt:<first seq>"
  student_id: string | null;
  roll: string | null;
  name: string | null;
  read_roll: string | null;
  read_name: string | null;
  seqs: number[];
  ok: boolean;
  reason?: DoubtReason;
  /** Roll number read clearly but not in the class list yet: a student record is created, as with captions. */
  new_student?: boolean;
  /** For doubts: the student we think it probably is. */
  suggestion?: string | null;
}

export interface SortResult {
  copies: SortedCopy[]; // ready for marking
  doubts: SortedCopy[]; // waiting for the teacher
  missing: RosterEntry[]; // class list students without a copy (only when the class is known)
  dropped: number[]; // not a page (hands, desk); the teacher can bring them back
  pending: number[]; // not uploaded or not read yet
}

// ---------- matching ----------

/** "Roll No. 012" → "12", "a - 07" → "A7". */
export function normalizeRoll(s: string | null | undefined): string {
  return (s ?? "")
    .toUpperCase()
    .replace(/ROLL\s*(NO|NUMBER)?\.?|NO\.|#|:/g, "")
    .replace(/[\s\-_/.]/g, "")
    .replace(/(^|[A-Z])0+(\d)/g, "$1$2");
}

/** The roll number to store for a new student: as written, tidied. */
export function cleanRoll(s: string): string {
  return normalizeRoll(s).slice(0, 12);
}

function bigrams(s: string): string[] {
  const t = ` ${
    s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\s]/gu, "").split(/\s+/).filter(Boolean).sort().join(" ")
  } `;
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

/** Similarity of two names, 0..1, ignoring word order, case and accents (Dice coefficient on letter pairs). */
export function nameSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return 0;
  const x = bigrams(a), y = bigrams(b);
  if (!x.length || !y.length) return 0;
  const pool = new Map<string, number>();
  for (const g of y) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of x) {
    const n = pool.get(g) ?? 0;
    if (n > 0) {
      hit++;
      pool.set(g, n - 1);
    }
  }
  return (2 * hit) / (x.length + y.length);
}

function bestByName(name: string | null, roster: RosterEntry[]): RosterEntry | null {
  if (!name) return null;
  const scored = roster.map((r) => ({ r, s: nameSimilarity(name, r.name) })).sort((a, b) => b.s - a.s);
  const [first, second] = scored;
  if (!first || first.s < 0.75) return null;
  if (second && first.s - second.s < 0.12) return null; // two students with similar names: not sure
  return first.r;
}

interface Resolution {
  student: RosterEntry | null;
  newRoll?: string;
  ok: boolean;
  reason?: DoubtReason;
  suggestion?: string | null;
}

type Header = Pick<ScanPage, "read_roll" | "read_name" | "roll_sure">;

function resolve(header: Header | null, roster: RosterEntry[]): Resolution {
  if (!header) return { student: null, ok: false, reason: "no_first_page" };
  const roll = normalizeRoll(header.read_roll);
  const byRoll = roll ? roster.find((r) => normalizeRoll(r.roll) === roll) ?? null : null;
  const byName = bestByName(header.read_name, roster);
  if (byRoll) {
    const sim = nameSimilarity(header.read_name, byRoll.name);
    if (header.read_name && byRoll.name && sim < 0.45 && byName && byName.id !== byRoll.id) {
      return { student: null, ok: false, reason: "name_mismatch", suggestion: byRoll.id };
    }
    if (!header.roll_sure && !(header.read_name && sim >= 0.6)) {
      return { student: null, ok: false, reason: "unsure", suggestion: byRoll.id };
    }
    return { student: byRoll, ok: true };
  }
  if (roll && byName) return { student: null, ok: false, reason: "roll_not_in_class", suggestion: byName.id };
  if (roll && header.roll_sure) return { student: null, ok: true, newRoll: cleanRoll(header.read_roll ?? roll) };
  if (roll) return { student: null, ok: false, reason: "unsure" };
  if (byName && nameSimilarity(header.read_name, byName.name) >= 0.85) return { student: byName, ok: true };
  return { student: null, ok: false, reason: "unreadable", suggestion: byName?.id ?? null };
}

/** Live check for the scanner: who a first page belongs to, as shown on the phone ("Roll 12 · Riya Patil"). */
export function matchHeader(header: Header, roster: RosterEntry[]): {
  ok: boolean;
  student_id: string | null;
  roll: string | null;
  name: string | null;
  new_student?: boolean;
} {
  const r = resolve(header, roster);
  if (r.student) return { ok: r.ok, student_id: r.student.id, roll: r.student.roll, name: r.student.name };
  if (r.newRoll) return { ok: true, student_id: null, roll: r.newRoll, name: header.read_name, new_student: true };
  const s = r.suggestion ? roster.find((x) => x.id === r.suggestion) : null;
  return {
    ok: false,
    student_id: null,
    roll: header.read_roll ?? s?.roll ?? null,
    name: header.read_name ?? s?.name ?? null,
  };
}

// ---------- sorting ----------

/**
 * Sort a scan session's pages into copies. Pages the teacher (or an earlier sort) already placed stay where they
 * are; the rest are grouped by first pages. Pure function: the same pages always sort the same way.
 */
export function sortPages(pages: ScanPage[], roster: RosterEntry[], standard: number | null = null): SortResult {
  const live = pages.filter((p) => !p.removed).sort((a, b) => a.seq - b.seq);
  const fixed = live.filter((p) => p.assigned_by && p.student_id);
  const dropped = live.filter((p) => p.not_page && !p.assigned_by).map((p) => p.seq);
  const pending = live
    .filter((p) => !p.assigned_by && !p.not_page && (!p.uploaded || !p.read_at))
    .map((p) => p.seq);
  const pendingSet = new Set(pending);
  const free = live.filter((p) => !(p.assigned_by && p.student_id) && !p.not_page && !pendingSet.has(p.seq));

  // 1. Group free pages: a first page (or the scanner's "new student" mark) starts a new group.
  const groups: { header: ScanPage | null; pages: ScanPage[] }[] = [];
  for (const p of free) {
    const start = p.new_copy || p.first_page === true;
    const cur = groups[groups.length - 1];
    if (start || !cur) groups.push({ header: start ? p : null, pages: [p] });
    else cur.pages.push(p);
  }

  // 2. Resolve each group, merging a group into the one before when it is the same student
  //    (students write their roll number on supplement sheets too).
  interface Group {
    res: Resolution;
    header: ScanPage | null;
    seqs: number[];
  }
  const resolved: Group[] = [];
  for (const g of groups) {
    const res = resolve(g.header, roster);
    const prev = resolved[resolved.length - 1];
    const same = prev?.res.ok && res.ok && (
      (res.student && prev.res.student?.id === res.student.id) || (res.newRoll && prev.res.newRoll === res.newRoll)
    );
    // A doubtful supplement right after a copy whose roll matches: keep it with that copy.
    const supplement = prev?.res.ok && !res.ok && g.header && normalizeRoll(g.header.read_roll) &&
      normalizeRoll(g.header.read_roll) === normalizeRoll(prev.res.student?.roll ?? prev.res.newRoll ?? "");
    if (prev && (same || supplement)) prev.seqs.push(...g.pages.map((p) => p.seq));
    else resolved.push({ res, header: g.header, seqs: g.pages.map((p) => p.seq) });
  }

  // 3. Build copies: placed pages first, then sorted groups. A second, separate group for the same student is a doubt.
  const byKey = new Map<string, SortedCopy>();
  const rosterById = new Map(roster.map((r) => [r.id, r]));
  for (const p of fixed) {
    const st = rosterById.get(p.student_id!);
    const key = p.student_id!;
    const c = byKey.get(key) ?? {
      key,
      student_id: key,
      roll: st?.roll ?? null,
      name: st?.name ?? null,
      read_roll: null,
      read_name: null,
      seqs: [],
      ok: true,
    };
    c.seqs.push(p.seq);
    byKey.set(key, c);
  }
  const autoFrom = new Map<string, number>(); // key -> how many separate groups sorted into it
  const doubts: SortedCopy[] = [];
  for (const g of resolved) {
    const head = g.header;
    const base = { read_roll: head?.read_roll ?? null, read_name: head?.read_name ?? null };
    if (!g.res.ok) {
      doubts.push({
        key: `doubt:${g.seqs[0]}`,
        student_id: null,
        roll: null,
        name: null,
        ...base,
        seqs: g.seqs,
        ok: false,
        reason: g.res.reason,
        suggestion: g.res.suggestion ?? null,
      });
      continue;
    }
    const key = g.res.student ? g.res.student.id : `new:${g.res.newRoll}`;
    const n = (autoFrom.get(key) ?? 0) + 1;
    autoFrom.set(key, n);
    const existing = byKey.get(key);
    // Already placed pages of this student (an earlier sort) plus this group: the same copy.
    const alreadyPlaced = existing && n === 1 && fixed.some((p) => p.student_id === key);
    if (existing && !alreadyPlaced) {
      doubts.push({
        key: `doubt:${g.seqs[0]}`,
        student_id: null,
        roll: null,
        name: null,
        ...base,
        seqs: g.seqs,
        ok: false,
        reason: "duplicate",
        suggestion: g.res.student?.id ?? null,
      });
      continue;
    }
    const c = existing ?? {
      key,
      student_id: g.res.student?.id ?? null,
      roll: g.res.student?.roll ?? g.res.newRoll ?? null,
      name: g.res.student?.name ?? head?.read_name ?? null,
      ...base,
      seqs: [],
      ok: true,
      ...(g.res.newRoll ? { new_student: true } : {}),
    };
    c.seqs.push(...g.seqs);
    byKey.set(key, c);
  }
  const copies = [...byKey.values()];
  for (const c of copies) c.seqs.sort((a, b) => a - b);
  copies.sort((a, b) => a.seqs[0] - b.seqs[0]);

  const have = new Set(copies.map((c) => c.student_id).filter(Boolean));
  const missing = standard === null
    ? []
    : roster.filter((r) => (r.standard === null || r.standard === standard) && !have.has(r.id));
  return { copies, doubts, missing, dropped, pending };
}

// ---------- reading the tops of pages ----------

export interface TopReading {
  first_page: boolean;
  read_roll: string | null;
  read_name: string | null;
  roll_sure: boolean;
  not_page: boolean;
}

interface RawTop {
  f?: number | boolean;
  r?: string | number | null;
  n?: string | null;
  s?: number | boolean;
  x?: number | boolean;
}

const SYSTEM =
  "You help sort photographed pages of students' handwritten answer copies by student. You only read what is written at the top of each page: a student's name and roll number. You never guess.";

function prompt(count: number, whole = false): string {
  const intro = whole
    ? `There are ${count} page photo(s). Look only at the top of each page.`
    : `The image shows the tops of ${count} page photo(s), one below the other, separated by thick black bars.`;
  return `${intro}
${whole ? "For each page, in order" : "For each, from top to bottom"}, return:
"f": 1 if a student's name or roll number is written on it (the first page of a copy, or a supplement sheet), else 0;
"r": the roll number exactly as written, or null;
"n": the student's name in English letters, or null;
"s": 1 if you are sure of every character of the roll number, else 0;
"x": 1 if it is not a page of writing at all (a hand, the desk, an empty frame), else 0.
Printed words like "Name" or "Roll No." with nothing written after them do not count. Use null when something cannot be read.
Return JSON {"p": [...]} with exactly ${count} items.`;
}

function clean(raw: RawTop | undefined): TopReading {
  const roll = raw?.r === null || raw?.r === undefined ? null : String(raw.r).trim().slice(0, 20) || null;
  const name = raw?.n ? String(raw.n).trim().replace(/\s+/g, " ").slice(0, 60) || null : null;
  const notPage = Boolean(Number(raw?.x ?? 0));
  return {
    first_page: !notPage && (Boolean(Number(raw?.f ?? 0)) || Boolean(roll) || Boolean(name)),
    read_roll: roll,
    read_name: name,
    roll_sure: Boolean(roll) && Boolean(Number(raw?.s ?? 0)),
    not_page: notPage,
  };
}

/**
 * Read the tops of `count` pages stacked in one image. When a first page's roll number is unsure at medium detail,
 * the same image is read once more at high detail.
 */
export async function readTops(ai: AIProvider, image: ImagePart, count: number): Promise<TopReading[]> {
  const ask = (detail: "medium" | "high") =>
    ai.json<{ p?: RawTop[] }>({
      role: "read",
      purpose: "scan_read",
      mediaResolution: detail,
      temperature: 0,
      system: SYSTEM,
      prompt: prompt(count),
      images: [image],
    });
  const first = (await ask("medium")).p ?? [];
  let out = Array.from({ length: count }, (_, i) => clean(first[i]));
  if (out.some((r) => r.first_page && !r.roll_sure)) {
    const again = (await ask("high")).p ?? [];
    out = out.map((r, i) => (r.first_page && !r.roll_sure && again[i] ? clean(again[i]) : r));
  }
  return out;
}

/** Read whole page photos (pages the scanner could not get read in time), a few per request. */
export async function readPages(ai: AIProvider, images: ImagePart[]): Promise<TopReading[]> {
  const out: TopReading[] = [];
  for (let i = 0; i < images.length; i += 4) {
    const part = images.slice(i, i + 4);
    const res = await ai.json<{ p?: RawTop[] }>({
      role: "read",
      purpose: "scan_read",
      mediaResolution: "medium",
      temperature: 0,
      system: SYSTEM,
      prompt: prompt(part.length, true),
      images: part,
    });
    out.push(...part.map((_, j) => clean(res.p?.[j])));
  }
  return out;
}
