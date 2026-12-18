// The on/off switches of the Admin page's settings, and prices and limits as people see them ("₹1,799"), for code
// that checks a switch or prints a price. Prices come from billing.ts, which always holds the values in use (the
// Admin page's, once config.ts has put them to work); billing.ts imports nothing, so any module can use this.

import { billingNow } from "./billing.ts";

let switches: Record<string, boolean> = {};
let extra: Record<string, string> = {};

/** A switch from "Prices, limits and switches" (on unless an admin turned it off). */
export const on = (name: string) => switches[name] !== false;

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const num = (n: number) => n.toLocaleString("en-IN");

/** Every price and limit as shown to people, e.g. "price.s_four" → "₹169". */
export function allShown(): Record<string, string> {
  const b = billingNow();
  const out: Record<string, string> = { ...extra };
  for (const [k, v] of Object.entries(b.price)) out[`price.${k}`] = inr(v);
  for (const [k, v] of Object.entries(b.addon)) out[`addon.${k}`] = inr(v);
  for (const [k, v] of Object.entries(b.fee)) out[`fee.${k}`] = inr(v);
  for (const [k, v] of Object.entries(b.cap)) out[`cap.${k}`] = num(v);
  Object.assign(out, {
    "price.pm_standard": inr(b.pm_standard),
    "price.lp_standard": inr(b.lp_standard),
    "tests.basic": num(b.tests_basic),
    "tests.complete": num(b.tests_complete),
    "price.tests_addon": inr(b.tests_addon_price),
    "tests.addon": num(b.tests_addon_count),
    "price.staff_seat": inr(b.staff_seat),
    "staff.subjects": num(b.staff_subjects),
    "copies.teacher_free": num(b.copies_teacher_free),
    "copies.teacher_pro": num(b.copies_teacher_pro),
    "copies.division_base": num(b.copies_division_base),
    "copies.division_per_paying": num(b.copies_division_per_paying),
    "commission.percent": `${b.commission_percent}%`,
    "commission.min_paying": `${b.commission_min_paying_percent}%`,
    "referral.count": num(b.referral_count),
    "referral.bonus": inr(b.referral_bonus),
    "referral.months": num(b.referral_valid_months),
    "refund.days": num(b.refund_days),
    "helper.voice": num(b.helper_voice_per_day),
    "keep.days": num(b.keep_days),
    "save.s_yearly": inr(Math.max(0, 12 * b.price.s_all - b.price.s_yearly)),
    "save.d_yearly": inr(Math.max(0, 12 * b.price.d_all - b.price.d_yearly)),
  });
  return out;
}
export const shown = (key: string) => allShown()[key];

/** Set by config.ts: the switches, and shown values that don't live in billing.ts (practice, trials). */
export function setLiveValues(s: Record<string, boolean>, more: Record<string, string>) {
  switches = s;
  extra = more;
}

/** The message a turned-off feature gives. */
export const OFF = "This is switched off for now. Please try again later, or write to help@flairbary.in.";
