// Wiring from environment variables (Supabase function secrets) to real services.

import { GeminiProvider } from "./ai.ts";
import type { JobDeps, Sender } from "./jobs.ts";
import { type PaymentGateway, StaticLinks, ZohoPayments } from "./payments.ts";
import { serviceClient, SupabaseMedia, SupabaseRepo } from "./supabase_repo.ts";
import { synthesize } from "./tts.ts";
import { WhatsAppClient } from "./whatsapp.ts";

export function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export function services() {
  const db = serviceClient();
  const wa = new WhatsAppClient({ token: env("WHATSAPP_TOKEN"), phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID") });
  const repo = new SupabaseRepo(db);
  const media = new SupabaseMedia(db, wa);
  // Model ids change often; override them with secrets without touching code.
  const ai = new GeminiProvider({
    apiKey: env("GEMINI_API_KEY"),
    models: {
      read: env("GEMINI_MODEL_READ", "gemini-3.5-flash-lite"),
      mark: env("GEMINI_MODEL_MARK", "gemini-3.5-flash-lite"),
      write: env("GEMINI_MODEL_WRITE", "gemini-3.5-flash-lite"),
    },
  });
  const sender: Sender = {
    send: (m) => wa.send(m),
    sendVoice: async (to, ogg) => {
      const id = await wa.uploadMedia(ogg, "audio/ogg", "report.ogg");
      await wa.sendMedia(to, "audio", id);
    },
  };
  const ttsModel = Deno.env.get("TTS_MODEL");
  const tts = ttsModel
    ? (text: string, lang: Parameters<typeof synthesize>[2]) =>
      synthesize({ apiKey: env("GEMINI_API_KEY"), model: ttsModel, voice: env("TTS_VOICE", "Kore") }, text, lang)
    : undefined;

  let payments: PaymentGateway | undefined;
  if (Deno.env.get("ZOHO_REFRESH_TOKEN")) {
    payments = new ZohoPayments({
      accountId: env("ZOHO_PAYMENTS_ACCOUNT_ID"),
      clientId: env("ZOHO_CLIENT_ID"),
      clientSecret: env("ZOHO_CLIENT_SECRET"),
      refreshToken: env("ZOHO_REFRESH_TOKEN"),
    });
  } else if (Deno.env.get("ZOHO_STATIC_LINK_ALL")) {
    payments = new StaticLinks({
      three_subjects: Deno.env.get("ZOHO_STATIC_LINK_THREE"),
      all_subjects: Deno.env.get("ZOHO_STATIC_LINK_ALL"),
    });
  }

  const ops: JobDeps["ops"] = {
    async createSubscription(s) {
      const { data, error } = await db.from("subscriptions").insert(s).select("id").single();
      if (error) throw error;
      return data.id;
    },
    async attachPaymentLink(id, linkId) {
      const { error } = await db.from("subscriptions").update({ provider_ref: linkId }).eq("id", id);
      if (error) throw error;
    },
    async getSubscription(id) {
      const { data, error } = await db.from("subscriptions").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
    async activateSubscription(id, end) {
      const { error } = await db.from("subscriptions").update({
        status: "active",
        current_period_end: end.toISOString(),
      })
        .eq("id", id);
      if (error) throw error;
    },
    async addCommission(teacherId, subscriptionId, amount, month) {
      const { error } = await db.from("commissions").insert({
        teacher_id: teacherId,
        subscription_id: subscriptionId,
        amount_paise: amount,
        month,
      });
      if (error) throw error;
    },
    async cancelSubscriptions(parentId) {
      // Stops renewal; access continues until current_period_end.
      const { error } = await db.from("subscriptions").update({ status: "cancelled" }).eq("parent_id", parentId)
        .in("status", ["active", "pending"]);
      if (error) throw error;
    },
    async deleteParentData(contactId) {
      // Removes the parent, their consent links and subscriptions (cascade). The teacher's own
      // student record and marks stay, as they belong to the teacher's batch.
      const { error } = await db.from("contacts").delete().eq("id", contactId);
      if (error) throw error;
    },
  };

  return { db, wa, repo, media, ai, sender, tts, payments, ops };
}
