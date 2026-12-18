// Applies what admins published in the Admin page to every page as it's served: edits to elements (by data-e),
// the page's look (colours, fonts, custom CSS), a banner, word changes, redirects and maintenance mode. The live
// state comes from Supabase (account function, "site_live") and is kept for 30 seconds in each worker.
// The Admin page itself is never changed, so a bad edit can always be undone from it.

// Cloudflare's HTMLRewriter (built into the Workers runtime), the parts used here.
interface RwElement {
  setInnerContent(c: string, o?: { html?: boolean }): void;
  setAttribute(n: string, v: string): void;
  getAttribute(n: string): string | null;
  removeAttribute(n: string): void;
  remove(): void;
  append(c: string, o?: { html?: boolean }): void;
  prepend(c: string, o?: { html?: boolean }): void;
  onEndTag(fn: () => void): void;
}
interface RwText {
  text: string;
  lastInTextNode: boolean;
  remove(): void;
  replace(c: string, o?: { html?: boolean }): void;
}
interface Rewriter {
  on(sel: string, h: { element?(e: RwElement): void; text?(t: RwText): void }): Rewriter;
  onDocument(h: { text?(t: RwText): void }): Rewriter;
  transform(r: Response): Response;
}
declare const HTMLRewriter: { new (): Rewriter };

export interface SiteEnv {
  ASSETS: { fetch(req: Request): Promise<Response> };
  FILES_API: string; // https://<project-ref>.supabase.co/functions/v1
}

type Kind = "text" | "html" | "href" | "src" | "alt" | "style" | "hide" | "content";
interface Edit {
  key: string;
  kind: Kind;
  value: unknown;
}
interface Word {
  from: string;
  to: string;
  where: "site" | "apps" | "both";
  whole?: boolean;
}
export interface Bundle {
  v: string;
  pages: Record<string, Edit[]>;
  look?: { vars?: Record<string, string>; fonts?: { display?: string; body?: string } } | null;
  css?: string | null;
  banner?: {
    on: boolean;
    text: string;
    link: string | null;
    link_text: string;
    bg: string;
    fg: string;
    where: "site" | "apps" | "both";
    dismissible: boolean;
  } | null;
  maintenance?: { on: boolean; title: string; text: string; where: "site" | "everything" } | null;
  words?: Word[] | null;
  redirects?: { from: string; to: string; code: number }[] | null;
  /** Prices and limits as shown ("₹169"), when an admin changed any; filled into <span data-cfg=…>. */
  cfg?: Record<string, string> | null;
}

const EMPTY: Bundle = { v: "0", pages: {} };
let cache: { at: number; bundle: Bundle } | null = null;
const TTL = 30_000;

/** The published state (kept 30 seconds; the last good copy is used if Supabase doesn't answer). */
export async function bundle(env: SiteEnv): Promise<Bundle> {
  if (cache && Date.now() - cache.at < TTL) return cache.bundle;
  try {
    const res = await fetch(`${env.FILES_API}/account`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://flairbary.in" },
      body: JSON.stringify({ action: "site_live" }),
    });
    if (!res.ok) throw new Error(`site_live ${res.status}`);
    cache = { at: Date.now(), bundle: await res.json() as Bundle };
  } catch (e) {
    console.error("site bundle", e);
    cache = { at: Date.now() - TTL + 5_000, bundle: cache?.bundle ?? EMPTY }; // try again in 5 seconds
  }
  return cache.bundle;
}

/** Pages people sign in to (dashboards, scanner); the rest of the site is public pages. */
const APPS = new Set(["app.html", "login.html", "class.html", "scan.html", "review.html", "dashboard.html"]);
const NEVER = new Set(["admin.html"]);

/** "/teachers" or "/teachers.html" → "teachers.html"; "/" → "index.html". */
export function pageOf(path: string): string {
  const p = decodeURIComponent(path).replace(/^\/+|\/+$/g, "");
  if (!p) return "index.html";
  const last = p.split("/").pop()!;
  return last.endsWith(".html") ? last : `${last}.html`;
}

export const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function maintenancePage(m: NonNullable<Bundle["maintenance"]>): Response {
  const html =
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escHtml(m.title)} – Flairbary</title>
<style>body{margin:0;font:18px/1.55 system-ui,sans-serif;background:#f1fbfc;color:#08313f;display:grid;place-items:center;min-height:100vh}
main{max-width:520px;padding:28px}h1{font-size:30px;margin:0 0 10px}</style></head>
<body><main><h1>${escHtml(m.title)}</h1><p>${escHtml(m.text).replace(/\n/g, "<br>")}</p></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "600" },
  });
}

