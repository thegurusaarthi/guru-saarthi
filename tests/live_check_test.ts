// Live dashboards, checking copies on the website, and the teacher's one-message-per-test notices.

import { MemoryStaff } from "./memory_staff.ts";
import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { accountAction, type AccountDeps } from "../supabase/functions/_shared/account_api.ts";
import { waitForChange } from "../supabase/functions/_shared/live.ts";
import {
  DIGEST_MAX_WAIT_MS,
  DIGEST_SETTLE_S,
  noteCopyChecked,
  sendDigest,
} from "../supabase/functions/_shared/teacher_notice.ts";
import { dashboardLink, linkInfo, setPasswordFromLink } from "../supabase/functions/_shared/user_auth.ts";
import { toPayload } from "../supabase/functions/_shared/whatsapp.ts";
import { goTarget } from "../cloudflare/golink.ts";
import type { MarkingResult, OutMsg } from "../supabase/functions/_shared/types.ts";
import { MemoryRepo } from "./memory_repo.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryScans } from "./memory_scan.ts";
import { MemoryPractice } from "./memory_practice.ts";
import { MemTrials } from "./memory_trials.ts";
import { MemoryUsers } from "./memory_users.ts";
import { MemoryParents } from "./memory_parents.ts";

const NOW = new Date("2027-01-01T10:00:00Z");

function setup() {
  const clock = { now: NOW };
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const scans = new MemoryScans(repo, () => clock.now);
  const trials = new MemTrials(repo, scans, () => clock.now);
  const users = new MemoryUsers(repo, () => clock.now);
  const parents = new MemoryParents(repo, () => clock.now);
  const d = (ip = "1.2.3.4"): AccountDeps => ({
    repo,
    accounts,
    scans,
    trials,
    users,
    parents,
    practice: new MemoryPractice(repo),
    staff: new MemoryStaff(repo),
    ip,
    now: clock.now,
    siteUrl: "https://flairbary.in",
    apiBase: "https://api",
  });
  return { repo, scans, trials, users, parents, d, clock };
}

const SIGNUP = {
  name: "Sunita Patil",
  class_name: "Patil Classes",
  phone: "98200 11111",
  email: "sunita@example.com",
  password: "chalk and board",
  board: "STATE",
  standards: [8],
  agree: true,
};

function result(marks: [string, number, number, boolean][]): MarkingResult {
  const m = marks.map(([q, awarded, max, flag]) => ({
    q,
    awarded,
    max,
    confidence: flag ? 0.4 : 0.95,
    lost: awarded < max ? "units missing" : "",
    good: "",
    needs_teacher: flag,
    reason_for_flag: flag ? "handwriting unclear" : undefined,
  }));
  return {
    marks: m,
    total: m.reduce((n, x) => n + x.awarded, 0),
    max_total: m.reduce((n, x) => n + x.max, 0),
    needs_teacher: m.some((x) => x.needs_teacher),
    handwriting_score: 4,
    weakest_topic: "Motion",
    practice_questions: [],
  };
}

async function teacherWithClass() {
  const w = setup();
  const s = await accountAction("signup", SIGNUP, w.d()) as { token: string };
  const call = (action: string, b: Record<string, unknown> = {}) => accountAction(action, { ...b, s: s.token }, w.d());
  await call("students_save", { text: "1 Aarav\n2 Riya\n3 Sana" });
  const teacher = [...w.repo.teachers.values()][0];
  return { ...w, s, call, teacher };
}

