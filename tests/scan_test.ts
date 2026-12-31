import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { hashToken } from "../supabase/functions/_shared/accounts.ts";
import type { AIProvider, AIRequest } from "../supabase/functions/_shared/ai.ts";
import { handleMessage } from "../supabase/functions/_shared/conversation.ts";
import { type JobDeps, runJob } from "../supabase/functions/_shared/jobs.ts";
import {
  matchHeader,
  nameSimilarity,
  normalizeRoll,
  type RosterEntry,
  type ScanPage,
  sortPages,
} from "../supabase/functions/_shared/scan.ts";
import { scanAction, ScanError } from "../supabase/functions/_shared/scan_api.ts";

async function assertRejects(fn: () => Promise<unknown>, _cls: typeof ScanError, text = "") {
  await rejects(fn, (e: unknown) => e instanceof ScanError && e.message.includes(text));
}
import type { InMsg, OutMsg } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";
import { MemoryScans } from "./memory_scan.ts";

// ---------- matching ----------

Deno.test("roll numbers are compared the way teachers write them", () => {
  assertEquals(normalizeRoll("Roll No. 012"), "12");
  assertEquals(normalizeRoll("a - 07"), "A7");
  assertEquals(normalizeRoll("12"), normalizeRoll(" 12 "));
  assert(nameSimilarity("Riya Patil", "Patil Riya") > 0.95);
  assert(nameSimilarity("Riya Patil", "Riya Pati") > 0.8);
  assert(nameSimilarity("Riya Patil", "Amit Shah") < 0.3);
});

// ---------- sorting ----------

const ROSTER: RosterEntry[] = [
  { id: "s12", roll: "12", name: "Riya Patil", standard: 7 },
  { id: "s13", roll: "13", name: "Amit Shah", standard: 7 },
  { id: "s14", roll: "14", name: "Sara Khan", standard: 7 },
  { id: "s15", roll: "15", name: "Om Joshi", standard: 7 },
];

function page(seq: number, top: Partial<ScanPage> = {}): ScanPage {
  return {
    seq,
    path: `p/${seq}.jpg`,
    thumb_path: `p/${seq}_t.jpg`,
    uploaded: true,
    new_copy: false,
    read_at: "2026-12-13T10:00:00Z",
    first_page: false,
    read_roll: null,
    read_name: null,
    roll_sure: null,
    not_page: false,
    student_id: null,
    assigned_by: null,
    removed: false,
    copy_id: null,
    ...top,
  };
}
const first = (seq: number, roll: string | null, name: string | null, sure = true) =>
  page(seq, { first_page: true, read_roll: roll, read_name: name, roll_sure: sure });

Deno.test("pages are grouped by first pages and matched to the class list", () => {
  const pages = [
    first(1, "12", "Riya Patil"),
    page(2),
    page(3),
    first(4, "013", "Amit Shah"),
    page(5),
    first(6, "12", "Riya Patil"), // supplement sheet with her roll number, right after... no: after Amit
  ];
  const r = sortPages(pages, ROSTER, 7);
  assertEquals(r.copies.map((c) => [c.roll, c.seqs]), [["12", [1, 2, 3]], ["13", [4, 5]]]);
  assertEquals(r.doubts.map((d) => [d.reason, d.seqs, d.suggestion]), [["duplicate", [6], "s12"]]);
  assertEquals(r.missing.map((m) => m.roll), ["14", "15"]);
});

Deno.test("a supplement right after its copy joins it; hands and the desk are left out", () => {
  const pages = [
    first(1, "14", "Sara Khan"),
    page(2),
    page(3, { not_page: true }),
    first(4, "14", "Sara K"), // supplement sheet
    page(5),
    first(6, "15", null, false), // roll unsure, but the next supplement...
  ];
  const r = sortPages(pages, ROSTER);
  assertEquals(r.copies.map((c) => [c.roll, c.seqs]), [["14", [1, 2, 4, 5]]]);
  assertEquals(r.dropped, [3]);
  assertEquals(r.doubts.map((d) => [d.reason, d.seqs, d.suggestion]), [["unsure", [6], "s15"]]);
  assertEquals(r.missing, []); // no standard given: missing students are not listed
});

Deno.test("doubts: no first page, unreadable top, roll of one student with another's name, roll not in class", () => {
  const pages = [
    page(1), // scanned before any first page
    first(2, null, null),
    page(3),
    first(4, "13", "Riya Patil"),
    first(5, "41", "Om Joshi"),
  ];
  const r = sortPages(pages, ROSTER);
  assertEquals(r.copies, []);
  assertEquals(r.doubts.map((d) => [d.reason, d.seqs]), [
    ["no_first_page", [1]],
    ["unreadable", [2, 3]],
    ["name_mismatch", [4]],
    ["roll_not_in_class", [5]],
  ]);
});

