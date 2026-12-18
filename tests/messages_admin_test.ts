// WhatsApp messages changed from the Admin page: placeholders kept, used by t(), back to the original, undo.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { messagesView, restoreMessage, saveMessage } from "../supabase/functions/_shared/messages_admin.ts";
import { t } from "../supabase/functions/_shared/i18n.ts";
import { setOverrides } from "../supabase/functions/_shared/text_overrides.ts";
import { MemDb } from "./memory_db.ts";

const NOW = new Date("2026-12-18T10:00:00Z");

Deno.test("messages: an admin's wording, placeholders kept, back to the original", async () => {
  const db = new MemDb() as never;
  const view = await messagesView(db);
  const m = view.messages.find((x) => x.key === "pro_link")!;
  assertEquals(m.vars, ["url"]);
  assert(m.original.mr && m.original.hi);

  await rejects(() => saveMessage(db, "en", "pro_link", "Teacher Pro, no link", NOW), /Keep \{url\}/);
  await rejects(() => saveMessage(db, "en", "pro_link", "Pro {url} for {child}", NOW), /isn't filled in/);
  await rejects(() => saveMessage(db, "xx", "pro_link", "x {url}", NOW), /No such/);
  const out = await saveMessage(db, "en", "pro_link", "Teacher Pro at {$price.teacher_pro}: {url}", NOW);
  assertEquals(out.before, null);
  assertEquals(t("en", "pro_link", { url: "https://x" }), "Teacher Pro at ₹499: https://x");
  assert(t("mr", "pro_link", { url: "u" }).includes("महिना")); // Marathi keeps its own wording

  // A Marathi wording; English undone (back to what was there before), then Marathi back to the original.
  await saveMessage(db, "mr", "pro_link", "टीचर प्रो {url}", NOW);
  assertEquals(t("mr", "pro_link", { url: "u" }), "टीचर प्रो u");
  await restoreMessage(db, "en", "pro_link", out.before, NOW);
  assert(t("en", "pro_link", { url: "u" }).startsWith("Teacher Pro: ₹499/month"));
  await saveMessage(db, "mr", "pro_link", null, NOW);
  assert(t("mr", "pro_link", { url: "u" }).includes("महिना"));
  setOverrides({});
});
