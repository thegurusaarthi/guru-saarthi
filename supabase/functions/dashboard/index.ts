// Serves dashboard data for a private link: GET /dashboard?t=<token>.
// The token is checked against its stored hash and expiry; each token opens one teacher, one
// institution (Principal / HoD only) or one parent's children. No AI calls happen here.

import { refreshConfig } from "../_shared/config.ts";
import { hashToken } from "../_shared/accounts.ts";
import { institutionDashboard, parentDashboard, teacherDashboard } from "../_shared/dashboard.ts";
import { services } from "../_shared/env.ts";
import { checkedLink } from "../_shared/checked_store.ts";

const ALLOWED = (Deno.env.get("DASHBOARD_ORIGINS") ?? "https://flairbary.in,https://www.flairbary.in").split(",");

function cors(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED.includes(origin) ? origin : ALLOWED[0];
  return {
    "access-control-allow-origin": allow,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    vary: "origin",
  };
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "GET") return new Response('{"error":"method"}', { status: 405, headers });
  const token = new URL(req.url).searchParams.get("t") ?? "";
  if (!/^[0-9a-f]{48}$/.test(token)) return new Response('{"error":"link"}', { status: 400, headers });

  const s = services();

  await refreshConfig(s.db); // prices, limits and switches from the Admin page
  const { data: row } = await s.db.from("dashboard_tokens").select("kind, subject_id, expires_at")
    .eq("token_hash", await hashToken(token)).maybeSingle();
  if (!row || new Date(row.expires_at) < new Date()) {
    return new Response('{"error":"expired"}', { status: 401, headers });
  }
  const d = {
    repo: s.repo,
    accounts: s.accounts,
    now: new Date(),
    fileLink: s.fileLink,
    copyLink: (copyId: string) => checkedLink(copyId, s.checked),
  };
  const data = row.kind === "teacher"
    ? await teacherDashboard(row.subject_id, d)
    : row.kind === "institution"
    ? await institutionDashboard(row.subject_id, d)
    : await parentDashboard(row.subject_id, d);
  if (!data) return new Response('{"error":"not found"}', { status: 404, headers });
  return new Response(JSON.stringify(data), { headers });
});
