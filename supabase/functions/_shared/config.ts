// Prices, limits and on/off switches that admins change from the Admin page ("Prices, limits and switches").
// Each starts from the value in the code; changes are kept in app_settings ("config") and put to work in every
// function at the start of each request (read again at most once a minute). Prices are charged from these, the
// website shows them (data-cfg, applied by the Cloudflare worker) and WhatsApp messages use them ({$price.…}).

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BILLING_DEFAULTS, type BillingConfig, configureBilling } from "./billing.ts";
import { PRACTICE_PER_DAY, setPracticePerDay } from "./practice_papers.ts";
import { QUESTIONS_PER_DAY, setQuestionsPerDay } from "./practice.ts";
import { setTrialDays, TRIAL_DAYS } from "./trials.ts";
import { CORRECTED_REPORT_DELAY_S, setCorrectedReportDelayS } from "./report_again.ts";
import { allShown, setLiveValues } from "./live_values.ts";
import { setOverrides } from "./text_overrides.ts";

export class ConfigError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type SettingType = "rupees" | "number" | "percent" | "switch";
export interface SettingDef {
  key: string;
  group: string;
  label: string;
  type: SettingType;
  def: number | boolean;
  min?: number;
  max?: number;
  help?: string;
}

const B = BILLING_DEFAULTS;
const P = (key: string, label: string, def: number, help?: string, max = 100000): SettingDef => ({
  key,
  group: "",
  label,
  type: "rupees",
  def,
  min: 1,
  max,
  help,
});
const N = (key: string, label: string, def: number, min: number, max: number, help?: string): SettingDef => ({
  key,
  group: "",
  label,
  type: "number",
  def,
  min,
  max,
  help,
});
const S = (key: string, label: string, help?: string): SettingDef => ({
  key,
  group: "",
  label,
  type: "switch",
  def: true,
  help,
});
const group = (name: string, list: SettingDef[]) => list.map((d) => ({ ...d, group: name }));