Deno.test("waitForChange: answers at once when changed or asked not to wait, otherwise checks again until it changes", async () => {
  let t = 0;
  const clock = () => t;
  const sleep = async (ms: number) => void (t += ms);
  const stamps = ["a", "a", "a", "b"];
  let reads = 0;
  const read = async () => ({ stamp: stamps[Math.min(reads++, stamps.length - 1)] });
  assertEquals((await waitForChange(read, "", 40, { clock, sleep })).stamp, "a"); // no fingerprint yet: at once
  reads = 0;
  assertEquals((await waitForChange(read, "a", 0, { clock, sleep })).stamp, "a"); // wait 0: at once
  reads = 0;
  t = 0;
  assertEquals((await waitForChange(read, "a", 40, { clock, sleep, every: 4000 })).stamp, "b");
  assertEquals([reads, t], [4, 12000]);
  // Nothing changes: it gives up at the wait (capped at 40 seconds).
  t = 0;
  const same = async () => ({ stamp: "a" });
  await waitForChange(same, "a", 999, { clock, sleep, every: 4000 });
  assertEquals(t, 40000);
});

Deno.test("live dashboard: a paper, a page, a scan and a checked copy each change the class's fingerprint", async () => {
  const { call, repo, scans, teacher } = await teacherWithClass();
  const pulse = async () => await call("pulse", { role: "teacher", wait: 0 }) as { stamp: string; to_confirm: number };
  const seen = new Set<string>();
  const step = async () => {
    const p = await pulse();
    assert(!seen.has(p.stamp), "the fingerprint should change");
    seen.add(p.stamp);
    return p;
  };
  await step();
  // A question paper sent on WhatsApp (the class's batch), then another page, then the answer key.
  const paper = await repo.createPaper(teacher.id, {
    subject: "science",
    batch_id: teacher.current_batch_id ?? null,
    question_image_paths: ["t/x/q1.jpg"],
  });
  await step();
  await repo.updatePaper(paper.id, { question_image_paths: ["t/x/q1.jpg", "t/x/q2.jpg"] });
  await step();
  await repo.updatePaper(paper.id, { key_image_paths: ["t/x/k1.pdf"] });
  await step();
  // Unchanged: the same fingerprint.
  assert(seen.has((await pulse()).stamp));
  // A scan starts and its pages come in.
  const sess = await scans.createSession({
    teacher_id: teacher.id,
    contact_id: teacher.contact_id,
    paper_id: paper.id,
    division_id: null,
    batch_id: teacher.current_batch_id ?? null,
    label: "Std 8 Science",
    scan_token_hash: "h1",
    expires_at: "2027-01-04T00:00:00Z",
  });
  await step();
  await scans.addPages(sess.id, [{ seq: 1, path: "p1", thumb_path: "t1", new_copy: false }]);
  await step();
  await scans.updatePage(sess.id, 1, { uploaded: true });
  await step();
  // A copy is checked and waits for the teacher: the count beside Papers comes with it.
  const st = [...repo.students.values()].find((x) => x.roll_no === "2")!;
  const c = await repo.createCopy({ uploaded_by: teacher.contact_id, paper_id: paper.id, student_id: st.id });
  await step();
  await repo.updateCopy(c.id, { status: "needs_teacher", result: result([["1", 1, 2, true]]), total: 1 });
  assertEquals((await step()).to_confirm, 1);
  // Someone who isn't a teacher or parent: nothing to watch.
  assertEquals(await call("pulse", { role: "school", wait: 0 }), { stamp: "" });
});

