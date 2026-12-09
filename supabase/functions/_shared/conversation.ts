// WhatsApp conversation engine: sign-up for teachers and parents, copy intake, corrections.
// Pure logic over the Repo and MediaStore interfaces; returns the messages to send.

import { LANG_NAMES, subjectName, t } from "./i18n.ts";
import type { MediaStore, Repo } from "./repo.ts";
import {
  type Board,
  BOARDS,
  type Contact,
  type InMsg,
  type Lang,
  LANGS,
  type OutMsg,
  type Subject,
  SUBJECTS,
} from "./types.ts";

export interface EngineDeps {
  repo: Repo;
  media: MediaStore;
  /** Business WhatsApp number in international format without +, for wa.me links. */
  businessNumber: string;
  now?: () => Date;
}

const CONSENT_VERSION = "2026-12-v1";

// ---------- small parsers (exported for tests) ----------

/** "1,2" or "1 2" or "1-3" -> [1,2,3]. Ignores junk. */
export function parseNumberList(input: string): number[] {
  const out = new Set<number>();
  for (const part of input.split(/[\s,]+/).filter(Boolean)) {
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const [a, b] = [Number(range[1]), Number(range[2])];
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
    } else if (/^\d+$/.test(part)) out.add(Number(part));
  }
  return [...out].sort((a, b) => a - b);
}

/** "fix 12 q3 2 because units missing" */
export function parseFix(
  input: string,
): { roll: string; q: string; mark: number; reason: string } | null {
  const m = input.trim().match(/^fix\s+(\S+)\s+q?([\w.()-]+)\s+(\d+(?:\.\d+)?)\s*(.*)$/i);
  if (!m) return null;
  return { roll: m[1], q: m[2].toLowerCase(), mark: Number(m[3]), reason: m[4].trim() };
}

/** A caption that looks like a roll number: "12", "A-12", "roll 12". */
export function parseRoll(caption: string): string | null {
  const c = caption.trim().replace(/^roll\s*(no\.?)?\s*/i, "");
  return /^[A-Za-z]?-?\d{1,4}$/.test(c) ? c.toUpperCase() : null;
}

export function subjectFromText(text: string): Subject | null {
  const s = text.trim().toLowerCase();
  const aliases: Record<string, Subject> = {
    english: "english",
    eng: "english",
    इंग्रजी: "english",
    अंग्रेज़ी: "english",
    अंग्रेजी: "english",
    hindi: "hindi",
    हिंदी: "hindi",
    हिन्दी: "hindi",
    marathi: "marathi",
    मराठी: "marathi",
    sanskrit: "sanskrit",
    संस्कृत: "sanskrit",
    science: "science",
    sci: "science",
    physics: "science",
    chemistry: "science",
    biology: "science",
    विज्ञान: "science",
    maths: "maths",
    math: "maths",
    mathematics: "maths",
    algebra: "maths",
    geometry: "maths",
    गणित: "maths",
    history: "history",
    इतिहास: "history",
    civics: "history",
    geography: "geography",
    geo: "geography",
    भूगोल: "geography",
  };
  return aliases[s] ?? null;
}

function subjectListText(lang: Lang): string {
  return SUBJECTS.map((s, i) => `${i + 1}. ${subjectName(lang, s)}`).join("\n");
}

function langList(to: string, lang: Lang, idPrefix: string, bodyKey: string): OutMsg {
  return {
    kind: "list",
    to,
    body: t(lang, bodyKey),
    button: t(lang, "pick_lang_btn"),
    rows: LANGS.map((l) => ({ id: `${idPrefix}:${l}`, title: LANG_NAMES[l].slice(0, 24) })),
  };
}

function text(to: string, body: string): OutMsg {
  return { kind: "text", to, body };
}

export function parentJoinLink(businessNumber: string, code: string): string {
  return `https://wa.me/${businessNumber}?text=${encodeURIComponent(`JOIN ${code}`)}`;
}

// ---------- engine ----------

