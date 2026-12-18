// Editing the website from the Admin page: cleaning what's typed, drafts, publishing, releases and rolling back.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import {
  cleanHtml,
  cleanSetting,
  cleanStyle,
  discardDrafts,
  liveBundle,
  publish,
  rollback,
  safeUrl,
  saveEdit,
  saveSetting,
  siteState,
} from "../supabase/functions/_shared/site_edit.ts";
import { MemDb } from "./memory_db.ts";

const NOW = new Date("2026-12-18T10:00:00Z");
const A = "00000000-0000-4000-8000-000000000001";

Deno.test("site edits: only safe HTML, links and styles", () => {
  assertEquals(
    cleanHtml('Hi <b onclick="x()">there</b><script>alert(1)</script> <img src=x onerror=y>', "inline"),
    "Hi <b>there</b> ",
  );
  assertEquals(
    cleanHtml('<a href="javascript:alert(1)">x</a><a href="/teachers.html" target="_blank">t</a>', "inline"),
    '<a>x</a><a href="/teachers.html" target="_blank" rel="noopener">t</a>',
  );
  assertEquals(
    cleanHtml('<p style="color:red;position:fixed">a < b</p>', "block"),
    '<p style="color: red">a &lt; b</p>',
  );
  assertEquals(
    cleanHtml(
      '<iframe src="https://evil.example/x"></iframe><iframe src="https://www.youtube.com/embed/abc" allowfullscreen></iframe>',
      "block",
    ),
    '<iframe src="https://www.youtube.com/embed/abc" allowfullscreen></iframe>',
  );
  assertEquals(
    cleanStyle("color: #fff; background: url(x); font-size: 20px; behavior: x"),
    "color: #fff; font-size: 20px",
  );
  assertEquals([safeUrl("javascript:1"), safeUrl("//evil.com"), safeUrl("tel:+919820543299"), safeUrl("faq.html")], [
    null,
    null,
    "tel:+919820543299",
    "faq.html",
  ]);
  assertEquals(cleanSetting("css", "h1{color:red}"), "h1{color:red}");
  assert(rejectsSync(() => cleanSetting("css", "</style><script>")));
  assert(rejectsSync(() => cleanSetting("redirects", [{ from: "/api/x", to: "/" }])));
  assert(rejectsSync(() => cleanSetting("look", { vars: { "--sea": "red; }" } })));
  assertEquals(cleanSetting("words", [{ from: " ", to: "x" }, { from: "Teacher Pro", to: "Teacher Plus" }]), [
    { from: "Teacher Pro", to: "Teacher Plus", where: "both", whole: false },
  ]);
});

function rejectsSync(fn: () => unknown) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

Deno.test("site edits: drafts, publish, releases, rollback, discard", async () => {
  const db = new MemDb() as never as Parameters<typeof saveEdit>[0];
  const mem = db as unknown as MemDb;
  await rejects(() => saveEdit(db, A, { page: "../x", key: "11111111", kind: "text", value: "x" }, NOW));
  await saveEdit(db, A, {
    page: "index.html",
    key: "11111111",
    kind: "text",
    value: "New <b>heading</b>",
    original: "Old",
  }, NOW);
  await saveEdit(db, A, { page: "*", key: "22222222", kind: "href", value: "/faq.html" }, NOW);
  await saveSetting(db, A, "banner", { on: true, text: "Hello", bg: "#ffb21e", fg: "#08313f" }, NOW);
  await rejects(
    () => saveEdit(db, A, { page: "index.html", key: "33333333", kind: "href", value: "javascript:x" }, NOW),
    /can't be used/,
  );

  // Nothing is live before publishing.
  assertEquals((await liveBundle(db)).pages, {});
  const p1 = await publish(db, A, "First", NOW);
  assertEquals(p1.changes, 3);
  let live = await liveBundle(db) as { v: string; pages: Record<string, unknown[]>; banner: { on: boolean } };
  assertEquals(live.pages["index.html"], [{ key: "11111111", kind: "text", value: "New <b>heading</b>" }]);
  assertEquals(live.pages["*"], [{ key: "22222222", kind: "href", value: "/faq.html" }]);
  assert(live.banner.on && live.v !== "0");
  await rejects(() => publish(db, A, "", NOW), /nothing new/);

  // A second change, then back to the original for the link.
  await saveEdit(db, A, { page: "index.html", key: "11111111", kind: "text", value: "Second" }, NOW);
  await saveEdit(db, A, { page: "*", key: "22222222", kind: "href", value: null }, NOW);
  assertEquals((await liveBundle(db)).pages["index.html"], [{
    key: "11111111",
    kind: "text",
    value: "New <b>heading</b>",
  }]);
  const p2 = await publish(db, A, "Second", NOW);
  live = await liveBundle(db) as typeof live;
  assertEquals([live.pages["index.html"], live.pages["*"]], [
    [{ key: "11111111", kind: "text", value: "Second" }],
    undefined,
  ]);

  // Roll back to the first release; drafts survive a rollback; release 0 is the site as built.
  await saveEdit(db, A, { page: "index.html", key: "44444444", kind: "hide", value: true }, NOW);
  await rollback(db, A, p1.release, NOW);
  live = await liveBundle(db) as typeof live;
  assertEquals(live.pages["index.html"], [{ key: "11111111", kind: "text", value: "New <b>heading</b>" }]);
  assertEquals(live.pages["*"], [{ key: "22222222", kind: "href", value: "/faq.html" }]);
  assert((await siteState(db)).edits.some((e) => e.key === "44444444" && e.has_draft));
  await discardDrafts(db, null);
  assert(!(await siteState(db)).edits.some((e) => e.has_draft));
  await rollback(db, A, 0, NOW);
  live = await liveBundle(db) as typeof live;
  assertEquals([live.pages, live.banner], [{}, undefined]);
  assertEquals((await siteState(db)).releases.length, 4);
  assert(p2.release > p1.release && mem.tables.site_releases.length === 4);
});