Deno.test("checking a copy on the website: the pages, marks, what was read, the questions and the copies waiting", async () => {
  const { call, repo, d, teacher } = await teacherWithClass();
  const p = await call("paper_new", { subject: "science", question_files: ["pdf"], key_files: ["docx"] }) as {
    paper_id: string;
    question_urls: string[];
    key_urls: string[];
  };
  // A PDF and a Word file keep their kind, so they can be read and shown.
  const paper = repo.papers.get(p.paper_id)!;
  assert(paper.question_image_paths[0].endsWith("/q1.pdf") && paper.key_image_paths[0].endsWith("/k1.docx"));
  assertEquals(p.question_urls.length + p.key_urls.length, 2);
  await rejects(() => call("paper_new", { subject: "science", question_files: ["exe"] }), /photos, PDF or Word/);
  const files = await call("paper_files", { paper_id: p.paper_id }) as {
    question: { kind: string }[];
    key: { kind: string }[];
  };
  assertEquals([files.question.map((x) => x.kind), files.key.map((x) => x.kind)], [["pdf"], ["word"]]);

  await repo.updatePaper(p.paper_id, {
    scheme: [
      { q: "1", max: 2, type: "short", question: "Define speed", answer: "distance / time", points: ["formula (2)"] },
      { q: "2", max: 3, type: "numerical", question: "Find v", points: ["formula (1)", "answer (2)"] },
    ],
  });
  const roll = (r: string) => [...repo.students.values()].find((x) => x.roll_no === r)!;
  const make = async (r: string, marks: [string, number, number, boolean][]) => {
    const c = await repo.createCopy({
      uploaded_by: teacher.contact_id,
      source: "teacher",
      paper_id: p.paper_id,
      student_id: roll(r).id,
      page_paths: [`t/x/${r}a.jpg`, `t/x/${r}b.jpg`],
    });
    const res = result(marks);
    await repo.updateCopy(c.id, {
      status: res.needs_teacher ? "needs_teacher" : "done",
      result: res,
      total: res.total,
      max_total: res.max_total,
      report_hold: "teacher",
      reading_a: [{ q: "1", text: "speed is distance by time", illegible: false }, {
        q: "2",
        text: "v = 20",
        illegible: false,
      }],
    });
    return c.id;
  };
  const c3 = await make("3", [["1", 2, 2, false], ["2", 1, 3, true]]);
  const c1 = await make("1", [["1", 1, 2, true], ["2", 3, 3, false]]);
  await make("2", [["1", 2, 2, false], ["2", 3, 3, false]]);

  const v = await call("copy_view", { copy_id: c3 }) as {
    copy: { roll: string; to_confirm: boolean; marks: { q: string; flagged: boolean; why: string; read: string }[] };
    paper: { scheme: { q: string; answer: string | null }[]; to_send: number; held: number };
    pages: string[];
    copies: { id: string; roll: string; check: boolean }[];
  };
  assertEquals(v.copy.roll, "3");
  assert(v.copy.to_confirm);
  assertEquals(v.copy.marks.map((m) => [m.q, m.flagged, m.read]), [["1", false, "speed is distance by time"], [
    "2",
    true,
    "v = 20",
  ]]);
  assertEquals(v.copy.marks[1].why, "handwriting unclear");
  assertEquals(v.paper.scheme[0].answer, "distance / time");
  assertEquals(v.pages.length, 2);
  // Every copy of the test in roll order, with the ones waiting for a check marked.
  assertEquals(v.copies.map((x) => [x.roll, x.check]), [["1", true], ["2", false], ["3", true]]);
  assertEquals([v.paper.to_send, v.paper.held], [1, 3]);

  // Today lists the copies waiting, in roll order, with the doubtful questions.
  const home = await call("t_home") as { to_check: { copy_id: string; roll: string; questions: string[] }[] };
  assertEquals(home.to_check.map((x) => [x.roll, x.questions]), [["1", ["1"]], ["3", ["2"]]]);
  assertEquals(home.to_check[0].copy_id, c1);

  // Another teacher can't open it.
  const other = await accountAction(
    "signup",
    { ...SIGNUP, email: "x@example.com", phone: "9820077777" },
    d("8.8.8.8"),
  ) as { token: string };
  await rejects(() => accountAction("copy_view", { s: other.token, copy_id: c3 }, d()), /No such copy/);
});