/** The script that changes words in text added later by the page's own scripts (dashboards). */
export function wordsScript(words: Word[]): string {
  const list = JSON.stringify(words.map((w) => [w.from, w.to, Boolean(w.whole)])).replace(/</g, "\\u003c");
  return `<script>(function(){var W=${list};if(!W.length)return;var esc=function(s){return s.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&")};
var R=W.map(function(w){return [new RegExp(w[2]?"(^|[^\\\\p{L}\\\\p{N}])"+esc(w[0])+"(?![\\\\p{L}\\\\p{N}])":esc(w[0]),"gu"),w[1],w[2]]});
var done=new WeakMap();function fix(n){if(done.get(n)===n.data)return;var p=n.parentNode;if(!p||/^(SCRIPT|STYLE|TEXTAREA|CODE)$/.test(p.nodeName)||p.isContentEditable)return;
var s=n.data,t=s;for(var i=0;i<R.length;i++){t=R[i][2]?t.replace(R[i][0],function(m,a){return a+R[i][1]}):t.replace(R[i][0],R[i][1])}
if(t!==s)n.data=t;done.set(n,n.data)}function walk(r){var w=document.createTreeWalker(r,4),n;while((n=w.nextNode()))fix(n)}
function go(){walk(document.body);new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==="characterData")fix(m.target);else m.addedNodes.forEach(function(a){if(a.nodeType===3)fix(a);else if(a.nodeType===1)walk(a)})})}).observe(document.body,{subtree:true,childList:true,characterData:true});
document.title=(function(s){for(var i=0;i<R.length;i++)s=s.replace(R[i][0],R[i][1]);return s})(document.title)}
if(document.body)go();else document.addEventListener("DOMContentLoaded",go)})();</script>`;
}

/** Fills prices and limits into <span data-cfg> that the page's own scripts add (plan cards, dashboards). */
export function cfgScript(cfg: Record<string, string>): string {
  const data = JSON.stringify(cfg).replace(/</g, "\\u003c");
  return `<script>(function(){var C=${data};function f(r){r.querySelectorAll("[data-cfg]").forEach(function(e){var v=C[e.getAttribute("data-cfg")];if(v!=null&&e.textContent!==v)e.textContent=v})}
function go(){f(document);new MutationObserver(function(ms){ms.forEach(function(m){m.addedNodes.forEach(function(a){if(a.nodeType===1){if(a.matches("[data-cfg]"))f(a.parentNode||document);else f(a)}})})}).observe(document.body,{subtree:true,childList:true})}
if(document.body)go();else document.addEventListener("DOMContentLoaded",go)})();</script>`;
}

export function bannerHtml(b: NonNullable<Bundle["banner"]>, v: string): string {
  const id = `fbb-${v}`;
  const link = b.link
    ? ` <a href="${escHtml(b.link)}" style="color:inherit;text-decoration:underline;font-weight:700">${
      escHtml(b.link_text || "Read more")
    }</a>`
    : "";
  const close = b.dismissible
    ? `<button type="button" aria-label="Close" onclick="try{sessionStorage.setItem('${id}','1')}catch(e){};this.parentNode.remove()" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:0;color:inherit;font-size:22px;line-height:1;cursor:pointer">×</button>`
    : "";
  return `<div id="fb-banner" style="position:relative;z-index:60;background:${b.bg};color:${b.fg};padding:10px 44px;text-align:center;font:600 15px/1.45 system-ui,sans-serif">${b.text}${link}${close}</div>` +
    (b.dismissible
      ? `<script>try{if(sessionStorage.getItem('${id}')){var x=document.getElementById('fb-banner');x&&x.remove()}}catch(e){}</script>`
      : "");
}

export function lookCss(look: Bundle["look"], css: string | null | undefined): string {
  const vars = Object.entries(look?.vars ?? {}).map(([k, v]) => `${k}:${v}`);
  const f = look?.fonts ?? {};
  if (f.display) vars.push(`--display:"${f.display}",system-ui,sans-serif`);
  if (f.body) vars.push(`--body:"${f.body}",system-ui,sans-serif`);
  const fonts = [f.display, f.body].filter(Boolean) as string[];
  const link = fonts.length
    ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${
      fonts.map((x) => `family=${encodeURIComponent(x).replace(/%20/g, "+")}:wght@400;600;700;800`).join("&")
    }&display=swap">`
    : "";
  const body = `${vars.length ? `:root{${vars.join(";")}}` : ""}${css ?? ""}`.replace(/<\/?style/gi, "");
  return `${link}${body ? `<style id="fb-look">${body}</style>` : ""}`;
}

/** Changes words in the page's own text (outside scripts and styles), as the HTML streams. */
function wordReplacer(words: Word[]) {
  const rules = words.map((w) => {
    const from = escHtml(w.from).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return {
      re: new RegExp(w.whole ? `(^|[^\\p{L}\\p{N}])${from}(?![\\p{L}\\p{N}])` : from, "gu"),
      to: escHtml(w.to),
      whole: Boolean(w.whole),
    };
  });
  return (s: string) =>
    rules.reduce((t, r) => r.whole ? t.replace(r.re, (_m, a) => a + r.to) : t.replace(r.re, r.to), s);
}

