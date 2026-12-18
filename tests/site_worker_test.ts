// The Cloudflare worker's site part: published edits, look, banner, words, redirects and maintenance applied to the
// pages it serves (with an HTMLRewriter built for Deno standing in for Cloudflare's).

import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import { HTMLRewriter } from "npm:@worker-tools/html-rewriter@0.1.0-pre.19/base64";
(globalThis as unknown as { HTMLRewriter: unknown }).HTMLRewriter = HTMLRewriter;
const { pageOf, serveSite } = await import("../cloudflare/site.ts");

const PAGE = `<!DOCTYPE html><html><head><title data-e="title">Flairbary</title>
<meta data-e="description" name="description" content="old"></head>
<body><main data-e="aaaaaaaa"><h1 data-e="11111111">Checked on WhatsApp</h1>
<p data-e="22222222">Call +91 98205 43299 today</p><a data-e="33333333" href="/old.html">Go</a>
<img data-e="44444444" src="a.png" srcset="a2.png 2x"><section data-e="55555555">Secret</section>
<script>var phone = "98205 43299";</script></main></body></html>`;

let bundleNow: unknown = { v: "1", pages: {} };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  if (String(input).endsWith("/account")) return new Response(JSON.stringify(bundleNow), { status: 200 });
  return realFetch(input);
}) as typeof fetch;

const env = {
  FILES_API: "https://x.supabase.co/functions/v1",
  ASSETS: {
    fetch: async (req: Request) => {
      const p = new URL(req.url).pathname;
      if (p.endsWith(".css")) return new Response("body{}", { headers: { "content-type": "text/css" } });
      return new Response(PAGE.replace("Flairbary", p.includes("admin") ? "Admin" : "Flairbary"), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  },
};
let t = 0;
async function get(path: string, b: unknown) {
  bundleNow = b;
  // a new copy of the module's 30-second cache each time: move the clock on
  t += 60_000;
  const now = Date.now;
  Date.now = () => now() + t;
  try {
    const url = new URL(`https://flairbary.in${path}`);
    return await serveSite(new Request(url), env, url);
  } finally {
    Date.now = now;
  }
}

Deno.test("worker: page names", () => {
  assertEquals([pageOf("/"), pageOf("/teachers"), pageOf("/teachers.html"), pageOf("/a/b/")], [
    "index.html",
    "teachers.html",
    "teachers.html",
    "b.html",
  ]);
});

Deno.test("worker: published edits on the page and on every page", async () => {
  const html = await (await get("/", {
    v: "2",
    pages: {
      "index.html": [
        { key: "11111111", kind: "text", value: "Checked <b>tonight</b>" },
        { key: "33333333", kind: "href", value: "/teachers.html" },
        { key: "44444444", kind: "src", value: "/media/abcdef12.png" },
        { key: "55555555", kind: "hide", value: true },
        { key: "title", kind: "text", value: "New title" },
        { key: "description", kind: "content", value: "New description" },
        { key: "22222222", kind: "style", value: "color: red" },
      ],
      "*": [{ key: "33333333", kind: "text", value: "Start" }],
      "teachers.html": [{ key: "11111111", kind: "text", value: "Not this page" }],
    },
  })).text();
  assert(html.includes('<h1 data-e="11111111">Checked <b>tonight</b></h1>'));
  assert(html.includes('href="/teachers.html"') && html.includes(">Start</a>"));
  assert(html.includes('src="/media/abcdef12.png"') && !html.includes("srcset"));
  assert(!html.includes("Secret"));
  assert(html.includes('<title data-e="title">New title</title>') && html.includes('content="New description"'));
  assert(html.includes('style=";color: red"'));
  assert(!html.includes("Not this page"));

  // In the Admin page's editor (fb_edit), hidden parts stay, marked, so they can be shown again.
  const edit = await (await get("/?fb_edit=1", {
    v: "3",
    pages: { "index.html": [{ key: "55555555", kind: "hide", value: true }] },
  })).text();
  assert(edit.includes('data-fb-hidden="1"') && edit.includes("Secret"));
});

Deno.test("worker: look, banner and words; never the Admin page", async () => {
  const b = {
    v: "4",
    pages: { "index.html": [{ key: "11111111", kind: "text", value: "Edited" }] },
    look: { vars: { "--sea": "#102030" }, fonts: { display: "Poppins" } },
    css: "h1{letter-spacing:1px}",
    banner: {
      on: true,
      text: "Exams week: <b>free</b> checking",
      link: "/parents.html",
      link_text: "See plans",
      bg: "#ffb21e",
      fg: "#08313f",
      where: "site",
      dismissible: true,
    },
    words: [{ from: "98205 43299", to: "98200 00000", where: "both", whole: false }],
  };
  const html = await (await get("/", b)).text();
  assert(html.includes(':root{--sea:#102030;--display:"Poppins",system-ui,sans-serif}h1{letter-spacing:1px}'));
  assert(html.includes("family=Poppins:wght@400;600;700;800"));
  assert(html.includes("Exams week: <b>free</b> checking") && html.includes('href="/parents.html"'));
  assert(html.includes("Call +91 98200 00000 today"));
  assert(html.includes('var phone = "98205 43299"')); // scripts are left alone
  assert(html.includes("new MutationObserver")); // and text added later by scripts is changed too

  // The Admin page is never changed.
  const admin = await (await get("/admin.html", b)).text();
  assert(!admin.includes("fb-look") && !admin.includes("fb-banner") && admin.includes("98205 43299"));
  // Sign-in pages get the look, the words and an "apps" banner only; no element edits.
  const app = await (await get("/app.html", { ...b, banner: { ...b.banner, where: "apps" } })).text();
  assert(app.includes("fb-look") && app.includes("fb-banner") && app.includes("Checked on WhatsApp"));
});

Deno.test("worker: redirects and maintenance", async () => {
  const r = await get("/old-plans", {
    v: "5",
    pages: {},
    redirects: [{ from: "/old-plans", to: "/parents.html", code: 301 }],
  });
  assertEquals([r.status, r.headers.get("location")], [301, "https://flairbary.in/parents.html"]);
  const m = { on: true, title: "Back soon", text: "Updating <now>", where: "site" };
  const down = await get("/teachers", { v: "6", pages: {}, maintenance: m });
  assertEquals(down.status, 503);
  assert((await down.text()).includes("Updating &lt;now&gt;"));
  assertEquals((await get("/app.html", { v: "7", pages: {}, maintenance: m })).status, 200); // sign-in pages stay up
  assertEquals((await get("/app.html", { v: "8", pages: {}, maintenance: { ...m, where: "everything" } })).status, 503);
  assertEquals(
    (await get("/admin.html", { v: "9", pages: {}, maintenance: { ...m, where: "everything" } })).status,
    200,
  );
  assertEquals((await get("/?fb_edit=1", { v: "10", pages: {}, maintenance: m })).status, 200); // the editor's preview
});
