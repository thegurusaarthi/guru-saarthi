// Editing the website from the Admin page: drafts of edits to any element of any page (by its data-e key, see
// website/editable.py), site-wide settings (look, custom CSS, banner, maintenance, words, redirects), publishing
// (drafts become live; a release keeps a copy of the whole live state, so any earlier release can be restored), and
// the live bundle the Cloudflare worker applies to each page as it serves it.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { configChanged, refreshConfig, shown } from "./config.ts";

export class SiteError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type EditKind = "text" | "html" | "href" | "src" | "alt" | "style" | "hide" | "content";
export const EDIT_KINDS: EditKind[] = ["text", "html", "href", "src", "alt", "style", "hide", "content"];
export type SettingKey = "look" | "css" | "banner" | "maintenance" | "words" | "redirects";
export const SETTING_KEYS: SettingKey[] = ["look", "css", "banner", "maintenance", "words", "redirects"];

export interface EditRow {
  id: string;
  page: string; // "index.html" … or "*" (every page)
  key: string; // the element's data-e
  kind: EditKind;
  draft: unknown; // the value waiting to be published (null with has_draft: back to the original)
  has_draft: boolean;
  live: unknown; // the published value, or null
  original: string | null; // what the element said before any edit (shown in the Admin page)
  label: string | null; // a short description of the element ("Heading: Checked on WhatsApp")
  updated_by: string | null;
  updated_at: string;
}
export interface SettingRow {
  key: SettingKey;
  draft: unknown;
  has_draft: boolean;
  live: unknown;
  updated_by: string | null;
  updated_at: string;
}

const PAGE = /^(\*|[a-z0-9-]{1,40}\.html)$/;
const KEY = /^([0-9a-f]{8}(-\d{1,3})?|title|description)$/;

// ---------- cleaning what admins type ----------