export async function handleMessage(msg: InMsg, deps: EngineDeps): Promise<OutMsg[]> {
  const { repo } = deps;
  const contact = await repo.getOrCreateContact(msg.from, msg.profileName);
  const lang = contact.ui_lang;
  const body = (msg.text ?? "").trim();
  const lower = body.toLowerCase();

  // A parent join link can arrive at any point and always starts the parent flow.
  const join = body.match(/^join\s+([a-z0-9]{6,12})$/i);
  if (join) return await startParentJoin(contact, join[1].toLowerCase(), deps);

  // Language pick from the very first menu.
  if (msg.replyId?.startsWith("ui_lang:")) {
    const l = msg.replyId.split(":")[1] as Lang;
    await repo.updateContact(contact.id, { ui_lang: l });
    contact.ui_lang = l;
    const pending = contact.state_data.pending_join as string | undefined;
    if (pending) {
      await repo.updateContact(contact.id, { state: "pick_role", state_data: {} });
      contact.state = "pick_role";
      return await startParentJoin(contact, pending, deps);
    }
    await repo.updateContact(contact.id, { state: "pick_role" });
    return [roleButtons(contact.wa_id, l)];
  }

  switch (contact.state) {
    case "new":
      await repo.updateContact(contact.id, { state: "pick_ui_lang" });
      return [langList(contact.wa_id, lang, "ui_lang", "pick_lang")];
    case "pick_ui_lang":
      return [langList(contact.wa_id, lang, "ui_lang", "pick_lang")];
    case "pick_role":
      if (msg.replyId === "role:teacher") {
        await repo.updateContact(contact.id, { role: "teacher", state: "t_name" });
        return [text(contact.wa_id, t(lang, "ask_teacher_name"))];
      }
      if (msg.replyId === "role:parent") {
        // Parents must join through their teacher's link so the child is linked to a batch.
        return [text(contact.wa_id, t(lang, "unknown_code"))];
      }
      return [roleButtons(contact.wa_id, lang)];
  }

  if (contact.role === "teacher") return await teacherFlow(contact, msg, body, lower, deps);
  if (contact.role === "parent") return await parentFlow(contact, msg, body, lower, deps);
  return [text(contact.wa_id, t(lang, "invalid"))];
}

function roleButtons(to: string, lang: Lang): OutMsg {
  return {
    kind: "buttons",
    to,
    body: t(lang, "pick_role"),
    buttons: [
      { id: "role:teacher", title: t(lang, "role_teacher") },
      { id: "role:parent", title: t(lang, "role_parent") },
    ],
  };
}

// ---------- teacher ----------