Deno.test("an answer key added later on the website: read again with it, unless the marks are approved", async () => {
  const { call, repo } = await teacherWithClass();
  const p = await call("paper_new", { subject: "maths", question_pages: 1 }) as { paper_id: string };
  repo.jobs.length = 0;
  const up = await call("key_add", { paper_id: p.paper_id, files: ["jpg", "pdf"] }) as { paths: string[] };
  assertEquals(up.paths.length, 2);
  assert(up.paths[1].endsWith(".pdf"));
  // Only paths it handed out are saved.
  await rejects(() => call("key_save", { paper_id: p.paper_id, paths: ["t/someone/else/k1.jpg"] }), /again/);
  const saved = await call("key_save", { paper_id: p.paper_id, paths: up.paths }) as { reading: boolean };
  assert(saved.reading);
  assertEquals(repo.papers.get(p.paper_id)!.key_image_paths, up.paths);
  assert(repo.jobs.some((j) => j.kind === "draft_scheme" && j.payload.paper_id === p.paper_id));
  // Approved questions and marks are kept unless the teacher asks to read again.
  await repo.updatePaper(p.paper_id, {
    scheme: [{ q: "1", max: 2, type: "short", points: [] }],
    scheme_approved: true,
  });
  repo.jobs.length = 0;
  const more = await call("key_add", { paper_id: p.paper_id, files: ["png"] }) as { paths: string[] };
  assertEquals(
    (await call("key_save", { paper_id: p.paper_id, paths: more.paths }) as { reading: boolean }).reading,
    false,
  );
  assert(repo.papers.get(p.paper_id)!.scheme_approved);
  assertEquals(repo.jobs.length, 0);
});

Deno.test("the Scans list counts a scan's pages and copies as they come in", async () => {
  const { call, repo, scans, teacher } = await teacherWithClass();
  const p = await call("paper_new", { subject: "maths", question_pages: 1 }) as { paper_id: string };
  const r = await call("scan_start", { paper_id: p.paper_id }) as { link: string };
  assert(r.link.includes("/scan.html#t="));
  const sess = [...scans.sessions.values()][0];
  await scans.addPages(
    sess.id,
    [1, 2, 3].map((seq) => ({ seq, path: `p${seq}`, thumb_path: `t${seq}`, new_copy: false })),
  );
  await scans.updatePage(sess.id, 1, { uploaded: true });
  await scans.updatePage(sess.id, 2, { uploaded: true });
  await scans.updatePage(sess.id, 3, { uploaded: true, removed: true });
  const c = await repo.createCopy({ uploaded_by: teacher.contact_id, paper_id: p.paper_id });
  await scans.updatePage(sess.id, 1, { copy_id: c.id });
  await scans.updatePage(sess.id, 2, { copy_id: c.id });
  const info = await call("info") as { scans: { pages: number; copies: number; open: boolean }[] };
  assertEquals([info.scans[0].pages, info.scans[0].copies, info.scans[0].open], [2, 1, true]);
});

// ---------- the teacher's messages ----------

async function noticeWorld() {
  const repo = new MemoryRepo();
  const sent: OutMsg[] = [];
  const clock = { now: new Date("2027-01-10T10:00:00Z") };
  repo.clock = () => clock.now;
  const tc = await repo.getOrCreateContact("91T", "Sunita");
  await repo.updateContact(tc.id, { role: "teacher", name: "Sunita", last_inbound_at: "2027-01-10T09:00:00Z" });
  const teacher = await repo.createTeacher(tc.id, { subjects: ["science"] });
  const paper = await repo.createPaper(teacher.id, { subject: "science", scheme: [] });
  const deps = {
    repo,
    sender: { send: async (m: OutMsg) => void sent.push(m) },
    siteUrl: "https://flairbary.in",
    now: () => clock.now,
  };
  const copy = async (roll: string, status = "queued") => {
    const st = await repo.upsertStudent(teacher.id, roll, null, { display_name: `Kid ${roll}` });
    const c = await repo.createCopy({ uploaded_by: tc.id, source: "teacher", paper_id: paper.id, student_id: st.id });
    await repo.updateCopy(c.id, { status });
    return c.id;
  };
  const mark = async (id: string, flag = false) => {
    const r = result([["1", flag ? 1 : 2, 2, flag], ["2", 3, 3, false]]);
    await repo.updateCopy(id, {
      status: flag ? "needs_teacher" : "done",
      result: r,
      total: r.total,
      max_total: r.max_total,
      report_hold: "teacher",
    });
  };
  return { repo, sent, clock, tc, teacher, paper, deps, copy, mark };
}

