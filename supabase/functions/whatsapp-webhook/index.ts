// WhatsApp webhook: GET = Meta verification handshake, POST = incoming messages.
// Replies to Meta within a few seconds; slow work (marking, reports) goes to the job queue.

import { refreshConfig } from "../_shared/config.ts";
import { handleMessage } from "../_shared/conversation.ts";
import { env, services } from "../_shared/env.ts";
import { parseWebhook, verifySignature } from "../_shared/whatsapp.ts";
import { SupabaseUsers } from "../_shared/supabase_users.ts";
import { newLoginLink } from "../_shared/user_auth.ts";
import { checkedLink } from "../_shared/checked_store.ts";
import { SupabaseParents } from "../_shared/supabase_parents.ts";

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" &&
      url.searchParams.get("hub.verify_token") === env("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), env("WHATSAPP_APP_SECRET")))) {
    return new Response("bad signature", { status: 401 });
  }

  const msgs = parseWebhook(JSON.parse(raw));
  if (!msgs.length) return new Response("ok");

  const s = services();

  await refreshConfig(s.db); // prices, limits and switches from the Admin page
  const work = (async () => {
    for (const msg of msgs) {
      try {
        // Ignore repeats: Meta retries deliveries it thinks failed.
        const { error } = await s.db.from("message_log").insert({
          direction: "in",
          kind: msg.type,
          wa_message_id: msg.id,
        });
        if (error?.code === "23505") continue;
        await s.wa.markRead(msg.id).catch(() => {});
        const out = await handleMessage(msg, {
          repo: s.repo,
          media: s.media,
          businessNumber: env("WHATSAPP_DISPLAY_NUMBER"),
          accounts: s.accounts,
          siteUrl: Deno.env.get("SITE_URL") ?? "https://flairbary.in",
          siteLink: s.siteLink,
          apiBase: `${env("SUPABASE_URL")}/functions/v1`,
          scans: s.scans,
          practice: s.practice,
          staff: s.staff,
          fileLink: s.fileLink,
          keptCopies: async (studentId, limit) => {
            const { data } = await s.db.from("copies")
              .select("id, drive_file_id, drive_name, created_at, checked_at, checked_path")
              .eq("student_id", studentId).is("report_hold", null)
              .or("drive_file_id.not.is.null,checked_path.not.is.null")
              .order("created_at", { ascending: false }).limit(limit);
            return ((data ?? []) as {
              id: string;
              drive_file_id: string | null;
              drive_name: string | null;
              created_at: string;
              checked_at: string | null;
            }[]).map((c) => ({ ...c, checked: Boolean(c.checked_at) }));
          },
          copyLink: (copyId) => checkedLink(copyId, s.checked),
          parentPaper: (parentId, f) => new SupabaseParents(s.db).createPaper(parentId, f),
          loginLink: (contactId) => newLoginLink(new SupabaseUsers(s.db), contactId, "whatsapp", s.siteUrl, new Date()),
        });
        for (const o of out) await s.wa.send(o);
      } catch (e) {
        console.error("message failed", msg.id, e);
      }
    }
  })();
  // Finish in the background so Meta gets its 200 straight away.
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(work);
  else await work;
  return new Response("ok");
});