async function teacherFlow(
  contact: Contact,
  msg: InMsg,
  body: string,
  lower: string,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo } = deps;
  const lang = contact.ui_lang;
  const to = contact.wa_id;
  const sd = contact.state_data;

  switch (contact.state) {
    case "t_name": {
      if (!body) return [text(to, t(lang, "ask_teacher_name"))];
      await repo.updateContact(contact.id, { name: body.slice(0, 60), state: "t_town" });
      return [text(to, t(lang, "ask_town"))];
    }
    case "t_town": {
      if (!body) return [text(to, t(lang, "ask_town"))];
      await repo.updateContact(contact.id, { state: "t_boards", state_data: { ...sd, town: body.slice(0, 60) } });
      return [text(to, t(lang, "ask_boards"))];
    }
    case "t_boards": {
      const boards = parseNumberList(body).filter((n) => n >= 1 && n <= 3).map((n) => BOARDS[n - 1]);
      if (!boards.length) return [text(to, t(lang, "ask_boards"))];
      await repo.updateContact(contact.id, { state: "t_standards", state_data: { ...sd, boards } });
      return [text(to, t(lang, "ask_standards"))];
    }
    case "t_standards": {
      const stds = parseNumberList(body).filter((n) => n >= 5 && n <= 12);
      if (!stds.length) return [text(to, t(lang, "ask_standards"))];
      await repo.updateContact(contact.id, { state: "t_subjects", state_data: { ...sd, standards: stds } });
      return [text(to, t(lang, "ask_subjects", { list: subjectListText(lang) }))];
    }
    case "t_subjects": {
      const subs = parseNumberList(body).filter((n) => n >= 1 && n <= 8).map((n) => SUBJECTS[n - 1]);
      if (!subs.length) return [text(to, t(lang, "ask_subjects", { list: subjectListText(lang) }))];
      const teacher = await repo.createTeacher(contact.id, {
        town: (sd.town as string) ?? null,
        boards: (sd.boards as Board[]) ?? [],
        standards: (sd.standards as number[]) ?? [],
        subjects: subs,
      });
      await repo.updateContact(contact.id, { state: "t_ready", state_data: {} });
      return [text(to, readyText(contact, teacher.referral_code, teacher.consent_link_code, deps))];
    }
  }

  // Ready teacher: commands and uploads.
  const teacher = await repo.getTeacherByContact(contact.id);
  if (!teacher) {
    await repo.updateContact(contact.id, { state: "t_name" });
    return [text(to, t(lang, "ask_teacher_name"))];
  }
  const open = sd.open as { type: "paper" | "key" | "copy"; id: string; roll?: string; pages: number } | undefined;

  if (msg.type === "image" || msg.type === "document") {
    if (!msg.mediaId) return [text(to, t(lang, "invalid"))];
    const caption = (msg.text ?? "").trim().toLowerCase();
    const path = await deps.media.saveWhatsAppMedia(msg.mediaId, `t/${teacher.id}`);

    if (caption === "paper") {
      const paper = await repo.createPaper(teacher.id, { question_image_paths: [path] });
      await repo.updateContact(contact.id, { state_data: { open: { type: "paper", id: paper.id, pages: 1 } } });
      return [text(to, t(lang, "paper_started", { n: 1 }))];
    }
    if (caption === "key") {
      const paper = open?.type === "paper" || open?.type === "key"
        ? await repo.getPaper(open.id)
        : await repo.latestPaper(teacher.id);
      if (!paper) return [text(to, t(lang, "need_paper"))];
      await repo.updatePaper(paper.id, { key_image_paths: [...paper.key_image_paths, path] });
      const n = paper.key_image_paths.length + 1;
      await repo.updateContact(contact.id, { state_data: { open: { type: "key", id: paper.id, pages: n } } });
      return [text(to, t(lang, "key_added", { n }))];
    }
    const roll = caption ? parseRoll(caption) : null;
    if (roll) {
      const paper = await repo.latestPaper(teacher.id);
      if (!paper) return [text(to, t(lang, "need_paper"))];
      const student = await repo.upsertStudent(teacher.id, roll, {
        board: paper.board,
        standard: paper.standard,
      });
      const copy = await repo.createCopy({
        uploaded_by: contact.id,
        source: "teacher",
        paper_id: paper.id,
        student_id: student.id,
        page_paths: [path],
      });
      await repo.updateContact(contact.id, {
        state_data: { open: { type: "copy", id: copy.id, roll, pages: 1 } },
      });
      return [text(to, t(lang, "copy_started", { roll, n: 1 }))];
    }
    // No caption: add to whatever is open.
    if (!open) return [text(to, t(lang, "need_roll"))];
    const pages = open.pages + 1;
    if (open.type === "copy") {
      const copy = await repo.getCopy(open.id);
      if (copy) await repo.updateCopy(copy.id, { page_paths: [...copy.page_paths, path] });
      await repo.updateContact(contact.id, { state_data: { open: { ...open, pages } } });
      return [text(to, t(lang, "copy_started", { roll: open.roll ?? "", n: pages }))];
    }
    const paper = await repo.getPaper(open.id);
    if (paper && open.type === "paper") {
      await repo.updatePaper(paper.id, { question_image_paths: [...paper.question_image_paths, path] });
    } else if (paper) {
      await repo.updatePaper(paper.id, { key_image_paths: [...paper.key_image_paths, path] });
    }
    await repo.updateContact(contact.id, { state_data: { open: { ...open, pages } } });
    return [text(to, t(lang, open.type === "paper" ? "paper_started" : "key_added", { n: pages }))];
  }

  if (lower === "help") return [text(to, t(lang, "help_teacher"))];
  if (lower === "code") {
    return [text(to, readyText(contact, teacher.referral_code, teacher.consent_link_code, deps))];
  }
  if (lower === "done") {
    if (!open) return [text(to, t(lang, "nothing_open"))];
    await repo.updateContact(contact.id, { state_data: {} });
    if (open.type === "copy") {
      await repo.updateCopy(open.id, { status: "queued" });
      await repo.enqueue("mark_copy", { copy_id: open.id });
      return [text(to, t(lang, "copy_done", { roll: open.roll ?? "", pages: open.pages }))];
    }
    await repo.enqueue("draft_scheme", { paper_id: open.id, teacher_contact_id: contact.id });
    return [text(to, t(lang, "paper_done"))];
  }
  if (msg.replyId?.startsWith("scheme_ok:")) {
    const paperId = msg.replyId.split(":")[1];
    await repo.updatePaper(paperId, { scheme_approved: true });
    return [text(to, "✅")];
  }
  const ok = lower.match(/^ok\s+(\S+)$/);
  if (ok) {
    const student = await repo.getStudent(teacher.id, ok[1].toUpperCase());
    const copy = student ? await repo.latestCopyForStudent(student.id) : null;
    if (!copy?.result) return [text(to, t(lang, "fix_bad"))];
    for (const m of copy.result.marks) m.needs_teacher = false;
    copy.result.needs_teacher = false;
    await repo.updateCopy(copy.id, { result: copy.result, status: "done" });
    await repo.enqueue("send_report", { copy_id: copy.id });
    return [text(to, "✅")];
  }
  if (lower.startsWith("fix")) {
    const fix = parseFix(body);
    if (!fix) return [text(to, t(lang, "fix_bad"))];
    return await applyFix(contact, teacher.id, fix, deps);
  }
  return [text(to, t(lang, "help_teacher"))];
}

