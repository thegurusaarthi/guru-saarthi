// The teacher's WhatsApp messages about checked copies. One message per test when its copies are checked (a class of
// 40 scanned at once gets one message, not 40), with a button that opens the copies needing their check on the
// website: the answer page with the marks beside it, one copy after another (website/app-teacher.js, #/check/<id>).
// A copy sent on its own (roll number caption) is told about at once.
//
// Copies are marked as told in one statement (repo.claimUntold), so the same copy is never in two messages. Outside
// WhatsApp's 24 hours nothing is sent: the dashboard shows everything, and the morning reminder (report_release.ts)
// covers reports still waiting for "Send to parents".

import { subjectName, t } from "./i18n.ts";
import type { Copy, Paper, Repo } from "./repo.ts";
import type { OutMsg } from "./types.ts";

/** Wait this long after a copy is checked for more copies of the same test. */
export const DIGEST_SETTLE_S = 45;
/** While copies of the test are still being checked, look again this often... */
export const DIGEST_RECHECK_S = 60;
/** ...but tell the teacher about what's checked once the first of it has waited this long. */
export const DIGEST_MAX_WAIT_MS = 30 * 60e3;
/** Copies being checked now (batch mode copies come back hours later: not waited for). */
const IN_FLIGHT = new Set(["received", "queued", "reading", "marking"]);
const WINDOW_MS = 23.5 * 3600e3;

export interface NoticeDeps {
  repo: Repo;
  sender: { send(msg: OutMsg): Promise<void> };
  siteUrl?: string;
  /** A link to a page of the person's dashboard (a one-time sign-in link when they have no password yet). */
  siteLink?: (contactId: string, route: string) => Promise<string>;
  now?: () => Date;
}

const nowOf = (d: NoticeDeps) => (d.now ?? (() => new Date()))();

/**
 * A page of the dashboard ("/check/<copy>", "/papers/<id>/results") as a link for this person: flairbary.in/go/...,
 * which the website's worker turns into the page (cloudflare/golink.ts).
 */
export async function dashLink(d: Pick<NoticeDeps, "siteLink" | "siteUrl">, contactId: string, route: string) {
  const page = `${d.siteUrl ?? "https://flairbary.in"}/go${route}`;
  if (!d.siteLink) return page;
  try {
    return await d.siteLink(contactId, route);
  } catch (e) {
    // A sign-in link that couldn't be made: the page itself (they sign in there) rather than no message at all.
    console.error("dashboard link", e);
    return page;
  }
}

/** After a copy of a class test is checked: tell the teacher now, or shortly with the rest of the test's copies. */
export async function noteCopyChecked(paperId: string, d: NoticeDeps): Promise<void> {
  const now = nowOf(d);
  const copies = await d.repo.copiesOfPaper(paperId);
  if (!copies.some((c) => IN_FLIGHT.has(c.status))) return await sendDigest(paperId, d);
  const paper = await d.repo.getPaper(paperId);
  if (paper?.digest_due_at && new Date(paper.digest_due_at) > now) return; // a message is already planned
  await d.repo.updatePaper(paperId, { digest_due_at: new Date(now.getTime() + DIGEST_SETTLE_S * 1000).toISOString() });
  await d.repo.enqueue("teacher_digest", { paper_id: paperId }, DIGEST_SETTLE_S);
}

/** The "teacher_digest" job: one message about the test's copies checked since the last one. */
export async function sendDigest(paperId: string, d: NoticeDeps): Promise<void> {
  const { repo } = d;
  const now = nowOf(d);
  const paper = await repo.getPaper(paperId);
  if (!paper?.teacher_id) return;
  const all = (await repo.copiesOfPaper(paperId)).filter((c) => c.status !== "cancelled");
  const fresh = all.filter((c) =>
    !c.teacher_told_at && c.result && (c.status === "done" || c.status === "needs_teacher")
  );
  if (!fresh.length) {
    if (paper.digest_due_at) await repo.updatePaper(paperId, { digest_due_at: null });
    return;
  }
  const first = Math.min(...fresh.map((c) => Date.parse(c.updated_at ?? c.created_at ?? now.toISOString())));
  if (all.some((c) => IN_FLIGHT.has(c.status)) && now.getTime() - first < DIGEST_MAX_WAIT_MS) {
    // More copies of this test are being checked: wait for them, so the teacher gets one message.
    await repo.updatePaper(paperId, {
      digest_due_at: new Date(now.getTime() + DIGEST_RECHECK_S * 1000).toISOString(),
    });
    await repo.enqueue("teacher_digest", { paper_id: paperId }, DIGEST_RECHECK_S);
    return;
  }
  const told = await repo.claimUntold(paperId, now.toISOString());
  await repo.updatePaper(paperId, { digest_due_at: null });
  if (!told.length) return;
  // Usually one person scanned the whole test; copies sent by someone else are told to them.
  const byWho = new Map<string, Copy[]>();
  for (const c of told) byWho.set(c.uploaded_by, [...(byWho.get(c.uploaded_by) ?? []), c]);
  for (const [contactId, list] of byWho) {
    try {
      const msg = await digestMessage(paper, list, all, contactId, d, now);
      if (msg) await d.sender.send(msg);
    } catch (e) {
      // A message that couldn't go out never undoes the marking: the dashboard has it all.
      console.error("teacher digest", paperId, e);
    }
  }
}

