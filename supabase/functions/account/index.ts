// Account API for website/login.html and website/app.html (through flairbary.in/api/account):
// POST {s: session token, action, ...}. See _shared/account_api.ts.

import { refreshConfig } from "../_shared/config.ts";
import { liveBundle } from "../_shared/site_edit.ts";
import { accountAction, loginLinkFor } from "../_shared/account_api.ts";
import { SupabaseProfiles } from "../_shared/profile_delete.ts";
import { paperMakerAccess } from "../_shared/papermaker_api.ts";
import { services } from "../_shared/env.ts";
import { outlineFn } from "../_shared/lessonplan.ts";
import { answerKey, generateQuestions, syllabusTopics } from "../_shared/papermaker.ts";
import { SupabasePracticeBank } from "../_shared/supabase_practice_papers.ts";
import { SupabasePapers } from "../_shared/supabase_papers.ts";
import { SupabaseUsers } from "../_shared/supabase_users.ts";
import { SupabaseParents } from "../_shared/supabase_parents.ts";
import { AuthError } from "../_shared/user_auth.ts";
import { checkedLink, linkForView } from "../_shared/checked_store.ts";

const ALLOWED = (Deno.env.get("DASHBOARD_ORIGINS") ?? "https://flairbary.in,https://www.flairbary.in").split(",");

function headers(origin: string | null): Record<string, string> {
  return {
    "access-control-allow-origin": origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    vary: "origin",
  };
}

Deno.serve(async (req) => {
  const h = headers(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return new Response('{"error":"method"}', { status: 405, headers: h });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return new Response('{"error":"json"}', { status: 400, headers: h });
  }
  const s = services();
  await refreshConfig(s.db); // prices, limits and switches from the Admin page
  const users = new SupabaseUsers(s.db);
  const papers = new SupabasePapers(s.db);
  const now = new Date();
  const ip = (req.headers.get("x-client-ip") ?? req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  try {
    const out = await accountAction(String(body.action ?? ""), body, {
      repo: s.repo,
      trials: s.trials,
      scans: s.scans,
      practice: s.practice,
      accounts: s.accounts,
      users,
      parents: new SupabaseParents(s.db),
      staff: s.staff,
      bank: new SupabasePracticeBank(s.db),
      // A new practice paper: questions and marking scheme written once, then shared from the bank.
      makePractice: async (spec) => {
        const questions = await generateQuestions(s.ai, spec, []);
        return { questions, scheme: questions.length ? await answerKey(s.ai, spec, questions) : [] };
      },
      sendMail: s.email,
      ip,
      now,
      siteUrl: s.siteUrl,
      apiBase: s.apiBase,
      fileLink: s.fileLink,
      siteLive: () => liveBundle(s.db),
      profiles: new SupabaseProfiles(s.db),
      paperMaker: (teacherId) => paperMakerAccess(teacherId, { repo: s.repo, store: papers, now }),
      syllabus: async (board, standard, subject) => {
        const cached = await papers.cachedTopics(board, standard, subject);
        if (cached) return cached;
        const topics = await syllabusTopics(s.ai, board, standard, subject);
        if (topics.length) await papers.saveTopics(board, standard, subject, topics);
        return topics;
      },
      outline: outlineFn(s.ai, papers),
      loginLink: (contactId) => loginLinkFor(users, contactId, "app", s.siteUrl, now),
      checkedLink: (copyId) => linkForView(copyId, s.checked),
      copyLink: (copyId) => checkedLink(copyId, s.checked),
    });
    return new Response(JSON.stringify(out), { headers: h });
  } catch (e) {
    if (e instanceof AuthError) {
      return new Response(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }), { status: e.status, headers: h });
    }
    console.error("account", e);
    return new Response('{"error":"Something went wrong. Please try again."}', { status: 500, headers: h });
  }
});
