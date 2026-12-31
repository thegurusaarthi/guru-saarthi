// Class tests: parents get reports (and pen-checked copies) only after the teacher has looked at the checked
// copies and tapped "Send to parents". Copies the checker wasn't sure about wait until the teacher settles them;
// "Send to parents" sends every copy that is ready and says how many still wait.

import type { Repo } from "./repo.ts";
import type { OutMsg } from "./types.ts";
import { subjectName, t } from "./i18n.ts";
import { dashLink } from "./teacher_notice.ts";

export interface Release {
  sent: number; // reports queued now
  waiting: number; // copies still needing the teacher's check
}

/** Sends the reports of every ready copy of the paper. */
export async function releaseReports(paperId: string, repo: Repo, now = new Date()): Promise<Release> {
  const held = await repo.heldCopies(paperId);
  let sent = 0, waiting = 0;
  for (const c of held) {
    if (!c.result) continue;
    if (c.status !== "done" || c.result.needs_teacher) {
      waiting++;
      continue;
    }
    await repo.updateCopy(c.id, { report_hold: null, report_released_at: now.toISOString() });
    await repo.enqueue("send_report", { copy_id: c.id });
    sent++;
  }
  return { sent, waiting };
}

/** How many copies of the paper are ready to send and how many still need a look. */
export async function heldCounts(paperId: string, repo: Repo): Promise<Release> {
  const held = await repo.heldCopies(paperId);
  const waiting = held.filter((c) => c.status !== "done" || c.result?.needs_teacher).length;
  return { sent: held.length - waiting, waiting };
}

export interface HeldRow {
  paper_id: string;
  teacher_id: string;
  copies: number;
  oldest: string;
}

/**
 * The morning reminder (8:31 am India time): one message per teacher with reports waiting since yesterday or
 * earlier, with a "Send to parents" button for each test (up to 3).
 */
export async function remindHeld(
  rows: HeldRow[],
  deps: {
    repo: Repo;
    send(msg: OutMsg): Promise<void>;
    template?: string; // approved template for teachers who haven't written in 24 hours
    now: Date;
    siteUrl?: string;
    siteLink?: (contactId: string, route: string) => Promise<string>;
  },
): Promise<number> {
  const byTeacher = new Map<string, HeldRow[]>();
  for (const r of rows) {
    if (deps.now.getTime() - new Date(r.oldest).getTime() < 12 * 3600e3) continue; // checked last night: not yet
    byTeacher.set(r.teacher_id, [...(byTeacher.get(r.teacher_id) ?? []), r]);
  }
  let sent = 0;
  for (const [teacherId, papers] of byTeacher) {
    const teacher = await deps.repo.getTeacher(teacherId);
    const contact = teacher ? await deps.repo.getContact(teacher.contact_id) : null;
    if (!contact || contact.wa_id.startsWith("web:")) continue; // website-only teachers see it on their dashboard
    const lang = contact.ui_lang;
    const named: { id: string; label: string; n: number }[] = [];
    for (const r of papers.slice(0, 3)) {
      const p = await deps.repo.getPaper(r.paper_id);
      const label = p?.subject_name ?? (p?.subject ? subjectName(lang, p.subject) : t(lang, "the_test"));
      named.push({ id: r.paper_id, label, n: r.copies });
    }
    const last = contact.last_inbound_at ? new Date(contact.last_inbound_at).getTime() : 0;
    const inWindow = deps.now.getTime() - last < 23.5 * 3600e3;
    try {
      if (!inWindow && deps.template) {
        for (const x of named) {
          await deps.send({
            kind: "template",
            to: contact.wa_id,
            name: deps.template,
            lang: ["en", "mr", "hi"].includes(lang) ? lang : "en",
            params: [x.label, String(x.n)],
            buttons: [{ type: "quick_reply", payload: `release:${x.id}` }],
            body: "",
          });
        }
      } else {
        // The marks are on the dashboard: the first test's result sheet (the others are a tap away there).
        const link = await dashLink(deps, contact.id, `/papers/${named[0].id}/results`);
        await deps.send({
          kind: "buttons",
          to: contact.wa_id,
          body: t(lang, "held_reminder", { tests: named.map((x) => `• ${x.label}: ${x.n}`).join("\n"), link }),
          buttons: named.map((x) => ({
            id: `release:${x.id}`,
            title: `${t(lang, "btn_send")} ${x.label}`.slice(0, 20),
          })),
        });
      }
      sent++;
    } catch (e) {
      console.error("held reminder", teacherId, e);
    }
  }
  return sent;
}