export const SETTINGS: SettingDef[] = [
  ...group("Plans for parents and students", [
    P("price.s_four", "Std 5–12 Basic, a month", B.price.s_four),
    P("price.s_all", "Std 5–12 Complete, a month", B.price.s_all),
    P("price.s_yearly", "Std 5–12 Yearly", B.price.s_yearly),
    P("price.d_four", "Degree Basic, a month", B.price.d_four),
    P("price.d_all", "Degree Complete, a month", B.price.d_all),
    P("price.d_yearly", "Degree Yearly", B.price.d_yearly),
  ]),
  ...group("Second class for the same child", [
    P("addon.s_four", "Std 5–12 Basic, a month", B.addon.s_four),
    P("addon.s_all", "Std 5–12 Complete, a month", B.addon.s_all),
    P("addon.s_yearly", "Std 5–12 Yearly", B.addon.s_yearly),
    P("addon.d_four", "Degree Basic, a month", B.addon.d_four),
    P("addon.d_all", "Degree Complete, a month", B.addon.d_all),
    P("addon.d_yearly", "Degree Yearly", B.addon.d_yearly),
  ]),
  ...group("Tests parents check themselves", [
    N("tests.basic", "Tests a month on Basic", B.tests_basic, 0, 200),
    N("tests.complete", "Tests a month on Complete and Yearly", B.tests_complete, 0, 500),
    P("price.tests_addon", "Add-on for more tests, a month", B.tests_addon_price),
    N("tests.addon", "Tests the add-on gives", B.tests_addon_count, 1, 500),
    N("practice.per_day", "Practice papers a child can ask for, a day", PRACTICE_PER_DAY, 0, 50),
    N("practice.questions", "Evening practice questions a day", QUESTIONS_PER_DAY, 0, 20),
  ]),
  ...group("Teachers and tuition classes", [
    P("price.teacher_pro", "Teacher Pro, a month", B.price.teacher_pro),
    P("price.paper_maker", "Paper Maker add-on, a month", B.price.paper_maker),
    P("price.lesson_planner", "Lesson planner add-on, a month", B.price.lesson_planner),
    N("copies.teacher_free", "Copies a month, free plan", B.copies_teacher_free, 0, 100000),
    N("copies.teacher_pro", "Copies a month, Teacher Pro", B.copies_teacher_pro, 0, 1000000),
  ]),
  ...group("Schools and colleges", [
    P("fee.school", "Onboarding fee per standard, school", B.fee.school),
    P("fee.jr_college", "Onboarding fee per standard, junior college", B.fee.jr_college),
    P("fee.degree", "Onboarding fee per year of course, degree college", B.fee.degree),
    P("price.pm_standard", "Paper Maker per standard, a year", B.pm_standard),
    P("price.lp_standard", "Lesson planner per standard, a year", B.lp_standard),
    N("copies.division_base", "Copies a month for each division", B.copies_division_base, 0, 100000),
    N("copies.division_per_paying", "More copies for each paying family", B.copies_division_per_paying, 0, 10000),
    N("cap.school", "Most copies a month for a school division", B.cap.school, 0, 1000000),
    N("cap.jr_college", "Most copies a month, junior college division", B.cap.jr_college, 0, 1000000),
    N("cap.degree", "Most copies a month, degree college division", B.cap.degree, 0, 1000000),
  ]),
  ...group("Staff access", [
    P("price.staff_seat", "Each staff member, a year", B.staff_seat),
    N("staff.subjects", "Subjects each staff member chooses", B.staff_subjects, 1, 20),
  ]),
  ...group("Commission, referrals and refunds", [
    {
      ...N("commission.percent", "Commission to classes and schools", B.commission_percent, 0, 90),
      type: "percent",
      help: "Of the fee, without GST. Check your partner agreements before changing it.",
    },
    {
      ...N(
        "commission.min_paying",
        "Schools earn it from this share of paying families",
        B.commission_min_paying_percent,
        0,
        100,
      ),
      type: "percent",
    },
    N("referral.count", "Referrals for one credit", B.referral_count, 1, 1000),
    P("referral.bonus", "Referral credit", B.referral_bonus),
    N("referral.months", "Credit valid for (months)", B.referral_valid_months, 1, 60),
    N("refund.days", "Refund window (days)", B.refund_days, 0, 90),
  ]),
  ...group("Study helper, copies and reports", [
    N("helper.voice", "Voice answers a day from the study helper", B.helper_voice_per_day, 0, 100),
    N("helper.text", "Text answers a day from the study helper (fair use)", B.helper_text_per_day, 0, 1000),
    N("keep.days", "Days copies' photos are kept", B.keep_days, 1, 400),
    N(
      "report.correction_minutes",
      "Minutes before a corrected report goes out",
      CORRECTED_REPORT_DELAY_S / 60,
      1,
      1440,
    ),
    N("trial.days", "Free trial length (days), as suggested", TRIAL_DAYS, 1, 60),
  ]),
  ...group("Switches", [
    S("on.signup_teacher", "New teachers and classes can sign up on the website"),
    S("on.signup_parent", "New parents can sign up on the website"),
    S("on.parent_tests", "Parents can have their own tests checked"),
    S("on.practice_papers", "Parents can ask for practice papers"),
    S("on.paper_maker", "Paper Maker"),
    S("on.lesson_planner", "Lesson planner"),
    S("on.study_helper", "Study helper on WhatsApp"),
    S("on.scanner", "Scanning copies by turning pages"),
  ]),
];
const DEFS = new Map(SETTINGS.map((d) => [d.key, d]));

let values: Record<string, number | boolean> = {};

/** The current value of a setting. */
export function cfg(key: string): number | boolean {
  const d = DEFS.get(key);
  if (!d) throw new Error(`no setting ${key}`);
  return key in values ? values[key] : d.def;
}
/** Settings shown on the website and in messages, formatted ("₹1,799", "10"). */
export const shown = () => allShown();