const num = (v: number | null | undefined) => (v == null ? "?" : String(Math.round(v * 2) / 2));
const qLabel = (q: string) => `Q${q.replace(/^q\.?\s*/i, "")}`;

async function digestMessage(
  paper: Paper,
  list: Copy[],
  all: Copy[],
  contactId: string,
  d: NoticeDeps,
  now: Date,
): Promise<OutMsg | null> {
  const contact = await d.repo.getContact(contactId);
  if (!contact || contact.wa_id.startsWith("web:")) return null; // website-only: it's on their dashboard
  const last = contact.last_inbound_at ? Date.parse(contact.last_inbound_at) : null;
  if (last !== null && now.getTime() - last > WINDOW_MS) return null;
  const lang = contact.ui_lang;
  const to = contact.wa_id;
  const subject = paper.subject_name ?? (paper.subject ? subjectName(lang, paper.subject) : t(lang, "the_test"));
  const held = list.some((c) => c.report_hold === "teacher");
  const link = (route: string) => dashLink(d, contactId, route);
  const send = { id: `release:${paper.id}`, title: t(lang, "btn_send_parents") };

  if (list.length === 1) {
    const c = list[0];
    const st = c.student_id ? await d.repo.getStudentById(c.student_id) : null;
    const vars = {
      roll: st?.roll_no ?? "?",
      name: st?.display_name ? ` (${st.display_name})` : "",
      subject,
      total: num(c.total),
      max: num(c.max_total),
    };
    if (c.result?.needs_teacher) {
      const qs = c.result.marks.filter((m) => m.needs_teacher).map((m) => qLabel(m.q)).join(", ");
      return {
        kind: "link",
        to,
        body: t(lang, "notice_one_check", { ...vars, qs }),
        button: t(lang, "btn_check_now"),
        url: await link(`/check/${c.id}`),
      };
    }
    const body = [t(lang, "notice_one", vars), t(lang, "notice_see_copy", { link: await link(`/check/${c.id}`) })];
    if (!held) return { kind: "text", to, body: body.join("\n\n") };
    return { kind: "buttons", to, body: [...body, t(lang, "notice_held")].join("\n\n"), buttons: [send] };
  }

  const marked = all.filter((c) => c.total != null && c.max_total);
  const avg = marked.length
    ? Math.round(marked.reduce((n, c) => n + (c.total! / c.max_total!) * 100, 0) / marked.length)
    : 0;
  const head = t(lang, "notice_many", { subject, n: list.length, avg });
  const waiting = all.filter((c) => c.status !== "cancelled" && c.result?.needs_teacher);
  if (waiting.length) {
    // The first in roll order opens; the page then goes on to the next copy that needs a check.
    const rolls = new Map<string, string>();
    for (const c of waiting) {
      const st = c.student_id ? await d.repo.getStudentById(c.student_id) : null;
      rolls.set(c.id, st?.roll_no ?? "~");
    }
    const firstCopy = [...waiting].sort((a, b) =>
      rolls.get(a.id)!.localeCompare(rolls.get(b.id)!, undefined, { numeric: true })
    )[0];
    return {
      kind: "link",
      to,
      body: `${head}\n${t(lang, "notice_many_check", { k: waiting.length })}`,
      button: t(lang, "btn_check_now"),
      url: await link(`/check/${firstCopy.id}`),
    };
  }
  const body = [head, t(lang, "notice_see_results", { link: await link(`/papers/${paper.id}/results`) })];
  if (!held) return { kind: "text", to, body: body.join("\n\n") };
  return { kind: "buttons", to, body: [...body, t(lang, "notice_held")].join("\n\n"), buttons: [send] };
}