function readyText(contact: Contact, ref: string, consentCode: string, deps: EngineDeps): string {
  return t(contact.ui_lang, "teacher_ready", {
    name: contact.name ?? "",
    ref,
    parentLink: parentJoinLink(deps.businessNumber, consentCode),
  });
}

async function applyFix(
  contact: Contact,
  teacherId: string,
  fix: { roll: string; q: string; mark: number; reason: string },
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo } = deps;
  const lang = contact.ui_lang;
  const student = await repo.getStudent(teacherId, fix.roll.toUpperCase());
  const copy = student ? await repo.latestCopyForStudent(student.id) : null;
  const item = copy?.result?.marks.find((m) => m.q.toLowerCase().replace(/^q/, "") === fix.q.replace(/^q/, ""));
  if (!copy || !copy.result || !item) return [text(contact.wa_id, t(lang, "fix_bad"))];

  const mark = Math.max(0, Math.min(item.max, fix.mark));
  const aiMark = item.awarded;
  item.awarded = mark;
  item.needs_teacher = false;
  const total = copy.result.marks.reduce((s, m) => s + m.awarded, 0);
  copy.result.total = total;
  copy.result.needs_teacher = copy.result.marks.some((m) => m.needs_teacher);
  await repo.updateCopy(copy.id, { result: copy.result, total });

  const paper = copy.paper_id ? await repo.getPaper(copy.paper_id) : null;
  const scheme = paper?.scheme?.find((s) => s.q.toLowerCase().replace(/^q/, "") === fix.q.replace(/^q/, ""));
  const reading = copy.reading_a?.find((r) => r.q.toLowerCase().replace(/^q/, "") === fix.q.replace(/^q/, ""));

  // Respect parents who opted out of learning.
  const parents = student ? await repo.getParentsOfStudent(student.id) : [];
  const optedOut = parents.some((p) => p.learning_opt_out);
  if (!optedOut) {
    await repo.saveCorrection({
      copy_id: copy.id,
      teacher_id: teacherId,
      board: paper?.board ?? null,
      standard: paper?.standard ?? null,
      subject: paper?.subject ?? null,
      question_type: scheme?.type ?? "short",
      question_text: scheme?.question ?? "",
      student_answer_text: reading?.text ?? "",
      ai_mark: aiMark,
      correct_mark: mark,
      max_mark: item.max,
      reason: fix.reason,
    });
  }
  await repo.enqueue("learn_from_fix", { teacher_id: teacherId, reason: fix.reason, ai_mark: aiMark, mark });
  if (!copy.result.needs_teacher) await repo.enqueue("send_report", { copy_id: copy.id });
  return [text(contact.wa_id, t(lang, "fix_saved", { roll: fix.roll, q: fix.q, mark }))];
}

// ---------- parent ----------

async function startParentJoin(contact: Contact, code: string, deps: EngineDeps): Promise<OutMsg[]> {
  const { repo } = deps;
  const teacher = await repo.getTeacherByConsentCode(code);
  if (!teacher) return [text(contact.wa_id, t(contact.ui_lang, "unknown_code"))];
  if (contact.role === "teacher") return [text(contact.wa_id, t(contact.ui_lang, "invalid"))];
  if (contact.state === "new" || contact.state === "pick_ui_lang") {
    // Ask for a language first, then come back here.
    await repo.updateContact(contact.id, { state: "pick_ui_lang", state_data: { pending_join: code } });
    return [langList(contact.wa_id, contact.ui_lang, "ui_lang", "pick_lang")];
  }
  await repo.updateContact(contact.id, {
    role: "parent",
    state: "p_consent",
    state_data: { teacher_id: teacher.id },
  });
  return [{
    kind: "buttons",
    to: contact.wa_id,
    body: t(contact.ui_lang, "consent"),
    buttons: [
      { id: "consent:yes", title: t(contact.ui_lang, "agree").slice(0, 20) },
      { id: "consent:no", title: t(contact.ui_lang, "disagree").slice(0, 20) },
    ],
  }];
}

