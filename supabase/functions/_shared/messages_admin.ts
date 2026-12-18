// The Admin page's "WhatsApp messages": every message the WhatsApp side sends, in each language, with the admins'
// own wording kept in app_settings ("texts"). A changed message must keep its {placeholders} (the child's name, a
// link…), or the message would go out without them.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { allMessages } from "./i18n.ts";
import { overrideOf, setOverrides } from "./text_overrides.ts";

export class MessagesError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const LANGS = ["en", "mr", "hi"];
/** {name}-style placeholders filled when the message is sent ({$…} price tokens are optional). */
export const placeholders = (s: string) => [...new Set([...s.matchAll(/\{([a-z_0-9]+)\}/g)].map((m) => m[1]))].sort();

async function readAll(db: SupabaseClient): Promise<Record<string, Record<string, string>>> {
  const { data, error } = await db.from("app_settings").select("value").eq("key", "texts").maybeSingle();
  if (error) throw new MessagesError(400, error.message);
  return data?.value ? JSON.parse(String(data.value)) : {};
}

export async function messagesView(db: SupabaseClient) {
  const saved = await readAll(db);
  setOverrides(saved);
  const all = allMessages();
  return {
    langs: LANGS,
    messages: Object.entries(all).map(([key, byLang]) => ({
      key,
      vars: placeholders(byLang.en ?? ""),
      original: byLang,
      now: Object.fromEntries(LANGS.map((l) => [l, overrideOf(l, key) ?? null])),
    })),
  };
}

/** Saves one message in one language (null: back to the original). Returns what was there before, for undo. */
export async function saveMessage(db: SupabaseClient, langIn: unknown, keyIn: unknown, textIn: unknown, now: Date) {
  const lang = String(langIn ?? "");
  const key = String(keyIn ?? "");
  const all = allMessages();
  if (!LANGS.includes(lang) || !all[key]) throw new MessagesError(400, "No such message.");
  const saved = await readAll(db);
  const before = saved[lang]?.[key] ?? null;
  if (textIn === null) {
    if (saved[lang]) delete saved[lang][key];
  } else {
    const text = String(textIn ?? "").replace(/\r\n/g, "\n").trim().slice(0, 4000);
    if (!text) throw new MessagesError(400, "Type the message, or use “Back to the original”.");
    const need = placeholders(all[key][lang as "en"] ?? all[key].en ?? "");
    const missing = need.filter((v) => !text.includes(`{${v}}`));
    if (missing.length) {
      throw new MessagesError(
        400,
        `Keep ${missing.map((v) => `{${v}}`).join(", ")}: it's filled in when the message is sent.`,
      );
    }
    const extra = placeholders(text).filter((v) => !need.includes(v));
    if (extra.length) {
      throw new MessagesError(
        400,
        `${extra.map((v) => `{${v}}`).join(", ")} isn't filled in for this message. Remove it.`,
      );
    }
    (saved[lang] ??= {})[key] = text;
  }
  await writeTexts(db, saved, now);
  return { before, after: textIn === null ? null : saved[lang][key] };
}

export async function writeTexts(db: SupabaseClient, saved: Record<string, Record<string, string>>, now: Date) {
  const r = await db.from("app_settings").upsert({
    key: "texts",
    value: JSON.stringify(saved),
    updated_at: now.toISOString(),
  }, {
    onConflict: "key",
  });
  if (r.error) throw new MessagesError(400, r.error.message);
  setOverrides(saved);
}

/** Puts one message back as it was before a change (undo from the activity log). */
export async function restoreMessage(db: SupabaseClient, lang: string, key: string, text: string | null, now: Date) {
  const saved = await readAll(db);
  if (text === null) delete saved[lang]?.[key];
  else (saved[lang] ??= {})[key] = text;
  await writeTexts(db, saved, now);
}