Deno.test("a clear roll number not in the class list becomes a new student; the teacher's choice always wins", () => {
  const pages = [
    first(1, "16", "Neha Rao"),
    page(2),
    first(3, null, null),
    page(4, { student_id: "s13", assigned_by: "teacher" }),
    page(5, { new_copy: true }), // "new student" tapped on the scanner, top not readable
  ];
  const r = sortPages(pages, ROSTER);
  assertEquals(r.copies.map((c) => [c.roll, c.seqs, Boolean(c.new_student)]), [["16", [1, 2], true], [
    "13",
    [4],
    false,
  ]]);
  assertEquals(r.doubts.map((d) => [d.reason, d.seqs]), [["unreadable", [3]], ["unreadable", [5]]]);
  assertEquals(matchHeader({ read_roll: "16", read_name: "Neha Rao", roll_sure: true }, ROSTER).new_student, true);
  assertEquals(matchHeader({ read_roll: "12", read_name: "Riya", roll_sure: true }, ROSTER).name, "Riya Patil");
});

Deno.test("pages still uploading or unread wait; removed pages are ignored", () => {
  const r = sortPages(
    [
      first(1, "12", "Riya Patil"),
      page(2, { uploaded: false }),
      page(3, { read_at: null }),
      page(4, { removed: true }),
    ],
    ROSTER,
  );
  assertEquals(r.copies.map((c) => c.seqs), [[1]]);
  assertEquals(r.pending, [2, 3]);
});

// ---------- API, bot command and sorting job ----------

class ScanAI implements AIProvider {
  calls: AIRequest[] = [];
  tops: { f: number; r: string | null; n: string | null; s: number; x: number }[][] = [];
  async json<T>(req: AIRequest): Promise<T> {
    this.calls.push(req);
    if (req.purpose === "scan_read") return { p: this.tops.shift() ?? [] } as T;
    return {} as T;
  }
}

async function world() {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const media = new MemoryMedia();
  const scans = new MemoryScans(repo);
  const ai = new ScanAI();
  const sent: OutMsg[] = [];
  const now = () => new Date("2026-12-13T10:00:00Z");
  const engine = { repo, media, accounts, businessNumber: "919999999999", scans, now, apiBase: "https://api" };
  let n = 0;
  const send = async (from: string, m: Partial<InMsg>) =>
    await handleMessage({ from, id: `m${++n}`, type: "text", ...m } as InMsg, engine);
  const wa = "919800000001";
  for (
    const m of [
      { text: "Hi" },
      { type: "interactive", replyId: "ui_lang:en" },
      { type: "interactive", replyId: "role:teacher" },
      { text: "Sunita Patil" },
      { text: "Andheri" },
      { text: "1" },
      { text: "7" },
      { text: "5" },
    ] as Partial<InMsg>[]
  ) await send(wa, m);
  const teacher = [...repo.teachers.values()][0];
  const jobDeps = {
    repo,
    accounts,
    media,
    ai,
    scans,
    sender: { send: async (o: OutMsg) => void sent.push(o), sendVoice: async () => {} },
    now,
    ops: {},
  } as unknown as JobDeps;
  return { repo, accounts, scans, ai, sent, send, wa, teacher, jobDeps, now };
}

function tokenFrom(body: string, page: string): string {
  const m = body.match(new RegExp(`${page}\\.html#t=([0-9a-f]{48})`));
  if (!m) throw new Error(`no ${page} link in: ${body}`);
  return m[1];
}