async function parentFlow(
  contact: Contact,
  msg: InMsg,
  body: string,
  lower: string,
  deps: EngineDeps,
): Promise<OutMsg[]> {
  const { repo } = deps;
  const lang = contact.ui_lang;
  const to = contact.wa_id;
  const sd = contact.state_data;
  const now = (deps.now ?? (() => new Date()))();

  switch (contact.state) {
    case "p_consent": {
      if (msg.replyId === "consent:yes") {
        await repo.updateContact(contact.id, {
          state: "p_roll",
          state_data: { ...sd, consent_at: now.toISOString() },
        });
        return [text(to, t(lang, "ask_roll"))];
      }
      if (msg.replyId === "consent:no") {
        await repo.updateContact(contact.id, { state: "new", role: null, state_data: {} });
        return [text(to, t(lang, "consent_declined"))];
      }
      return [text(to, t(lang, "invalid"))];
    }
    case "p_roll": {
      const roll = parseRoll(body);
      if (!roll) return [text(to, t(lang, "ask_roll"))];
      await repo.updateContact(contact.id, { state: "p_name", state_data: { ...sd, roll } });
      return [text(to, t(lang, "ask_child_name"))];
    }
    case "p_name": {
      const name = lower === "skip" ? null : body.split(/\s+/)[0]?.slice(0, 30) ?? null;
      await repo.updateContact(contact.id, { state: "p_board", state_data: { ...sd, child_name: name } });
      return [{
        kind: "buttons",
        to,
        body: t(lang, "ask_board"),
        buttons: [
          { id: "board:STATE", title: t(lang, "board_state") },
          { id: "board:CBSE", title: t(lang, "board_cbse") },
          { id: "board:ICSE", title: t(lang, "board_icse") },
        ],
      }];
    }
    case "p_board": {
      const b = msg.replyId?.startsWith("board:") ? (msg.replyId.split(":")[1] as Board) : null;
      if (!b) return [text(to, t(lang, "ask_board"))];
      await repo.updateContact(contact.id, { state: "p_standard", state_data: { ...sd, board: b } });
      return [text(to, t(lang, "ask_standard"))];
    }
    case "p_standard": {
      const std = Number(body);
      if (!Number.isInteger(std) || std < 5 || std > 12) return [text(to, t(lang, "ask_standard"))];
      // Create parent, student and consent link now that we have everything needed.
      const teacherId = sd.teacher_id as string;
      const parent = await repo.getOrCreateParent(contact.id);
      const student = await repo.upsertStudent(teacherId, sd.roll as string, {
        display_name: (sd.child_name as string | null) ?? null,
        board: sd.board as Board,
        standard: std,
      });
      await repo.linkParentStudent(parent.id, student.id, {
        consent_at: sd.consent_at as string,
        consent_text_version: CONSENT_VERSION,
        subjects: [],
      });
      await repo.updateContact(contact.id, {
        state: "p_subjects",
        state_data: { student_id: student.id },
      });
      return [text(to, t(lang, "ask_plan_subjects", { list: subjectListText(lang) }))];
    }
    case "p_subjects": {
      const parent = await repo.getOrCreateParent(contact.id);
      let subs: Subject[];
      if (lower === "all") subs = [...SUBJECTS];
      else {
        const nums = parseNumberList(body).filter((n) => n >= 1 && n <= 8);
        if (nums.length !== 3) return [text(to, t(lang, "ask_plan_subjects", { list: subjectListText(lang) }))];
        subs = nums.map((n) => SUBJECTS[n - 1]);
      }
      const links = await repo.getParentLinks(parent.id);
      const studentId = (sd.student_id as string) ?? links[0]?.student.id;
      if (studentId) await repo.updateParentLink(parent.id, studentId, { subjects: subs });
      await repo.updateContact(contact.id, { state: "p_report_lang", state_data: sd });
      return [langList(to, lang, "report_lang", "ask_report_lang")];
    }
    case "p_report_lang": {
      const l = msg.replyId?.startsWith("report_lang:") ? (msg.replyId.split(":")[1] as Lang) : null;
      if (!l) return [langList(to, lang, "report_lang", "ask_report_lang")];
      const parent = await repo.getOrCreateParent(contact.id);
      await repo.updateParent(parent.id, { report_lang: l });
      await repo.updateContact(contact.id, { state: "p_voice_lang" });
      return [langList(to, lang, "voice_lang", "ask_voice_lang")];
    }
    case "p_voice_lang": {
      const l = msg.replyId?.startsWith("voice_lang:") ? (msg.replyId.split(":")[1] as Lang) : null;
      if (!l) return [langList(to, lang, "voice_lang", "ask_voice_lang")];
      const parent = await repo.getOrCreateParent(contact.id);
      await repo.updateParent(parent.id, { voice_lang: l });
      await repo.updateContact(contact.id, { state: "p_ready", state_data: {} });
      return [text(to, t(lang, "parent_ready"))];
    }
  }

  // Ready parent.
  const parent = await repo.getOrCreateParent(contact.id);
  const open = sd.open as { id: string; pages: number } | undefined;

  if (msg.type === "image" || msg.type === "document") {
    if (!msg.mediaId) return [text(to, t(lang, "invalid"))];
    const links = await repo.getParentLinks(parent.id);
    const link = links[0];
    if (!link) return [text(to, t(lang, "invalid"))];
    if (!(await repo.hasActiveSubscription(parent.id, link.student.id))) {
      return [text(to, t(lang, "parent_ready"))];
    }
    const path = await deps.media.saveWhatsAppMedia(msg.mediaId, `p/${parent.id}`);
    const subject = msg.text ? subjectFromText(msg.text) : null;
    if (subject) {
      if (!link.subjects.includes(subject)) {
        return [text(to, t(lang, "ask_plan_subjects", { list: subjectListText(lang) }))];
      }
      const copy = await repo.createCopy({
        uploaded_by: contact.id,
        source: "parent",
        student_id: link.student.id,
        subject,
        page_paths: [path],
      });
      await repo.updateContact(contact.id, { state_data: { open: { id: copy.id, pages: 1 } } });
      return [text(to, t(lang, "copy_started", { roll: link.student.roll_no, n: 1 }))];
    }
    if (!open) return [text(to, t(lang, "help_parent"))];
    const copy = await repo.getCopy(open.id);
    if (copy) await repo.updateCopy(copy.id, { page_paths: [...copy.page_paths, path] });
    await repo.updateContact(contact.id, { state_data: { open: { ...open, pages: open.pages + 1 } } });
    return [text(to, t(lang, "copy_started", { roll: link.student.roll_no, n: open.pages + 1 }))];
  }

  if (lower === "done" && open) {
    await repo.updateContact(contact.id, { state_data: {} });
    await repo.updateCopy(open.id, { status: "queued" });
    await repo.enqueue("mark_copy", { copy_id: open.id });
    return [text(to, t(lang, "copy_done", { roll: "", pages: open.pages }))];
  }
  if (lower === "language" || lower === "bhasha" || lower === "भाषा") {
    await repo.updateContact(contact.id, { state: "p_report_lang" });
    return [langList(to, lang, "report_lang", "ask_report_lang")];
  }
  if (lower === "subjects" || lower === "विषय") {
    await repo.updateContact(contact.id, { state: "p_subjects" });
    return [text(to, t(lang, "ask_plan_subjects", { list: subjectListText(lang) }))];
  }
  if (lower === "plans" || msg.replyId === "plans") {
    await repo.enqueue("send_plans", { contact_id: contact.id, parent_id: parent.id });
    return [];
  }
  if (lower === "optout") {
    for (const l of await repo.getParentLinks(parent.id)) {
      await repo.updateParentLink(parent.id, l.student.id, { learning_opt_out: true });
    }
    return [text(to, t(lang, "optout_done"))];
  }
  if (lower === "cancel") {
    await repo.enqueue("cancel_request", { contact_id: contact.id, parent_id: parent.id });
    return [text(to, t(lang, "cancel_done"))];
  }
  if (lower === "delete") {
    await repo.enqueue("delete_request", { contact_id: contact.id });
    return [text(to, t(lang, "delete_requested"))];
  }
  return [text(to, t(lang, "help_parent"))];
}
