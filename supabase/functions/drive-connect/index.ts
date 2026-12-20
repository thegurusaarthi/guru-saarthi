// Google Drive connection for Flairbary's own Drive.
//   GET  ?code=…&state=…  Google sends the owner back here after the one-time sign-in started on the admin page.
//   POST (header x-files-key)  a short-lived Drive access token for the Cloudflare download worker.
//   POST ?code=…  (same header)  what a short link (flairbary.in/c/<code>) opens: a pen-checked copy in Drive, or a
//                 one-minute link to it in Supabase storage; 404 when it is no longer kept.
// The refresh token goes straight into Supabase Vault; it is never shown or logged.

import { finishConnect } from "../_shared/drive.ts";
import { resolveCode } from "../_shared/checked_store.ts";
import { env, services } from "../_shared/env.ts";
import { sameKey } from "../_shared/files.ts";

Deno.serve(async (req) => {
  const s = services();
  const site = Deno.env.get("SITE_URL") ?? "https://flairbary.in";
  const back = (hash: string) => Response.redirect(`${site}/admin.html#${hash}`, 302);

  if (req.method === "POST") {
    const key = Deno.env.get("FILES_SIGNING_KEY") ?? "";
    if (!sameKey(req.headers.get("x-files-key") ?? "", key)) return new Response("forbidden", { status: 403 });
    const code = new URL(req.url).searchParams.get("code");
    if (code !== null) {
      try {
        const found = await resolveCode(code, s.checked);
        if (!found) return Response.json({ error: "gone" }, { status: 404 });
        return Response.json(found, { headers: { "cache-control": "no-store" } });
      } catch (e) {
        console.error("short link", e);
        return Response.json({ error: "lookup" }, { status: 503 });
      }
    }
    if (!s.drive) return new Response('{"error":"drive off"}', { status: 503 });
    try {
      const { token, expires_in } = await s.drive.accessToken();
      return Response.json({ access_token: token, expires_in }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      console.error("drive token", e);
      return new Response('{"error":"drive"}', { status: 503 });
    }
  }

  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") ?? "";
  if (url.searchParams.get("error")) return back("drive=cancelled");
  if (!code) return new Response("Not found", { status: 404 });
  // The admin page stored a one-time state just before sending the owner to Google.
  const saved = (await s.driveSettings.get("drive_oauth_state")) ?? "";
  const [nonce, until] = saved.split("|");
  await s.driveSettings.set("drive_oauth_state", null);
  if (!nonce || !sameKey(state, nonce) || Number(until) < Date.now()) return back("drive=expired");
  try {
    await finishConnect(
      s.driveSettings,
      env("GOOGLE_OAUTH_CLIENT_ID"),
      env("GOOGLE_OAUTH_CLIENT_SECRET"),
      `${env("SUPABASE_URL")}/functions/v1/drive-connect`,
      code,
    );
    return back("drive=connected");
  } catch (e) {
    console.error("drive connect", e);
    return back("drive=error");
  }
});
