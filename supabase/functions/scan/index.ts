// Flairbary Scan API for website/scan.html and website/review.html: POST {t: token, action, ...}.
// The token is a scan link (3 days, can be forwarded) or a check-and-fix link (teacher only).

import { refreshConfig } from "../_shared/config.ts";
import { hashToken } from "../_shared/accounts.ts";
import { services } from "../_shared/env.ts";
import { scanAction, ScanError } from "../_shared/scan_api.ts";
import { SupabaseScans } from "../_shared/supabase_scan.ts";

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
  const scans = new SupabaseScans(s.db);
  const found = await scans.findByToken(await hashToken(token));
  if (!found) return new Response('{"error":"expired"}', { status: 401, headers: h });
  try {
    const out = await scanAction(found, String(body.action ?? ""), body, {
      scans,
      repo: s.repo,
      accounts: s.accounts,
      ai: s.ai,
      now: new Date(),
    });
    return new Response(JSON.stringify(out), { headers: h });
  } catch (e) {
    if (e instanceof ScanError) {
      return new Response(JSON.stringify({ error: e.message }), { status: e.status, headers: h });
    }
    console.error("scan", e);
    return new Response('{"error":"Something went wrong. Please try again."}', { status: 500, headers: h });
  }
});
