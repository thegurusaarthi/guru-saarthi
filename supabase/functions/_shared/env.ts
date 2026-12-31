// Wiring from environment variables (Supabase function secrets) to real services.

import { SupabaseScans } from "./supabase_scan.ts";
import { SupabaseAdmins, SupabaseTrials } from "./supabase_admin.ts";
import { SupabasePractice } from "./supabase_practice.ts";
import { SupabaseStaff } from "./supabase_staff.ts";
import { GoogleDrive, SupabaseDriveSettings } from "./drive.ts";
import { signFileLink } from "./files.ts";
import { GeminiProvider } from "./ai.ts";
import type { GrantNotice, JobDeps, Sender } from "./jobs.ts";
import { SupabaseProfiles } from "./profile_delete.ts";
import type { Lang } from "./types.ts";
import { type PaymentGateway, StaticLinks, ZohoPayments } from "./payments.ts";
import { GeminiBatch } from "./batch.ts";
import { SupabaseAccounts } from "./supabase_accounts.ts";
import {
  serviceClient,
  SupabaseCheckedFiles,
  SupabaseCopyLinks,
  SupabaseMedia,
  SupabaseRepo,
} from "./supabase_repo.ts";
import { type CheckedDeps, describeCopy } from "./checked_store.ts";
import { synthesize } from "./tts.ts";
import { WhatsAppClient } from "./whatsapp.ts";
import { SupabaseUsers } from "./supabase_users.ts";
import { dashboardLink } from "./user_auth.ts";