const INLINE = ["a", "b", "strong", "i", "em", "u", "s", "small", "br", "span", "sup", "sub", "code", "mark"];
const BLOCK = [
  ...INLINE,
  "p",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "blockquote",
  "hr",
  "figure",
  "figcaption",
  "section",
  "details",
  "summary",
  "dl",
  "dt",
  "dd",
  "label",
  "iframe",
];
const DROP_WITH_CONTENT =
  /<(script|style|object|embed|template|noscript|textarea|select|form|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
const ATTRS = new Set([
  "href",
  "src",
  "alt",
  "title",
  "class",
  "target",
  "rel",
  "width",
  "height",
  "colspan",
  "rowspan",
  "loading",
  "style",
  "open",
  "allow",
  "allowfullscreen",
]);
// Video players and maps that may be embedded in an "HTML" edit.
const FRAME_HOSTS =
  /^https:\/\/(www\.youtube(-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/|www\.google\.com\/maps\/embed)/i;

/** A link or picture address that can't run code: web addresses, site paths, mail, phone, WhatsApp. */
export function safeUrl(v: unknown, kind: "link" | "src" = "link"): string | null {
  // deno-lint-ignore no-control-regex
  const s = String(v ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "");
  if (!s || s.length > 1000) return null;
  if (/^(https?:)?\/\//i.test(s)) return /^https?:\/\//i.test(s) ? s : null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    if (kind === "src") return /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(s) ? s : null;
    return /^(mailto|tel|sms|whatsapp):/i.test(s) ? s : null;
  }
  return s; // a path on this site ("/teachers.html", "#pricing", "faq.html")
}

const STYLE_PROPS = new Set([
  "color",
  "background",
  "background-color",
  "font-size",
  "font-weight",
  "font-style",
  "font-family",
  "text-align",
  "text-decoration",
  "text-transform",
  "letter-spacing",
  "line-height",
  "margin",
  "margin-top",
  "margin-bottom",
  "margin-left",
  "margin-right",
  "padding",
  "padding-top",
  "padding-bottom",
  "padding-left",
  "padding-right",
  "border",
  "border-radius",
  "border-color",
  "width",
  "max-width",
  "height",
  "max-height",
  "display",
  "opacity",
  "gap",
  "box-shadow",
  "object-fit",
]);

/** Style declarations from an allowed list; no url() or expressions. */
export function cleanStyle(v: unknown): string {
  const out: string[] = [];
  for (const part of String(v ?? "").split(";")) {
    const m = part.match(/^\s*([a-z-]+)\s*:\s*(.+?)\s*$/i);
    if (!m) continue;
    const prop = m[1].toLowerCase();
    const val = m[2];
    if (!STYLE_PROPS.has(prop)) continue;
    if (/url\s*\(|expression|javascript:|[<>{}\\@]/i.test(val) || val.length > 200) continue;
    out.push(`${prop}: ${val}`);
  }
  return out.join("; ").slice(0, 2000);
}

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** HTML with only the allowed tags and attributes; everything else is dropped (its text kept). */
export function cleanHtml(v: unknown, mode: "inline" | "block"): string {
  const allowed = new Set(mode === "inline" ? INLINE : BLOCK);
  const src = String(v ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(DROP_WITH_CONTENT, "");
  // Allowed tags whose opening was dropped (a frame from another site): their closing goes too.
  const dropped: Record<string, number> = {};
  return src.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>|<|>/g, (m, tagIn: string, attrs: string) => {
    if (m === "<") return "&lt;";
    if (m === ">") return "&gt;";
    const tag = tagIn.toLowerCase();
    if (!allowed.has(tag)) return "";
    if (m.startsWith("</")) {
      if (dropped[tag]) {
        dropped[tag]--;
        return "";
      }
      return `</${tag}>`;
    }
    const kept: string[] = [];
    for (const a of attrs.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      const name = a[1].toLowerCase();
      const raw = (a[3] ?? a[4] ?? a[5] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      if (!ATTRS.has(name) || name.startsWith("on")) continue;
      if (name === "href" || name === "src") {
        const u = safeUrl(raw, name === "src" ? "src" : "link");
        if (!u) continue;
        if (tag === "iframe" && (name !== "src" || !FRAME_HOSTS.test(u))) continue;
        kept.push(`${name}="${escAttr(u)}"`);
      } else if (name === "style") {
        const st = cleanStyle(raw);
        if (st) kept.push(`style="${escAttr(st)}"`);
      } else if (name === "target") {
        if (raw === "_blank") kept.push('target="_blank"', 'rel="noopener"');
      } else if (name === "allowfullscreen" || name === "open") {
        kept.push(name);
      } else if (name !== "rel") {
        kept.push(`${name}="${escAttr(raw.slice(0, 300))}"`);
      }
    }
    if (tag === "iframe" && !kept.some((k) => k.startsWith("src="))) {
      dropped[tag] = (dropped[tag] ?? 0) + 1;
      return "";
    }
    return `<${tag}${kept.length ? " " + kept.join(" ") : ""}>`;
  }).slice(0, 60000);
}

// deno-lint-ignore no-control-regex
const plain = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").slice(0, max);

/** The cleaned value for an edit, or an error for something that can't be used. */
export function cleanEdit(kind: EditKind, key: string, v: unknown): unknown {
  switch (kind) {
    case "text":
      // The page title is plain text; elsewhere simple formatting is kept.
      return key === "title" ? escText(plain(v, 200)) : cleanHtml(v, "inline");
    case "content":
      if (key !== "description") throw new SiteError(400, "Only the page description has this.");
      return plain(v, 400);
    case "html":
      return cleanHtml(v, "block");
    case "href": {
      const u = safeUrl(v);
      if (!u) throw new SiteError(400, "That link can't be used. Start it with https://, / or mailto: or tel:.");
      return u;
    }
    case "src": {
      const u = safeUrl(v, "src");
      if (!u) throw new SiteError(400, "That picture address can't be used.");
      return u;
    }
    case "alt":
      return plain(v, 300);
    case "style":
      return cleanStyle(v);
    case "hide":
      return true;
  }
}

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20})$/i;
const FONT = /^[A-Za-z0-9 ]{2,40}$/;

/** The cleaned value of a site-wide setting. */
export function cleanSetting(key: SettingKey, v: unknown): unknown {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  switch (key) {
    case "look": {
      const vars: Record<string, string> = {};
      for (const [k, val] of Object.entries((o.vars ?? {}) as Record<string, unknown>)) {
        const s = String(val ?? "").trim();
        if (!/^--[a-z0-9-]{1,40}$/.test(k) || !s) continue;
        if (!COLOR.test(s) && !/^[\w\s"',.-]{1,120}$/.test(s) && !/^\d+(\.\d+)?(px|rem|em|%)$/.test(s)) {
          throw new SiteError(400, `${k}: use a colour like #08313f.`);
        }
        vars[k] = s;
      }
      const fonts: Record<string, string> = {};
      for (const f of ["display", "body"]) {
        const s = String((o.fonts as Record<string, unknown> | undefined)?.[f] ?? "").trim();
        if (s && !FONT.test(s)) throw new SiteError(400, "Font names use letters, numbers and spaces only.");
        if (s) fonts[f] = s;
      }
      return { vars, fonts };
    }
    case "css": {
      const s = String(v ?? "");
      if (/<|@import|expression\s*\(|javascript:/i.test(s)) {
        throw new SiteError(400, "Custom CSS can't contain <, @import or scripts.");
      }
      return s.slice(0, 30000);
    }
    case "banner": {
      const link = o.link ? safeUrl(o.link) : null;
      if (o.link && !link) throw new SiteError(400, "That banner link can't be used.");
      const bg = String(o.bg ?? "#ffb21e");
      const fg = String(o.fg ?? "#08313f");
      if (!COLOR.test(bg) || !COLOR.test(fg)) throw new SiteError(400, "Use colours like #ffb21e.");
      return {
        on: o.on === true,
        text: cleanHtml(plain(o.text, 400), "inline"),
        link,
        link_text: plain(o.link_text, 60),
        bg,
        fg,
        where: ["site", "apps", "both"].includes(String(o.where)) ? o.where : "site",
        dismissible: o.dismissible !== false,
      };
    }
    case "maintenance":
      return {
        on: o.on === true,
        title: plain(o.title || "We'll be back soon", 80),
        text: plain(o.text || "Flairbary is being updated. Please try again in a little while.", 600),
        where: o.where === "everything" ? "everything" : "site",
      };
    case "words": {
      const list = Array.isArray(v) ? v : [];
      if (list.length > 200) throw new SiteError(400, "Up to 200 word changes.");
      return list.map((w) => {
        const r = (w ?? {}) as Record<string, unknown>;
        const from = plain(r.from, 200).trim();
        if (!from) return null;
        return {
          from,
          to: plain(r.to, 300),
          where: ["site", "apps", "both"].includes(String(r.where)) ? r.where : "both",
          whole: r.whole === true,
        };
      }).filter(Boolean);
    }
    case "redirects": {
      const list = Array.isArray(v) ? v : [];
      if (list.length > 100) throw new SiteError(400, "Up to 100 redirects.");
      return list.map((x) => {
        const r = (x ?? {}) as Record<string, unknown>;
        const from = String(r.from ?? "").trim();
        if (!from) return null;
        if (!/^\/[A-Za-z0-9._~\/-]*$/.test(from) || from.startsWith("/api/") || from.startsWith("/admin")) {
          throw new SiteError(400, `${from}: start with / (and not /api or /admin).`);
        }
        const to = safeUrl(r.to);
        if (!to) throw new SiteError(400, `${from}: where it goes can't be used.`);
        return { from, to, code: r.code === 302 ? 302 : 301 };
      }).filter(Boolean);
    }
  }
}

// ---------- reading and writing ----------

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new SiteError(400, r.error.message);
  return r.data;
}

export async function siteState(db: SupabaseClient) {
  const [edits, settings, releases] = await Promise.all([
    db.from("site_edits").select("*").order("updated_at", { ascending: false }),
    db.from("site_settings").select("*"),
    db.from("site_releases").select("id, at, admin_user_id, note, changes").order("id", { ascending: false }).limit(30),
  ]);
  return {
    edits: must(edits) as EditRow[],
    settings: must(settings) as SettingRow[],
    releases: must(releases) as { id: number; at: string; admin_user_id: string; note: string; changes: number }[],
  };
}

/** Saves a draft edit; `value` null means "back to the original" (once published). */
export async function saveEdit(
  db: SupabaseClient,
  adminId: string,
  b: { page?: unknown; key?: unknown; kind?: unknown; value?: unknown; original?: unknown; label?: unknown },
  now: Date,
) {
  const page = String(b.page ?? "");
  const key = String(b.key ?? "");
  const kind = String(b.kind ?? "") as EditKind;
  if (!PAGE.test(page) || !KEY.test(key) || !EDIT_KINDS.includes(kind)) throw new SiteError(400, "bad edit");
  const value = b.value === null ? null : cleanEdit(kind, key, b.value);
  const found = must(
    await db.from("site_edits").select("*").eq("page", page).eq("key", key).eq("kind", kind).maybeSingle(),
  ) as EditRow | null;
  const row = {
    draft: value,
    has_draft: true,
    updated_by: adminId,
    updated_at: now.toISOString(),
  };
  if (found) {
    // Back to the original for an edit that was never published: nothing left to keep.
    if (value === null && found.live === null) {
      must(await db.from("site_edits").delete().eq("id", found.id));
      return { removed: true };
    }
    must(await db.from("site_edits").update(row).eq("id", found.id));
    return { saved: true, before: found.has_draft ? found.draft : found.live };
  }
  if (value === null) return { removed: true };
  must(
    await db.from("site_edits").insert({
      page,
      key,
      kind,
      ...row,
      live: null,
      original: b.original == null ? null : plain(b.original, 2000),
      label: b.label == null ? null : plain(b.label, 120),
    }),
  );
  return { saved: true, before: null };
}

export async function saveSetting(db: SupabaseClient, adminId: string, keyIn: unknown, value: unknown, now: Date) {
  const key = String(keyIn ?? "") as SettingKey;
  if (!SETTING_KEYS.includes(key)) throw new SiteError(400, "bad setting");
  const clean = cleanSetting(key, value);
  must(
    await db.from("site_settings").upsert({
      key,
      draft: clean,
      has_draft: true,
      updated_by: adminId,
      updated_at: now.toISOString(),
    }, { onConflict: "key" }),
  );
  return { saved: clean };
}

/** Drops drafts (of one page, or everything): the live site stays as it is. */
export async function discardDrafts(db: SupabaseClient, page: unknown) {
  const p = page ? String(page) : null;
  if (p && !PAGE.test(p)) throw new SiteError(400, "bad page");
  let q = db.from("site_edits").select("id, live").eq("has_draft", true);
  if (p) q = q.eq("page", p);
  const rows = must(await q) as { id: string; live: unknown }[];
  for (const r of rows) {
    if (r.live === null) must(await db.from("site_edits").delete().eq("id", r.id));
    else must(await db.from("site_edits").update({ draft: null, has_draft: false }).eq("id", r.id));
  }
  if (!p) must(await db.from("site_settings").update({ draft: null, has_draft: false }).eq("has_draft", true));
  return { dropped: rows.length };
}

/** The whole live state: what a release keeps, and what a rollback puts back. */
export interface LiveState {
  edits: { page: string; key: string; kind: EditKind; value: unknown; original: string | null; label: string | null }[];
  settings: Partial<Record<SettingKey, unknown>>;
}

async function liveState(db: SupabaseClient): Promise<LiveState> {
  const edits = must(await db.from("site_edits").select("*")) as EditRow[];
  const settings = must(await db.from("site_settings").select("*")) as SettingRow[];
  return {
    edits: edits.filter((e) => e.live !== null).map((e) => ({
      page: e.page,
      key: e.key,
      kind: e.kind,
      value: e.live,
      original: e.original,
      label: e.label,
    })),
    settings: Object.fromEntries(settings.filter((s) => s.live !== null).map((s) => [s.key, s.live])),
  };
}

async function bumpVersion(db: SupabaseClient, now: Date) {
  const v = String(now.getTime());
  must(
    await db.from("app_settings").upsert({ key: "site_version", value: v, updated_at: now.toISOString() }, {
      onConflict: "key",
    }),
  );
  return v;
}

/** Every draft goes live; the new live state is kept as a release. */
export async function publish(db: SupabaseClient, adminId: string, note: unknown, now: Date) {
  const edits = must(await db.from("site_edits").select("*").eq("has_draft", true)) as EditRow[];
  const settings = must(await db.from("site_settings").select("*").eq("has_draft", true)) as SettingRow[];
  const changes = edits.length + settings.length;
  if (!changes) throw new SiteError(400, "There's nothing new to publish.");
  for (const e of edits) {
    if (e.draft === null) must(await db.from("site_edits").delete().eq("id", e.id));
    else {
      must(
        await db.from("site_edits").update({ live: e.draft, draft: null, has_draft: false }).eq("id", e.id),
      );
    }
  }
  for (const s of settings) {
    must(await db.from("site_settings").update({ live: s.draft, draft: null, has_draft: false }).eq("key", s.key));
  }
  const snapshot = await liveState(db);
  const release = must(
    await db.from("site_releases").insert({
      at: now.toISOString(),
      admin_user_id: adminId,
      note: plain(note, 200) || null,
      changes,
      snapshot,
    }).select("id").single(),
  ) as { id: number };
  return { release: release.id, changes, version: await bumpVersion(db, now) };
}

/**
 * Makes an earlier release's live state the live state again (as a new release). Drafts are kept. Release 0 means
 * the site as built, with no edits.
 */
export async function rollback(db: SupabaseClient, adminId: string, releaseId: unknown, now: Date) {
  const id = Number(releaseId);
  let snap: LiveState = { edits: [], settings: {} };
  if (id !== 0) {
    const r = must(await db.from("site_releases").select("id, snapshot").eq("id", id).maybeSingle()) as
      | { id: number; snapshot: LiveState }
      | null;
    if (!r) throw new SiteError(404, "No such release.");
    snap = r.snapshot;
  }
  const edits = must(await db.from("site_edits").select("*")) as EditRow[];
  const want = new Map(snap.edits.map((e) => [`${e.page}|${e.key}|${e.kind}`, e]));
  for (const e of edits) {
    const w = want.get(`${e.page}|${e.key}|${e.kind}`);
    want.delete(`${e.page}|${e.key}|${e.kind}`);
    if (!w && !e.has_draft) must(await db.from("site_edits").delete().eq("id", e.id));
    else must(await db.from("site_edits").update({ live: w ? w.value : null }).eq("id", e.id));
  }
  for (const w of want.values()) {
    must(
      await db.from("site_edits").insert({
        page: w.page,
        key: w.key,
        kind: w.kind,
        live: w.value,
        draft: null,
        has_draft: false,
        original: w.original,
        label: w.label,
        updated_by: adminId,
        updated_at: now.toISOString(),
      }),
    );
  }
  for (const key of SETTING_KEYS) {
    const val = snap.settings[key] ?? null;
    const found = must(await db.from("site_settings").select("key").eq("key", key).maybeSingle());
    if (found) must(await db.from("site_settings").update({ live: val }).eq("key", key));
    else if (val !== null) {
      must(
        await db.from("site_settings").insert({
          key,
          live: val,
          draft: null,
          has_draft: false,
          updated_by: adminId,
          updated_at: now.toISOString(),
        }),
      );
    }
  }
  const after = await liveState(db);
  const release = must(
    await db.from("site_releases").insert({
      at: now.toISOString(),
      admin_user_id: adminId,
      note: id === 0 ? "Back to the site as built" : `Back to release ${id}`,
      changes: 0,
      snapshot: after,
    }).select("id").single(),
  ) as { id: number };
  return { release: release.id, version: await bumpVersion(db, now) };
}

/** What the worker applies to every page it serves (published edits and settings, and prices if changed). */
export async function liveBundle(db: SupabaseClient) {
  const [state, ver] = await Promise.all([
    liveState(db),
    db.from("app_settings").select("value").eq("key", "site_version").maybeSingle(),
    refreshConfig(db),
  ]);
  const pages: Record<string, { key: string; kind: EditKind; value: unknown }[]> = {};
  for (const e of state.edits) (pages[e.page] ??= []).push({ key: e.key, kind: e.kind, value: e.value });
  return {
    v: (must(ver) as { value: string } | null)?.value ?? "0",
    pages,
    ...state.settings,
    ...(configChanged() ? { cfg: shown() } : {}),
  };
}