Deno.test("one copy on its own: the teacher hears at once; a doubtful one comes with a Check now link to the copy", async () => {
  const w = await noticeWorld();
  const a = await w.copy("12");
  await w.mark(a, true);
  await noteCopyChecked(w.paper.id, w.deps);
  assertEquals(w.sent.length, 1);
  const m = w.sent[0];
  assert(m.kind === "link");
  assertEquals(m.url, `https://flairbary.in/go/check/${a}`);
  assert(m.body.includes("Roll 12 (Kid 12)") && m.body.includes("Q1"));
  // Told once: marking again or a second look doesn't send it again.
  await noteCopyChecked(w.paper.id, w.deps);
  assertEquals(w.sent.length, 1);
  // A copy with nothing doubtful: its marks, the link to see it, and Send to parents.
  const b = await w.copy("13");
  await w.mark(b);
  await noteCopyChecked(w.paper.id, w.deps);
  const n = w.sent[1];
  assert(n.kind === "buttons" && n.body.includes("5/5") && n.body.includes(`/check/${b}`));
  assertEquals(n.buttons[0].id, `release:${w.paper.id}`);
  // The link payload WhatsApp gets: one button that opens the page.
  const payload = toPayload(m) as { interactive: { type: string; action: { parameters: { url: string } } } };
  assertEquals(payload.interactive.type, "cta_url");
  assertEquals(payload.interactive.action.parameters.url, m.url);
});

Deno.test("a whole class's copies: one message when they're all checked, opening the first copy that needs a check", async () => {
  const w = await noticeWorld();
  const ids = [await w.copy("5"), await w.copy("2"), await w.copy("9")];
  // The first copy is checked while the others wait: a message is planned, nothing sent yet.
  await w.mark(ids[0], true);
  await noteCopyChecked(w.paper.id, w.deps);
  assertEquals(w.sent.length, 0);
  assertEquals(w.repo.jobs.filter((j) => j.kind === "teacher_digest").map((j) => j.delay), [DIGEST_SETTLE_S]);
  // Another copy checked meanwhile: no second plan.
  await w.mark(ids[1], true);
  await noteCopyChecked(w.paper.id, w.deps);
  assertEquals(w.repo.jobs.filter((j) => j.kind === "teacher_digest").length, 1);
  // The planned job runs while the last copy is still being checked: it waits again.
  w.clock.now = new Date(w.clock.now.getTime() + 60e3);
  await sendDigest(w.paper.id, w.deps);
  assertEquals(w.sent.length, 0);
  assertEquals(w.repo.jobs.filter((j) => j.kind === "teacher_digest").length, 2);
  // The last copy is checked: one message for all three.
  await w.mark(ids[2]);
  await noteCopyChecked(w.paper.id, w.deps);
  assertEquals(w.sent.length, 1);
  const m = w.sent[0];
  assert(m.kind === "link" && m.body.includes("3") && m.body.includes("2 copies"));
  assertEquals(m.url, `https://flairbary.in/go/check/${ids[1]}`); // roll 2 comes before roll 5
  // The planned jobs then find nothing new.
  await sendDigest(w.paper.id, w.deps);
  assertEquals(w.sent.length, 1);
});

Deno.test("copies still being checked after a long wait: what's done is told; outside 24 hours nothing is sent", async () => {
  const w = await noticeWorld();
  const a = await w.copy("1");
  await w.copy("2"); // stays queued
  await w.mark(a);
  await noteCopyChecked(w.paper.id, w.deps);
  assertEquals(w.sent.length, 0);
  w.clock.now = new Date(w.clock.now.getTime() + DIGEST_MAX_WAIT_MS + 1000);
  await sendDigest(w.paper.id, w.deps);
  assertEquals(w.sent.length, 1);
  // Outside WhatsApp's 24 hours: no message (it's on the dashboard, and the morning reminder covers it).
  const v = await noticeWorld();
  await v.repo.updateContact(v.tc.id, { last_inbound_at: "2027-01-08T09:00:00Z" });
  const b = await v.copy("3");
  await v.mark(b, true);
  await noteCopyChecked(v.paper.id, v.deps);
  assertEquals(v.sent.length, 0);
  assert(v.repo.copies.get(b)!.teacher_told_at);
});

