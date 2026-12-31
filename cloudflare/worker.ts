// flairbary.in on Cloudflare: serves the website, /api/<name> (passes the admin and class page requests to the
// Supabase functions, so the pages need no other address), and /files/<signed token> downloads of copies kept in
// Google Drive.
// The token is signed by Supabase with FILES_SIGNING_KEY; the file is streamed straight from Drive, so downloads
// use neither Supabase's data allowance nor any paid service.
// /c/<code> opens a pen-checked copy (a short link in WhatsApp reports): Supabase says where it is kept.

import { goTarget } from "./golink.ts";
import { verifyFileToken } from "../supabase/functions/_shared/files.ts";
import { serveMedia, serveSite } from "./site.ts";

interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  FILES_SIGNING_KEY: string;
  FILES_API: string; // https://<project-ref>.supabase.co/functions/v1
}

let cached: { token: string; until: number } | null = null;

async function driveToken(env: Env, fresh = false): Promise<string> {
  if (!fresh && cached && cached.until > Date.now() + 60_000) return cached.token;
  const res = await fetch(`${env.FILES_API}/drive-connect`, {
    method: "POST",
    headers: { "x-files-key": env.FILES_SIGNING_KEY },
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const j = await res.json() as { access_token: string; expires_in: number };
  cached = { token: j.access_token, until: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

function page(status: number, title: string, text: string): Response {
  const html =
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title} – Flairbary</title>
<style>body{margin:0;font:18px/1.5 system-ui,sans-serif;background:#f1fbfc;color:#08313f;display:grid;place-items:center;min-height:100vh}
main{max-width:460px;padding:28px}h1{font-size:28px;margin:0 0 8px}a{color:#077b90}</style></head>
<body><main><h1>${title}</h1><p>${text}</p><p><a href="/">flairbary.in</a></p></main></body></html>`;
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

const API_NAMES = new Set(["admin", "class", "account"]);
const MAX_BODY = 64 * 1024;

/** Same-site API: only POST to the admin, class and account functions, small JSON bodies, nothing cached. */
async function api(req: Request, url: URL, env: Env): Promise<Response> {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  const name = url.pathname.slice(5).replace(/\/$/, "");
  if (!API_NAMES.has(name)) return json(404, { error: "not found" });
  if (req.method !== "POST") return json(405, { error: "method" });
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json(403, { error: "origin" });
  const body = await req.text();
  if (body.length > MAX_BODY) return json(413, { error: "too large" });
  try {
    const res = await fetch(`${env.FILES_API}/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://flairbary.in",
        "x-client-ip": req.headers.get("cf-connecting-ip") ?? "",
      },
      body,
    });
    return new Response(res.body, {
      status: res.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return json(502, { error: "Flairbary is not reachable right now. Please try again in a minute." });
  }
}

/** Streams a Drive file with this name; opens in the browser when `inline`. */
async function fromDrive(env: Env, fileId: string, name: string, inline: boolean): Promise<Response | null> {
  let token = await driveToken(env);
  const get = (t: string) =>
    fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { authorization: `Bearer ${t}` },
    });
  let res = await get(token);
  if (res.status === 401) {
    token = await driveToken(env, true);
    res = await get(token);
  }
  if (res.status === 404) return null;
  if (!res.ok || !res.body) throw new Error(`drive ${res.status}`);
  return fileResponse(res, name, inline);
}

function fileResponse(res: Response, rawName: string, inline: boolean): Response {
  const name = rawName.replace(/["\\\r\n]/g, "");
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${
        name.replace(/[^\x20-\x7e]/g, "_")
      }"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
}

const GONE = () =>
  page(
    404,
    "This copy is no longer kept",
    "Checked copies are kept for 30 days, or until the end of the school year when a parent on a plan chose to keep them. Send “copies” to Flairbary on WhatsApp to see the ones still kept.",
  );

/** flairbary.in/c/<code>: a pen-checked copy. */
async function shortLink(env: Env, code: string): Promise<Response> {
  if (!/^[2-9a-km-zA-HJ-NP-Z]{8,16}$/.test(code)) return GONE();
  try {
    const res = await fetch(`${env.FILES_API}/drive-connect?code=${code}`, {
      method: "POST",
      headers: { "x-files-key": env.FILES_SIGNING_KEY },
    });
    if (res.status === 404) return GONE();
    if (!res.ok) throw new Error(`lookup ${res.status}`);
    const f = await res.json() as { drive?: string; url?: string; name: string };
    if (f.drive) return (await fromDrive(env, f.drive, f.name, true)) ?? GONE();
    if (f.url) {
      const file = await fetch(f.url);
      if (file.status === 404 || file.status === 400) return GONE();
      if (!file.ok || !file.body) throw new Error(`storage ${file.status}`);
      return fileResponse(file, f.name, true);
    }
    return GONE();
  } catch (e) {
    console.error("short link", e);
    return page(503, "Please try again in a minute", "The checked copy couldn't be opened just now.");
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) return await api(req, url, env);
    if (url.pathname.startsWith("/c/")) return await shortLink(env, url.pathname.slice(3).replace(/\/$/, ""));
    if (url.pathname.startsWith("/go/")) {
      // A dashboard page from a WhatsApp message (golink.ts).
      const to = goTarget(url.pathname);
      return new Response(null, {
        status: 302,
        headers: { location: to ?? "/app.html", "cache-control": "no-store", "referrer-policy": "no-referrer" },
      });
    }
    if (url.pathname.startsWith("/media/")) return await serveMedia(req, env, url, ctx);
    // Pages: what admins published (edits, look, banner, words, redirects, maintenance). Never fails the page.
    if (!url.pathname.startsWith("/files/")) {
      try {
        return await serveSite(req, env, url);
      } catch (e) {
        console.error("site", e);
        return env.ASSETS.fetch(req);
      }
    }
    const claim = await verifyFileToken(env.FILES_SIGNING_KEY ?? "", url.pathname.slice(7), new Date());
    if (!claim) {
      return page(
        410,
        "This link has expired",
        "Download links work for 7 days. Send “copies” to Flairbary on WhatsApp for a new one.",
      );
    }
    try {
      let token = await driveToken(env);
      const get = (t: string) =>
        fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(claim.f)}?alt=media`, {
          headers: { authorization: `Bearer ${t}` },
        });
      let res = await get(token);
      if (res.status === 401) {
        token = await driveToken(env, true);
        res = await get(token);
      }
      if (res.status === 404) {
        return page(
          404,
          "This copy is no longer kept",
          "Copies are deleted after 30 days, or at the end of the school year when a parent chose to keep them.",
        );
      }
      if (!res.ok || !res.body) throw new Error(`drive ${res.status}`);
      const name = claim.n.replace(/["\\\r\n]/g, "");
      return new Response(res.body, {
        headers: {
          "content-type": res.headers.get("content-type") ?? "application/pdf",
          "content-disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          "cache-control": "private, no-store",
          "x-robots-tag": "noindex",
        },
      });
    } catch (e) {
      console.error("download", e);
      return page(503, "Please try again in a minute", "The copy could not be fetched right now.");
    }
  },
};
