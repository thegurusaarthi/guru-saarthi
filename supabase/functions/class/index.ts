// Class page API for website/class.html (free web trials): POST {t: class link token, action, ...}.

import { refreshConfig } from "../_shared/config.ts";
import { classAction, ClassError } from "../_shared/trials.ts";
import { services } from "../_shared/env.ts";
import { outlineFn } from "../_shared/lessonplan.ts";
import { syllabusTopics } from "../_shared/papermaker.ts";
import { SupabasePapers } from "../_shared/supabase_papers.ts";
import { SupabaseUsers } from "../_shared/supabase_users.ts";
import { newLoginLink } from "../_shared/user_auth.ts";
import { linkForView } from "../_shared/checked_store.ts";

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
  try {
    const out = await classAction(String(body.t ?? ""), String(body.action ?? ""), body, {
      repo: s.repo,
      trials: s.trials,
      scans: s.scans,
      now: new Date(),
      siteUrl: s.siteUrl,
      apiBase: s.apiBase,
      practice: s.practice,
      syllabus: async (board, standard, subject) => {
        const papers = new SupabasePapers(s.db);
        const cached = await papers.cachedTopics(board, standard, subject);
        if (cached) return cached;
        const topics = await syllabusTopics(s.ai, board, standard, subject);
        if (topics.length) await papers.saveTopics(board, standard, subject, topics);
        return topics;
      },
      outline: outlineFn(s.ai, new SupabasePapers(s.db)),
      loginLink: (contactId) => newLoginLink(new SupabaseUsers(s.db), contactId, "trial", s.siteUrl, new Date()),
      checkedLink: (copyId) => linkForView(copyId, s.checked),
    });
    return new Response(JSON.stringify(out), { headers: h });
  } catch (e) {
    if (e instanceof ClassError) {
      return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers: h });
    }
    console.error("class", e);
    return new Response('{"error":"Something went wrong. Please try again."}', { status: 500, headers: h });
  }
});