Deno.test("scan: the bot gives a forwardable scan link; pages are read, sorted, and sent for marking", async () => {
  const w = await world();
  // No question paper yet.
  assert((await w.send(w.wa, { text: "scan" }))[0].body.includes("question paper"));
  await w.send(w.wa, { type: "image", mediaId: "q1", text: "paper" });
  await w.send(w.wa, { text: "done" });
  const paper = (await w.repo.latestPaper(w.teacher.id))!;
  await w.repo.updatePaper(paper.id, { standard: 7, subject: "science" }); // filled in when the paper is read
  const msg = (await w.send(w.wa, { text: "scan" }))[0].body;
  assert(msg.includes("Std 7 Science") && msg.includes("A helper can use this link"), msg);
  const token = tokenFrom(msg, "scan");
  const found = (await w.scans.findByToken(await hashToken(token)))!;
  assertEquals(found.role, "scan");
  const deps = { scans: w.scans, repo: w.repo, accounts: w.accounts, ai: w.ai, now: w.now() };

  // Two students already in the class list (parents joined).
  const batch = found.session.batch_id ?? null; // the scan sorts against the batch's roll list
  await w.repo.upsertStudent(w.teacher.id, "12", batch, { display_name: "Riya Patil", standard: 7 });
  await w.repo.upsertStudent(w.teacher.id, "13", batch, { display_name: "Amit Shah", standard: 7 });

  const prep = await scanAction(found, "prepare", {
    items: [1, 2, 3, 4, 5].map((seq) => ({ seq, new_copy: false })),
  }, deps) as { urls: Record<string, { full: string; thumb: string }> };
  assert(prep.urls["1"].full.includes(`/scan/${found.session.id}/0001.jpg`));
  await scanAction(found, "uploaded", { seqs: [1, 2, 3, 4, 5] }, deps);

  w.ai.tops.push(
    [{ f: 1, r: "12", n: "Riya Patil", s: 1, x: 0 }, { f: 0, r: null, n: null, s: 0, x: 0 }, {
      f: 0,
      r: null,
      n: null,
      s: 0,
      x: 1,
    }],
    [{ f: 1, r: "13", n: "Amit Shah", s: 1, x: 0 }, { f: 1, r: "21", n: "Neha", s: 0, x: 0 }],
    [{ f: 1, r: "21", n: "Neha", s: 0, x: 0 }], // read again at high detail, still unsure
  );
  const live = await scanAction(found, "read", { seqs: [1, 2, 3], image: btoa("jpeg") }, deps) as {
    results: { seq: number; match: { roll: string; name: string } | null }[];
  };
  assertEquals(live.results[0].match, { ok: true, roll: "12", name: "Riya Patil", new_student: undefined });
  await scanAction(found, "read", { seqs: [4, 5], image: btoa("jpeg") }, deps);
  assertEquals(w.ai.calls.map((c) => c.mediaResolution), ["medium", "medium", "high"]);
  // A page is read only once, so a forwarded link cannot run up costs.
  await assertRejects(() => scanAction(found, "read", { seqs: [1], image: btoa("x") }, deps), ScanError);

  await scanAction(found, "done", {}, deps);
  assertEquals(w.repo.jobs.at(-1), { kind: "scan_sort", payload: { session_id: found.session.id } });
  await runJob("scan_sort", { session_id: found.session.id }, w.jobDeps);

  const copies = [...w.repo.copies.values()].filter((c) => c.paper_id);
  assertEquals(copies.length, 2);
  assertEquals(copies.map((c) => c.page_paths.length), [2, 1]); // Riya: pages 1-2 (3 was a hand); Amit: page 4
  assertEquals(w.repo.jobs.filter((j) => j.kind === "mark_copy").length, 2);
  const summary = w.sent.at(-1)!.body;
  assert(summary.includes("4 pages sorted into 2 copies. 2 sent for marking"), summary);
  assert(summary.includes("To check: 1"), summary);

  // The teacher fixes page 5 on the check-and-fix page: it is a new student, roll 21.
  const review = (await w.scans.findByToken(await hashToken(tokenFrom(summary, "review"))))!;
  assertEquals(review.role, "review");
  await assertRejects(() => scanAction(review, "done", {}, deps), ScanError); // review links cannot scan
  const data = await scanAction(review, "assign", { seqs: [5], roll: "21", name: "Neha Rao" }, deps) as {
    sort: { copies: unknown[]; doubts: unknown[] };
  };
  assertEquals([data.sort.copies.length, data.sort.doubts.length], [3, 0]);
  await scanAction(review, "send", {}, deps);
  await runJob("scan_sort", { session_id: review.session.id, final: true }, w.jobDeps);
  assertEquals(w.repo.jobs.filter((j) => j.kind === "mark_copy").length, 3);
  const neha = [...w.repo.students.values()].find((s) => s.roll_no === "21")!;
  assertEquals(neha.display_name, "Neha Rao");

  // Moving a page after marking started marks that copy again with the right pages.
  const riya = copies[0];
  await w.repo.updateCopy(riya.id, { status: "done" });
  const amitId = copies[1].student_id!;
  await scanAction(review, "assign", { seqs: [2], student_id: amitId }, deps);
  await runJob("scan_sort", { session_id: review.session.id, final: true }, w.jobDeps);
  assertEquals((await w.repo.getCopy(riya.id))!.page_paths.length, 1);
  assertEquals((await w.repo.getCopy(riya.id))!.status, "queued");
  assertEquals((await w.repo.getCopy(copies[1].id))!.page_paths.length, 2);
});

