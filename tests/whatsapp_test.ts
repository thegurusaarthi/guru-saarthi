import { deepStrictEqual as assertEquals } from "node:assert";
import { parseWebhook, toPayload, verifySignature } from "../supabase/functions/_shared/whatsapp.ts";

const sample = {
  object: "whatsapp_business_account",
  entry: [{
    id: "WABA",
    changes: [{
      field: "messages",
      value: {
        messaging_product: "whatsapp",
        contacts: [{ wa_id: "919800000001", profile: { name: "Sunita" } }],
        messages: [
          { from: "919800000001", id: "wamid.1", type: "text", text: { body: "Hi" } },
          {
            from: "919800000001",
            id: "wamid.2",
            type: "image",
            image: { id: "MEDIA1", mime_type: "image/jpeg", caption: "12" },
          },
          {
            from: "919800000001",
            id: "wamid.3",
            type: "interactive",
            interactive: { type: "list_reply", list_reply: { id: "ui_lang:mr", title: "मराठी" } },
          },
        ],
      },
    }],
  }],
};

Deno.test("parseWebhook normalises text, image and list replies", () => {
  const msgs = parseWebhook(sample);
  assertEquals(msgs.length, 3);
  assertEquals(msgs[0], { from: "919800000001", id: "wamid.1", profileName: "Sunita", type: "text", text: "Hi" });
  assertEquals(msgs[1].mediaId, "MEDIA1");
  assertEquals(msgs[1].text, "12");
  assertEquals(msgs[2].replyId, "ui_lang:mr");
});

Deno.test("parseWebhook ignores delivery statuses", () => {
  assertEquals(parseWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: "x" }] } }] }] }), []);
});

Deno.test("verifySignature accepts Meta's HMAC and rejects tampering", async () => {
  const body = JSON.stringify(sample);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [
      "sign",
    ],
  );
  const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  assertEquals(await verifySignature(body, `sha256=${sig}`, "secret"), true);
  assertEquals(await verifySignature(body + " ", `sha256=${sig}`, "secret"), false);
  assertEquals(await verifySignature(body, null, "secret"), false);
});

Deno.test("toPayload respects WhatsApp length limits", () => {
  const p = toPayload({
    kind: "list",
    to: "91",
    body: "Pick",
    button: "Choose a language please now",
    rows: [{ id: "a", title: "A very long row title that exceeds limits" }],
  }) as { interactive: { action: { button: string; sections: { rows: { title: string }[] }[] } } };
  assertEquals(p.interactive.action.button.length <= 20, true);
  assertEquals(p.interactive.action.sections[0].rows[0].title.length <= 24, true);
});
