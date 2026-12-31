// WhatsApp Cloud API: webhook parsing, signature check, and sending.

import type { InMsg, OutMsg } from "./types.ts";

export const GRAPH_VERSION = "v25.0";

// ---------- webhook ----------

/** Turn a Cloud API webhook body into normalised inbound messages. Status updates are ignored. */
export function parseWebhook(body: unknown): InMsg[] {
  const out: InMsg[] = [];
  // deno-lint-ignore no-explicit-any
  const b = body as any;
  for (const entry of b?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      const names = new Map<string, string>(
        // deno-lint-ignore no-explicit-any
        (value?.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]),
      );
      for (const m of value?.messages ?? []) {
        const base = { from: String(m.from), id: String(m.id), profileName: names.get(m.from) };
        switch (m.type) {
          case "text":
            out.push({ ...base, type: "text", text: m.text?.body ?? "" });
            break;
          case "image":
            out.push({
              ...base,
              type: "image",
              mediaId: m.image?.id,
              mimeType: m.image?.mime_type,
              text: m.image?.caption,
            });
            break;
          case "document":
            out.push({
              ...base,
              type: "document",
              mediaId: m.document?.id,
              mimeType: m.document?.mime_type,
              text: m.document?.caption,
            });
            break;
          case "interactive": {
            const reply = m.interactive?.button_reply ?? m.interactive?.list_reply;
            out.push({ ...base, type: "interactive", replyId: reply?.id, text: reply?.title });
            break;
          }
          case "button": // quick-reply button on a template
            out.push({ ...base, type: "interactive", replyId: m.button?.payload, text: m.button?.text });
            break;
          case "audio":
            out.push({ ...base, type: "audio", mediaId: m.audio?.id, mimeType: m.audio?.mime_type });
            break;
          default:
            out.push({ ...base, type: "other" });
        }
      }
    }
  }
  return out;
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verify Meta's X-Hub-Signature-256 header against the raw request body. */
export async function verifySignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const given = header.slice(7);
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// ---------- sending ----------

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  fetchFn?: typeof fetch;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Build the Cloud API payload for an outgoing message. Exported for tests. */
export function toPayload(msg: OutMsg): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: msg.to };
  if (msg.kind === "text") return { ...base, type: "text", text: { body: clip(msg.body, 4096), preview_url: true } };
  if (msg.kind === "link") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "cta_url",
        body: { text: clip(msg.body, 1024) },
        action: { name: "cta_url", parameters: { display_text: clip(msg.button, 20), url: msg.url } },
      },
    };
  }
  if (msg.kind === "template") {
    return {
      ...base,
      type: "template",
      template: {
        name: msg.name,
        language: { code: msg.lang },
        components: [
          {
            type: "body",
            // Template parameters may not contain line breaks, tabs or more than 4 spaces in a row.
            parameters: msg.params.map((p) => ({
              type: "text",
              text: clip(p.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim() || "–", 1024),
            })),
          },
          ...(msg.buttons ?? []).map((b, i) => ({
            type: "button",
            sub_type: b.type,
            index: String(i),
            parameters: [b.type === "url" ? { type: "text", text: b.param } : { type: "payload", payload: b.payload }],
          })),
        ],
      },
    };
  }
  if (msg.kind === "buttons") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: clip(msg.body, 1024) },
        action: {
          buttons: msg.buttons.slice(0, 3).map((b) => ({
            type: "reply",
            reply: { id: b.id, title: clip(b.title, 20) },
          })),
        },
      },
    };
  }
  return {
    ...base,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: clip(msg.body, 1024) },
      action: {
        button: clip(msg.button, 20),
        sections: [{
          title: "Options",
          rows: msg.rows.slice(0, 10).map((r) => ({
            id: r.id,
            title: clip(r.title, 24),
            ...(r.description ? { description: clip(r.description, 72) } : {}),
          })),
        }],
      },
    },
  };
}

export class WhatsAppClient {
  constructor(private cfg: WhatsAppConfig) {}

  private get f() {
    return this.cfg.fetchFn ?? fetch;
  }

  private async post(path: string, body: unknown): Promise<Record<string, unknown>> {
    const res = await this.f(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.cfg.token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  }

  async send(msg: OutMsg): Promise<void> {
    try {
      await this.post(`${this.cfg.phoneNumberId}/messages`, toPayload(msg));
    } catch (e) {
      // A link button that WhatsApp refuses still gets through as text with the address in it.
      if (msg.kind !== "link") throw e;
      console.error("link button refused, sending as text", e);
      await this.post(
        `${this.cfg.phoneNumberId}/messages`,
        toPayload({ kind: "text", to: msg.to, body: `${msg.body}\n\n${msg.url}` }),
      );
    }
  }

  async sendMedia(
    to: string,
    kind: "audio" | "document" | "image",
    mediaId: string,
    extra: Record<string, string> = {},
  ) {
    await this.post(`${this.cfg.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      to,
      type: kind,
      [kind]: { id: mediaId, ...extra },
    });
  }

  async markRead(messageId: string): Promise<void> {
    await this.post(`${this.cfg.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    });
  }

  /** Download media sent by a user. */
  async downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mime: string }> {
    const meta = await this.f(`https://graph.facebook.com/${GRAPH_VERSION}/${mediaId}`, {
      headers: { authorization: `Bearer ${this.cfg.token}` },
    });
    if (!meta.ok) throw new Error(`media lookup ${meta.status}`);
    const { url, mime_type } = await meta.json();
    const file = await this.f(url, { headers: { authorization: `Bearer ${this.cfg.token}` } });
    if (!file.ok) throw new Error(`media download ${file.status}`);
    return { bytes: new Uint8Array(await file.arrayBuffer()), mime: mime_type };
  }

  /** Upload a file (voice note or PDF) and return its media id. */
  async uploadMedia(bytes: Uint8Array, mime: string, filename: string): Promise<string> {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mime);
    form.append("file", new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }), filename);
    const res = await this.f(`https://graph.facebook.com/${GRAPH_VERSION}/${this.cfg.phoneNumberId}/media`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.cfg.token}` },
      body: form,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`media upload ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    return data.id as string;
  }
}