Deno.test("scan links stop working after 3 days and once the scan is finished", async () => {
  const w = await world();
  await w.send(w.wa, { type: "image", mediaId: "q1", text: "paper" });
  await w.send(w.wa, { text: "done" });
  const token = tokenFrom((await w.send(w.wa, { text: "scan" }))[0].body, "scan");
  const found = (await w.scans.findByToken(await hashToken(token)))!;
  const deps = { scans: w.scans, repo: w.repo, accounts: w.accounts, ai: w.ai, now: new Date("2026-12-17T10:00:00Z") };
  await assertRejects(() => scanAction(found, "info", {}, deps), ScanError, "expired");
  found.session.status = "sorted";
  await assertRejects(
    () => scanAction(found, "prepare", { items: [{ seq: 1 }] }, { ...deps, now: w.now() }),
    ScanError,
    "finished",
  );
});

Deno.test("a parent's Check a test: question paper, then a scan of their child's pages that becomes one copy", async () => {
  const w = await world();
  // A parent on a plan with one child in the class.
  const pc = await w.repo.getOrCreateContact("919811100000", "Meena");
  await w.repo.updateContact(pc.id, { role: "parent", state: "p_ready", ui_lang: "en" });
  const parent = await w.repo.getOrCreateParent(pc.id);
  const kid = await w.repo.upsertStudent(w.teacher.id, "12", null, { display_name: "Riya", standard: 7 });
  await w.repo.linkParentStudent(parent.id, kid.id, { subjects: ["science"], joined_via: "link" });
  w.repo.activeSubs.add(`${parent.id}:${kid.id}`);
  let n = 100;
  const engine = {
    repo: w.repo,
    media: new MemoryMedia(),
    accounts: w.accounts,
    scans: w.scans,
    now: w.now,
    apiBase: "https://api",
    parentPaper: async (parentId: string, f: Record<string, unknown>) => {
      const p = await w.repo.createPaper(w.teacher.id, { ...f });
      await w.repo.updatePaper(p.id, { teacher_id: null, parent_id: parentId } as never);
      return { id: p.id };
    },
  };
  const send = async (m: Partial<InMsg>) =>
    await handleMessage({ from: "919811100000", id: `m${++n}`, type: "text", ...m } as InMsg, engine as never);

  assert((await send({ type: "interactive", replyId: "cmd:check" }))[0].body.includes("question paper"));
  const got = await send({ type: "image", mediaId: "pq1", text: "Science" });
  const paper = [...w.repo.papers.values()].at(-1)!;
  assertEquals([paper.parent_id, paper.subject], [parent.id, "science"]);
  assert(got[0].kind === "buttons");
  const scan = await send({ type: "interactive", replyId: `check_scan:${paper.id}` });
  const token = tokenFrom(scan[0].body, "scan");
  const found = (await w.scans.findByToken(await hashToken(token)))!;
  assertEquals([found.session.teacher_id, found.session.parent_id, found.session.student_id], [
    null,
    parent.id,
    kid.id,
  ]);

  // The scanner: no reading of the top of the page; every page is Riya's.
  const deps = { scans: w.scans, repo: w.repo, accounts: w.accounts, ai: w.ai, now: w.now() };
  const info = await scanAction(found, "info", {}, deps) as { single: boolean };
  assert(info.single);
  const prep = await scanAction(found, "prepare", { items: [1, 2, 3].map((seq) => ({ seq })) }, deps) as {
    urls: Record<string, { full: string }>;
  };
  assert(prep.urls["1"].full.includes(`p/${parent.id}/scan/`));
  await scanAction(found, "uploaded", { seqs: [1, 2, 3] }, deps);
  await scanAction(found, "read", { seqs: [1, 2, 3], image: btoa("jpeg") }, deps);
  assertEquals(w.ai.calls.length, 0);
  await scanAction(found, "undo", { seq: 3 }, deps); // a page taken by mistake
  await scanAction(found, "done", {}, deps);
  await runJob("scan_sort", { session_id: found.session.id }, w.jobDeps);
  const copy = [...w.repo.copies.values()].find((c) => c.paper_id === paper.id)!;
  assertEquals([copy.student_id, copy.source, copy.page_paths.length], [kid.id, "parent", 2]);
  assertEquals([copy.status, copy.quota_scope, copy.priority], ["queued", `parent:${parent.id}:${kid.id}`, "instant"]);
  assert(w.repo.jobs.some((j) => j.kind === "mark_copy" && j.payload.copy_id === copy.id));
  assert(w.sent.at(-1)!.body.includes("2 pages received"));
});