/** Applies one edit to an element (the same rules as the Admin page's preview). */
function apply(el: RwElement, e: Edit, preview: boolean) {
  const v = e.value;
  switch (e.kind) {
    case "text":
    case "html":
      el.setInnerContent(String(v ?? ""), { html: true });
      break;
    case "href":
    case "src":
    case "alt":
    case "content":
      el.setAttribute(e.kind, String(v ?? ""));
      if (e.kind === "src") el.removeAttribute("srcset");
      break;
    case "style":
      el.setAttribute("style", `${el.getAttribute("style") ?? ""};${String(v ?? "")}`);
      break;
    case "hide":
      if (preview) el.setAttribute("data-fb-hidden", "1");
      else el.remove();
      break;
  }
}

/**
 * The website: redirects, maintenance, picture files, and published edits on HTML pages. Returns null when the
 * request isn't for the site (the caller handles /api and /files).
 */
export async function serveSite(req: Request, env: SiteEnv, url: URL): Promise<Response> {
  const page = pageOf(url.pathname);
  if (NEVER.has(page)) return env.ASSETS.fetch(req);
  const b = await bundle(env);

  for (const r of b.redirects ?? []) {
    if (url.pathname === r.from || url.pathname === `${r.from}.html` || `${url.pathname}.html` === r.from) {
      return Response.redirect(new URL(r.to, url).toString(), r.code === 302 ? 302 : 301);
    }
  }
  const isApp = APPS.has(page);
  const m = b.maintenance;
  const preview = url.searchParams.has("fb_edit");
  if (m?.on && !preview && (!isApp || m.where === "everything") && req.method === "GET") return maintenancePage(m);

  const res = await env.ASSETS.fetch(req);
  if (!(res.headers.get("content-type") ?? "").includes("text/html")) return res;

  const edits = isApp ? [] : [...(b.pages["*"] ?? []), ...(b.pages[page] ?? [])];
  const words = (b.words ?? []).filter((w) => w.where === "both" || w.where === (isApp ? "apps" : "site"));
  const banner = b.banner?.on && (b.banner.where === "both" || b.banner.where === (isApp ? "apps" : "site"))
    ? b.banner
    : null;
  const look = lookCss(b.look, b.css);
  const cfg = b.cfg ?? null;
  if (!edits.length && !words.length && !banner && !look && !cfg) return res;

  let rw = new HTMLRewriter();
  if (cfg) {
    rw = rw.on("[data-cfg]", {
      element(el) {
        const v = cfg[el.getAttribute("data-cfg") ?? ""];
        if (v !== undefined) el.setInnerContent(escHtml(v), { html: true });
      },
    }).on("body", { element: (el) => el.append(cfgScript(cfg), { html: true }) });
  }
  for (const e of edits) {
    if (e.key === "title") rw = rw.on("title", { element: (el) => apply(el, e, preview) });
    else if (e.key === "description") {
      rw = rw.on('meta[name="description"]', { element: (el) => apply(el, e, preview) });
    } else rw = rw.on(`[data-e="${e.key}"]`, { element: (el) => apply(el, e, preview) });
  }
  if (look) rw = rw.on("head", { element: (el) => el.append(look, { html: true }) });
  if (banner && !preview) rw = rw.on("body", { element: (el) => el.prepend(bannerHtml(banner, b.v), { html: true }) });
  if (words.length && !preview) {
    const fix = wordReplacer(words);
    let raw = 0; // inside script, style or textarea
    let buf = "";
    rw = rw.on("script, style, textarea", {
      element(el) {
        raw++;
        el.onEndTag(() => {
          raw--;
        });
      },
    }).onDocument({
      text(t) {
        if (raw > 0) return;
        if (!t.lastInTextNode) {
          buf += t.text;
          t.remove();
          return;
        }
        const all = buf + t.text;
        buf = "";
        const out = fix(all);
        if (out !== all || all !== t.text) t.replace(out, { html: true });
      },
    }).on("body", { element: (el) => el.append(wordsScript(words), { html: true }) });
  }
  const out = rw.transform(res);
  const h = new Headers(out.headers);
  h.set("cache-control", "no-cache");
  return new Response(out.body, { status: out.status, headers: h });
}

/** Pictures uploaded in the editor (Supabase storage, public bucket "site"), kept a day at the edge. */
export async function serveMedia(
  _req: Request,
  env: SiteEnv,
  url: URL,
  ctx?: { waitUntil(p: Promise<unknown>): void },
) {
  const path = url.pathname.slice("/media/".length);
  if (!/^[a-z0-9-]{8,64}\.(png|jpe?g|webp|gif)$/i.test(path)) return new Response("Not found", { status: 404 });
  const cacheKey = new Request(url.toString(), { method: "GET" });
  const c = (caches as unknown as { default: Cache }).default;
  const hit = await c.match(cacheKey);
  if (hit) return hit;
  const origin = env.FILES_API.replace(/\/functions\/v1\/?$/, "");
  const res = await fetch(`${origin}/storage/v1/object/public/site/media/${path}`);
  if (!res.ok) return new Response("Not found", { status: 404 });
  const out = new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "image/jpeg",
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
  ctx?.waitUntil(c.put(cacheKey, out.clone()));
  return out;
}