/** Puts values to work (unknown keys are ignored; missing ones go back to the default). */
export function applyConfig(v: Record<string, unknown>) {
  const clean: Record<string, number | boolean> = {};
  for (const [k, x] of Object.entries(v ?? {})) {
    const d = DEFS.get(k);
    if (d && (typeof x === "number" || typeof x === "boolean")) clean[k] = x;
  }
  values = clean;
  const n = (k: string) => Number(cfg(k));
  const b: BillingConfig = {
    ...B,
    price: { ...B.price },
    addon: { ...B.addon },
    fee: { ...B.fee },
    cap: { ...B.cap },
  };
  for (const k of Object.keys(b.price) as (keyof BillingConfig["price"])[]) {
    if (DEFS.has(`price.${k}`)) b.price[k] = n(`price.${k}`);
  }
  for (const k of Object.keys(b.addon) as (keyof BillingConfig["addon"])[]) b.addon[k] = n(`addon.${k}`);
  for (const k of Object.keys(b.fee) as (keyof BillingConfig["fee"])[]) b.fee[k] = n(`fee.${k}`);
  for (const k of Object.keys(b.cap) as (keyof BillingConfig["cap"])[]) b.cap[k] = n(`cap.${k}`);
  Object.assign(b, {
    pm_standard: n("price.pm_standard"),
    lp_standard: n("price.lp_standard"),
    tests_basic: n("tests.basic"),
    tests_complete: n("tests.complete"),
    tests_addon_price: n("price.tests_addon"),
    tests_addon_count: n("tests.addon"),
    staff_seat: n("price.staff_seat"),
    staff_subjects: n("staff.subjects"),
    copies_teacher_free: n("copies.teacher_free"),
    copies_teacher_pro: n("copies.teacher_pro"),
    copies_division_base: n("copies.division_base"),
    copies_division_per_paying: n("copies.division_per_paying"),
    commission_percent: n("commission.percent"),
    commission_min_paying_percent: n("commission.min_paying"),
    refund_days: n("refund.days"),
    referral_count: n("referral.count"),
    referral_bonus: n("referral.bonus"),
    referral_valid_months: n("referral.months"),
    helper_voice_per_day: n("helper.voice"),
    helper_text_per_day: n("helper.text"),
    keep_days: n("keep.days"),
  });
  configureBilling(b);
  setPracticePerDay(n("practice.per_day"));
  setQuestionsPerDay(n("practice.questions"));
  setTrialDays(n("trial.days"));
  setCorrectedReportDelayS(n("report.correction_minutes") * 60);
  setLiveValues(
    Object.fromEntries(SETTINGS.filter((d) => d.type === "switch").map((d) => [d.key.slice(3), cfg(d.key) !== false])),
    {
      "practice.per_day": String(n("practice.per_day")),
      "practice.questions": String(n("practice.questions")),
      "trial.days": String(n("trial.days")),
    },
  );
}
applyConfig({});

let loadedAt = 0;
const TTL = 60_000;

/** Reads the admins' settings (at most once a minute in each function) and puts them to work. */
export async function refreshConfig(db: SupabaseClient | null | undefined, now = Date.now()) {
  if (!db || now - loadedAt < TTL) return;
  loadedAt = now;
  try {
    const { data } = await db.from("app_settings").select("key, value").in("key", ["config", "texts"]);
    const row = (k: string) => (data ?? []).find((r: { key: string }) => r.key === k) as { value: string } | undefined;
    applyConfig(row("config")?.value ? JSON.parse(String(row("config")!.value)) : {});
    setOverrides(row("texts")?.value ? JSON.parse(String(row("texts")!.value)) : {});
  } catch (e) {
    console.error("config", e); // keep the values already in use
  }
}

/** True when any setting differs from the code's value. */
export const configChanged = () => Object.keys(values).length > 0;

/** Every setting with its value now, for the Admin page. */
export async function configView(db: SupabaseClient) {
  loadedAt = 0;
  await refreshConfig(db);
  return {
    settings: SETTINGS.map((d) => ({ ...d, value: cfg(d.key), changed: d.key in values })),
  };
}

/** Saves changes (only those different from the default are kept). Returns what was there before, for undo. */
export async function saveConfig(db: SupabaseClient, changes: Record<string, unknown>, now: Date) {
  const before = { ...values };
  const next = { ...values };
  for (const [k, raw] of Object.entries(changes ?? {})) {
    const d = DEFS.get(k);
    if (!d) throw new ConfigError(400, `No setting ${k}.`);
    if (raw === null) {
      delete next[k];
      continue;
    }
    let v: number | boolean;
    if (d.type === "switch") v = raw === true || raw === "true";
    else {
      v = Number(raw);
      if (!Number.isFinite(v)) throw new ConfigError(400, `${d.label}: type a number.`);
      v = d.type === "rupees" ? Math.round(v * 100) / 100 : Math.round(v);
      if (v < (d.min ?? 0) || v > (d.max ?? Infinity)) {
        throw new ConfigError(400, `${d.label}: between ${d.min} and ${d.max}.`);
      }
    }
    if (v === d.def) delete next[k];
    else next[k] = v;
  }
  await writeConfig(db, next, now);
  return { before, after: next };
}

export async function writeConfig(db: SupabaseClient, next: Record<string, unknown>, now: Date) {
  const r = await db.from("app_settings").upsert({
    key: "config",
    value: JSON.stringify(next),
    updated_at: now.toISOString(),
  }, { onConflict: "key" });
  if (r.error) throw new ConfigError(400, r.error.message);
  applyConfig(next);
  loadedAt = Date.now();
}
