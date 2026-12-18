// Admin API for website/admin.html: POST {t: session token, action, ...}; admins sign in with email and password.

import { refreshConfig } from "../_shared/config.ts";
import { adminAction, AdminError } from "../_shared/admin_api.ts";
import { env, services } from "../_shared/env.ts";
import { AuthError } from "../_shared/user_auth.ts";
import { SiteError } from "../_shared/site_edit.ts";
import { ConfigError } from "../_shared/config.ts";
import { MessagesError } from "../_shared/messages_admin.ts";
import { DataError } from "../_shared/data_admin.ts";
import { OpsError } from "../_shared/ops_admin.ts";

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
    const out = await adminAction(String(body.t ?? ""), String(body.action ?? ""), body, {
      db: s.db,
      admins: s.admins,
      trial: { repo: s.repo, trials: s.trials, scans: s.scans, siteUrl: s.siteUrl, apiBase: s.apiBase, staff: s.staff },
      bootstrap: { email: Deno.env.get("ADMIN_EMAIL"), password: Deno.env.get("ADMIN_PASSWORD") },
      drive: s.driveSettings,
      driveClientId: Deno.env.get("GOOGLE_OAUTH_CLIENT_ID") ?? "",
      supabaseUrl: env("SUPABASE_URL"),
      now: new Date(),
    });
    return new Response(JSON.stringify(out), { headers: h });
  } catch (e) {
    if (
      e instanceof AdminError || e instanceof AuthError || e instanceof SiteError || e instanceof ConfigError ||
      e instanceof MessagesError || e instanceof DataError || e instanceof OpsError
    ) {
      return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers: h });
    }
    console.error("admin", e);
    return new Response('{"error":"Something went wrong."}', { status: 500, headers: h });
  }
});