Deno.test("dashboard links in messages: the page itself, or a first-password link that then opens the page", async () => {
  const repo = new MemoryRepo();
  const users = new MemoryUsers(repo, () => NOW);
  const c = await repo.getOrCreateContact("919820011111", "Asha");
  const link = await dashboardLink(users, c.id, "/check/copy_9", "https://flairbary.in", NOW);
  assert(/^https:\/\/flairbary\.in\/go\/k\/[0-9a-f]{48}\/check\/copy_9$/.test(link), link);
  const k = link.split("/go/k/")[1].split("/")[0];
  // The website's worker turns it into the sign-in page with the copy to open after (cloudflare/golink.ts).
  assertEquals(goTarget(new URL(link).pathname), `/login.html?next=%23%2Fcheck%2Fcopy_9#k=${k}`);
  assertEquals((await linkInfo(users, repo, k, NOW)).has_password, false);
  await setPasswordFromLink(users, repo, k, { password: "chalk and board" }, NOW);
  // With a password: the plain page. An old first-password link now says to sign in instead.
  assertEquals(
    await dashboardLink(users, c.id, "/check/copy_9", "https://flairbary.in", NOW),
    "https://flairbary.in/go/check/copy_9",
  );
  assertEquals(goTarget("/go/check/copy_9"), "/app.html#/check/copy_9");
  const old = (await dashboardLink(users, "nobody", "/today", "https://flairbary.in", NOW)).split("/go/k/")[1]
    .split("/")[0];
  users.logins.set("nobody", { ...users.logins.get(c.id)!, contact_id: "nobody" });
  await rejects(() => linkInfo(users, repo, old, NOW), /already have a password/);
});

Deno.test("a parent's dashboard: their question papers waiting for answers, and the fingerprint follows their copies", async () => {
  const { repo, d, parents } = setup();
  const pc = await repo.getOrCreateContact("91P");
  await repo.updateContact(pc.id, { role: "parent" });
  const parent = await repo.getOrCreateParent(pc.id);
  const s = await accountAction("signup_parent", {
    name: "Meera",
    phone: "98200 22222",
    password: "chalk and board",
    child_name: "Om",
    standard: 8,
    board: "STATE",
    agree: true,
  }, d()).catch(() => null) as { token: string } | null;
  void s;
  const paper = await repo.createPaper(null as unknown as string, {
    parent_id: parent.id,
    subject: "maths",
    question_image_paths: ["p/x/q1.jpg"],
  });
  const waiting = await parents.papersWaiting(parent.id, "2026-12-01T00:00:00Z");
  assertEquals(waiting.map((x) => [x.paper_id, x.question_pages, x.read]), [[paper.id, 1, false]]);
  const before = (await parents.pulse(parent.id)).stamp;
  await repo.updatePaper(paper.id, { key_image_paths: ["p/x/k1.jpg"] });
  const after = (await parents.pulse(parent.id)).stamp;
  assert(before !== after);
  // Once the answers come, it's a copy, no longer waiting.
  await repo.createCopy({ uploaded_by: pc.id, source: "parent", paper_id: paper.id });
  assertEquals((await parents.papersWaiting(parent.id, "2026-12-01T00:00:00Z")).length, 0);
  assert((await parents.pulse(parent.id)).stamp !== after);
});

