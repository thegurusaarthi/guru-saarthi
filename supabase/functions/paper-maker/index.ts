// Paper Maker API for the private web page: POST {t: token, action, ...}.
// The token is a teacher's dashboard token (7 days). AI is used only to write topics, questions and keys, and a
// chapter's teaching notes for the lesson planner (once per chapter, then shared).

import { refreshConfig } from "../_shared/config.ts";
import { hashToken } from "../_shared/accounts.ts";
import { services } from "../_shared/env.ts";
import { outlineFn } from "../_shared/lessonplan.ts";
import { ApiError, paperMakerAction } from "../_shared/papermaker_api.ts";
import { SupabasePapers } from "../_shared/supabase_papers.ts";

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
  const token = String(body.t ?? "");
  if (!/^[0-9a-f]{48}$/.test(token)) return new Response('{"error":"link"}', { status: 400, headers: h });
  const s = services();
  await refreshConfig(s.db); // prices, limits and switches from the Admin page
  const { data: row } = await s.db.from("dashboard_tokens").select("kind, subject_id, expires_at")
    .eq("token_hash", await hashToken(token)).maybeSingle();
  if (!row || row.kind !== "teacher" || new Date(row.expires_at) < new Date()) {
    return new Response('{"error":"expired"}', { status: 401, headers: h });
  }
  try {
    const papers = new SupabasePapers(s.db);
    const out = await paperMakerAction(row.subject_id, String(body.action ?? ""), body, {
      repo: s.repo,
      accounts: s.accounts,
      store: papers,
      ai: s.ai,
      now: new Date(),
      practice: s.practice,
      outline: outlineFn(s.ai, papers),
      // A teacher's own figure picture, for the answer-key writer.
      readPicture: (path) => s.media.read(path),
    });
    return new Response(JSON.stringify(out), { headers: h });
  } catch (e) {
    if (e instanceof ApiError) {
      return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers: h });
    }
    console.error("paper-maker", e);
    return new Response('{"error":"Something went wrong. Please try again."}', { status: 500, headers: h });
  }
});
