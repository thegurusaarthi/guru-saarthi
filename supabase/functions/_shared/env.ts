// Wiring from environment variables (Supabase function secrets) to real services.

import { GeminiProvider } from "./ai.ts";
import type { JobDeps, Sender } from "./jobs.ts";
import { type PaymentGateway, StaticLinks, ZohoPayments } from "./payments.ts";
import { SupabaseAccounts } from "./supabase_accounts.ts";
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
  const accounts = new SupabaseAccounts(db);
  const media = new SupabaseMedia(db, wa);
  // Model ids change often; override them with secrets without touching code.
  const ai = new GeminiProvider({
    apiKey: env("GEMINI_API_KEY"),
    models: {
      read: env("GEMINI_MODEL_READ", "gemini-3.5-flash-lite"),
      mark: env("GEMINI_MODEL_MARK", "gemini-3.5-flash-lite"),
      write: env("GEMINI_MODEL_WRITE", "gemini-3.5-flash-lite"),
    },
    // Real token counts per call, so cost per copy can be checked against the plan prices.
    onUsage: (u) => accounts.logAiUsage(u),
  });
  const sender: Sender = {
    send: (m) => wa.send(m),
    sendVoice: async (to, ogg) => {
      const id = await wa.uploadMedia(ogg, "audio/ogg", "report.ogg");
      await wa.sendMedia(to, "audio", id);
    },
    sendImage: async (to, image, caption) => {
      const id = await wa.uploadMedia(image.bytes, image.mime, "logo.jpg");
      await wa.sendMedia(to, "image", id, { caption });
    },
  };
  // Voice notes: WaveNet voices by default (cheap, per character). TTS_MODEL switches to a Gemini-TTS voice.
  // Set TTS_ENABLED=false to turn voice notes off.
  const tts = Deno.env.get("TTS_ENABLED") === "false"
    ? undefined
    : (text: string, lang: Parameters<typeof synthesize>[2]) =>
      synthesize(
        {
          apiKey: env("TTS_API_KEY", env("GEMINI_API_KEY")),
          model: Deno.env.get("TTS_MODEL") || undefined,
          voice: Deno.env.get("TTS_VOICE") || undefined,
        },
        text,
        lang,
      );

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
      s_four: Deno.env.get("ZOHO_STATIC_LINK_S_FOUR"),
      s_all: Deno.env.get("ZOHO_STATIC_LINK_ALL"),
      s_yearly: Deno.env.get("ZOHO_STATIC_LINK_S_YEARLY"),
      d_four: Deno.env.get("ZOHO_STATIC_LINK_D_FOUR"),
      d_all: Deno.env.get("ZOHO_STATIC_LINK_D_ALL"),
      d_yearly: Deno.env.get("ZOHO_STATIC_LINK_D_YEARLY"),
      teacher_pro: Deno.env.get("ZOHO_STATIC_LINK_PRO"),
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
    async activateSubscription(id, end, at) {
      const { error } = await db.from("subscriptions").update({
        status: "active",
        current_period_end: end.toISOString(),
        activated_at: at.toISOString(),
      })
        .eq("id", id);
      if (error) throw error;
    },
    async parentHasPaid(parentId) {
      const { count, error } = await db.from("subscriptions").select("id", { count: "exact", head: true })
        .eq("parent_id", parentId).not("activated_at", "is", null);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
    async addCommission(c) {
      // One commission per payment (unique index on subscription and month).
      const { error } = await db.from("commissions").upsert(c, {
        onConflict: "subscription_id,month",
        ignoreDuplicates: true,
      });
      if (error) throw error;
    },
    async setTeacherPro(teacherId, until) {
      const { error } = await db.from("teachers").update({ plan: "pro", plan_until: until.toISOString() }).eq(
        "id",
        teacherId,
      );
      if (error) throw error;
    },
    async markReferralQualified(id, at) {
      const { error } = await db.from("subscriptions").update({ referral_qualified_at: at.toISOString() }).eq("id", id)
        .is("referral_qualified_at", null);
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

  return { db, wa, repo, accounts, media, ai, sender, tts, payments, ops };
}