export function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export function services() {
  const db = serviceClient();
  // WhatsApp is optional: without a token (or for web-only contacts, "web:..."), messages are skipped and logged,
  // so marking, scans and the website keep working.
  const waToken = Deno.env.get("WHATSAPP_TOKEN") ?? "";
  const wa = new WhatsAppClient({ token: waToken, phoneNumberId: Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "" });
  const skip = (to: string) => {
    if (to.startsWith("web:")) return true;
    if (!waToken) {
      console.warn("WhatsApp not set up: message skipped");
      return true;
    }
    return false;
  };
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
    send: async (m) => {
      if (!skip(m.to)) await wa.send(m);
    },
    sendVoice: async (to, ogg) => {
      if (skip(to)) return;
      const id = await wa.uploadMedia(ogg, "audio/ogg", "report.ogg");
      await wa.sendMedia(to, "audio", id);
    },
    sendImage: async (to, image, caption) => {
      if (skip(to)) return;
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
      paper_maker: Deno.env.get("ZOHO_STATIC_LINK_PAPER_MAKER"),
      lesson_planner: Deno.env.get("ZOHO_STATIC_LINK_LESSON_PLANNER"),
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
        period_start: at.toISOString(),
      })
        .eq("id", id);
      if (error) throw error;
    },
    async findActiveSub(parentId, studentId) {
      // A free trial is not a plan the family bought: they can still buy one, and add-ons follow the paid plan.
      const { data, error } = await db.from("subscriptions").select("*").eq("parent_id", parentId)
        .eq("student_id", studentId).neq("provider", "trial").in("status", ["active", "cancelled"]).gt(
          "current_period_end",
          new Date().toISOString(),
        )
        .order("current_period_end", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
    async hadAddon(parentId, studentId) {
      const { count, error } = await db.from("subscriptions").select("id", { count: "exact", head: true })
        .eq("parent_id", parentId).eq("student_id", studentId).eq("plan", "addon").not("activated_at", "is", null);
      if (error) throw error;
      return (count ?? 0) > 0;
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
    async setLessonPlanner(teacherId, until) {
      const { error } = await db.from("teachers").update({ lesson_planner_until: until.toISOString() }).eq(
        "id",
        teacherId,
      );
      if (error) throw error;
    },
    async setPaperMaker(teacherId, until) {
      const { error } = await db.from("teachers").update({ paper_maker_until: until.toISOString() }).eq(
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
    async deleteProfile(contactId) {
      // Everything the person owns goes (see profile_delete.ts); a class's copies of a child stay with the class.
      const r = await new SupabaseProfiles(db).run(contactId);
      return { deleted: r.deleted, blocked: r.blocked };
    },
    async grantNotice(grantId) {
      const { data, error } = await db.from("free_grants")
        .select("kind, plan, ends_at, contacts(wa_id, ui_lang), students(display_name)")
        .eq("id", grantId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const g = data as unknown as {
        kind: GrantNotice["kind"];
        plan: string | null;
        ends_at: string;
        contacts: { wa_id: string; ui_lang: Lang } | null;
        students: { display_name: string | null } | null;
      };
      if (!g.contacts) return null;
      return {
        wa_id: g.contacts.wa_id,
        lang: g.contacts.ui_lang,
        kind: g.kind,
        plan: g.plan,
        ends_at: g.ends_at,
        child: g.students?.display_name ?? null,
      };
    },
  };

  // Students without a plan are checked in Gemini batch mode (half price). GEMINI_BATCH=false checks them at once.
  const batch = Deno.env.get("GEMINI_BATCH") === "false" ? undefined : new GeminiBatch({
    apiKey: env("GEMINI_API_KEY"),
    models: {
      read: env("GEMINI_MODEL_READ", "gemini-3.5-flash-lite"),
      mark: env("GEMINI_MODEL_MARK", "gemini-3.5-flash-lite"),
      write: env("GEMINI_MODEL_WRITE", "gemini-3.5-flash-lite"),
    },
  });

  // Optional weekly email with the dashboard link, through Brevo's free plan (300 emails a day).
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  const email = brevoKey
    ? async (to: string, subject: string, html: string) => {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "content-type": "application/json", "api-key": brevoKey },
        body: JSON.stringify({
          sender: { email: env("EMAIL_FROM", "help@flairbary.in"), name: "Flairbary" },
          to: [{ email: to }],
          subject,
          htmlContent: html,
        }),
      });
      if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    : undefined;
  const siteUrl = Deno.env.get("SITE_URL") ?? "https://flairbary.in";
  const apiBase = `${env("SUPABASE_URL")}/functions/v1`;

  const scans = new SupabaseScans(db);
  // Google Drive for copies parents chose to keep; off until the OAuth client is set and the owner connects Drive.
  const driveClientId = Deno.env.get("GOOGLE_OAUTH_CLIENT_ID") ?? "";
  const driveClientSecret = Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET") ?? "";
  const driveSettings = new SupabaseDriveSettings(db);
  const drive = driveClientId ? new GoogleDrive(driveSettings, driveClientId, driveClientSecret) : null;
  // Download links (https://flairbary.in/files/...) checked by the Cloudflare worker with the same key.
  const filesKey = Deno.env.get("FILES_SIGNING_KEY") ?? "";
  const fileLink = filesKey
    ? (fileId: string, name: string) => signFileLink(filesKey, siteUrl, fileId, name, new Date())
    : undefined;
  const businessNumber = Deno.env.get("WHATSAPP_DISPLAY_NUMBER") ?? undefined;
  const admins = new SupabaseAdmins(db);
  const trials = new SupabaseTrials(db);
  const practice = new SupabasePractice(db);
  const staff = new SupabaseStaff(db);
  // Approved WhatsApp templates for the 9 pm message; until set, it goes as free text (24-hour window only).
  const templates = {
    nightly: Deno.env.get("WA_TEMPLATE_NIGHTLY") || undefined,
    nightlySunday: Deno.env.get("WA_TEMPLATE_NIGHTLY_SUNDAY") || undefined,
    // A report with the pen-checked copy, and the teacher's morning reminder, outside the 24 hours.
    report: Deno.env.get("WA_TEMPLATE_REPORT") || undefined,
    held: Deno.env.get("WA_TEMPLATE_HELD") || undefined,
  };
  // Pen-checked copies: kept in Drive (or Supabase storage until Drive is connected), opened from flairbary.in/c/.
  const checkedFiles = new SupabaseCheckedFiles(db);
  const copyLinks = new SupabaseCopyLinks(db);
  const checked: CheckedDeps = {
    repo,
    media,
    drive,
    files: checkedFiles,
    links: copyLinks,
    siteUrl,
    describe: (copy) =>
      describeCopy(copy, repo, async (divisionId) => {
        const d = await accounts.getDivision(divisionId);
        return d ? (await accounts.getInstitution(d.institution_id))?.name ?? null : null;
      }),
  };
  // Set GST_RATE (e.g. 0.18) as a GitHub variable once Flairbary is GST-registered: commission is then paid on the
  // price excluding GST, as the partner agreements say.
  const gst = Number(Deno.env.get("GST_RATE") ?? 0);
  // Links in WhatsApp messages to a page of the dashboard; people with no password yet get a one-time link to choose
  // one first, which then opens the page.
  const users = new SupabaseUsers(db);
  const siteLink = (contactId: string, route: string) => dashboardLink(users, contactId, route, siteUrl, new Date());
  return {
    siteLink,
    admins,
    trials,
    practice,
    staff,
    templates,
    gstRate: Number.isFinite(gst) && gst > 0 && gst < 1 ? gst : 0,
    db,
    wa,
    repo,
    accounts,
    media,
    ai,
    sender,
    tts,
    payments,
    ops,
    batch,
    email,
    siteUrl,
    apiBase,
    scans,
    businessNumber,
    drive,
    driveSettings,
    fileLink,
    checked,
    copyLinks,
    checkedFiles,
  };
}