Deno.test("paper read: a short message with a link to the questions and marks; approved marks are never replaced", async () => {
  const { runJob } = await import("../supabase/functions/_shared/jobs.ts");
  const { MemoryMedia } = await import("./memory_repo.ts");
  const repo = new MemoryRepo();
  const media = new MemoryMedia();
  const sent: OutMsg[] = [];
  let reads = 0;
  const ai = {
    json: async (req: { purpose?: string }) => {
      if (req.purpose !== "scheme") throw new Error(`unexpected ${req.purpose}`);
      reads++;
      return {
        board: "STATE",
        standard: 8,
        subject: "science",
        title: "Unit test",
        items: [{ q: "1", max: 2, type: "short", mark_by: "points", points: ["idea (2)"] }, {
          q: "2",
          max: 3,
          type: "numerical",
          mark_by: "steps",
          points: ["formula (1)", "answer (2)"],
        }],
      };
    },
  };
  const tc = await repo.getOrCreateContact("91T", "Sunita");
  const teacher = await repo.createTeacher(tc.id, {});
  const path = await media.saveWhatsAppMedia("m1", "t");
  const paper = await repo.createPaper(teacher.id, { subject: "science", question_image_paths: [path] });
  const deps = {
    repo,
    media,
    ai,
    sender: { send: async (m: OutMsg) => void sent.push(m) },
    siteUrl: "https://flairbary.in",
  } as unknown as Parameters<typeof runJob>[2];
  await runJob("draft_scheme", { paper_id: paper.id }, deps);
  assertEquals(repo.papers.get(paper.id)!.scheme!.length, 2);
  const m = sent[0];
  assert(m.kind === "buttons" && m.body.includes("2 questions, 5 marks") && m.body.includes("Q1 2 · Q2 3"));
  assert(m.body.includes(`https://flairbary.in/go/papers/${paper.id}/scheme`));
  assertEquals(m.buttons[0].id, `scheme_ok:${paper.id}`);
  // Approved (and perhaps changed) on the dashboard: a later read in the background leaves them alone...
  await repo.updatePaper(paper.id, { scheme: [{ q: "1", max: 4, type: "short", points: [] }], scheme_approved: true });
  await runJob("draft_scheme", { paper_id: paper.id }, deps);
  assertEquals([reads, repo.papers.get(paper.id)!.scheme![0].max], [1, 4]);
  // ...unless the teacher added a key and said "done" (WhatsApp): then it is read again with the key.
  await runJob("draft_scheme", { paper_id: paper.id, force: true }, deps);
  assertEquals([reads, repo.papers.get(paper.id)!.scheme!.length], [2, 2]);
});

Deno.test("a first-password link opened again after the password was set: sign in, the page it was for opens after", async () => {
  const repo = new MemoryRepo();
  const users = new MemoryUsers(repo, () => NOW);
  const c = await repo.getOrCreateContact("919820099999", "Asha");
  const link = await dashboardLink(users, c.id, "/check/copy_1", "https://flairbary.in", NOW);
  const k = link.split("/go/k/")[1].split("/")[0];
  await setPasswordFromLink(users, repo, k, { password: "slate and chalk" }, NOW);
  // Used: it doesn't set a new password; the page says to sign in (and keeps ?next=, so the copy opens after).
  await rejects(
    () => linkInfo(users, repo, k, NOW),
    (e: { extra?: { code?: string } }) => e.extra?.code === "has_password",
  );
  await rejects(
    () => setPasswordFromLink(users, repo, k, { password: "another one here" }, NOW),
    /already have a password/,
  );
});

Deno.test("flairbary.in/go/ links: dashboard pages and first-password links; anything else goes to the app", () => {
  assertEquals(goTarget("/go/check/1b2c-3d"), "/app.html#/check/1b2c-3d");
  assertEquals(goTarget("/go/papers/p1/results/"), "/app.html#/papers/p1/results");
  const t = "a".repeat(48);
  assertEquals(goTarget(`/go/k/${t}/papers/p1/scheme`), `/login.html?next=%23%2Fpapers%2Fp1%2Fscheme#k=${t}`);
  for (const bad of ["/go/", "/go/k/short/check/x", `/go/k/${t}`, "/go/check/<script>", "/go/a/b/c/d/e/f/g"]) {
    assertEquals(goTarget(bad), null, bad);
  }
});
