// Plans, copy limits, commission, referral credit and daily limits.
// Pure functions only, so every money rule is unit-tested in tests/billing_test.ts.

export type Track = "school" | "degree";
export type InstitutionKind = "school" | "jr_college" | "degree";

export type PlanCode =
  | "s_four"
  | "s_all"
  | "s_yearly"
  | "d_four"
  | "d_all"
  | "d_yearly"
  | "teacher_pro"
  | "paper_maker"
  | "lesson_planner";

export interface Plan {
  code: PlanCode;
  amount_paise: number;
  months: number;
  track: Track | "teacher";
  /** 4 = any four subjects; "all" = all subjects of the course. */
  subjects: 4 | "all" | null;
  label: string;
}

export const PLANS: Record<PlanCode, Plan> = {
  s_four: {
    code: "s_four",
    amount_paise: 16900,
    months: 1,
    track: "school",
    subjects: 4,
    label: "Basic (any 4 subjects)",
  },
  s_all: {
    code: "s_all",
    amount_paise: 21900,
    months: 1,
    track: "school",
    subjects: "all",
    label: "Complete (all 8 subjects)",
  },
  s_yearly: {
    code: "s_yearly",
    amount_paise: 179900,
    months: 12,
    track: "school",
    subjects: "all",
    label: "Yearly (all subjects, 12 months)",
  },
  d_four: {
    code: "d_four",
    amount_paise: 34900,
    months: 1,
    track: "degree",
    subjects: 4,
    label: "Basic (any 4 course subjects)",
  },
  d_all: {
    code: "d_all",
    amount_paise: 49900,
    months: 1,
    track: "degree",
    subjects: "all",
    label: "Complete (all course subjects)",
  },
  d_yearly: {
    code: "d_yearly",
    amount_paise: 259900,
    months: 12,
    track: "degree",
    subjects: "all",
    label: "Yearly (all course subjects, 12 months)",
  },
  teacher_pro: {
    code: "teacher_pro",
    amount_paise: 49900,
    months: 1,
    track: "teacher",
    subjects: null,
    label: "Teacher Pro",
  },
  paper_maker: {
    code: "paper_maker",
    amount_paise: 9900,
    months: 1,
    track: "teacher",
    subjects: null,
    label: "Paper Maker (30 papers a month)",
  },
  lesson_planner: {
    code: "lesson_planner",
    amount_paise: 9900,
    months: 1,
    track: "teacher",
    subjects: null,
    label: "Lesson planner",
  },
};

/** Teacher add-ons on top of Teacher Pro. */
export type TeacherAddon = "paper_maker" | "lesson_planner";
export const TEACHER_ADDONS: TeacherAddon[] = ["paper_maker", "lesson_planner"];

/** Paper Maker for schools and colleges, per standard per academic year (Zoho Books invoice). */
export let PAPER_MAKER_STANDARD_PAISE = 99900;
/** Lesson planner for schools and colleges, per standard per academic year (Zoho Books invoice). */
export let LESSON_PLANNER_STANDARD_PAISE = 99900;

/** Onboarding fee per standard (or year of a degree course) per academic year, invoiced through Zoho Books. */
export const ONBOARDING_FEE_PAISE: Record<InstitutionKind, number> = {
  school: 149900,
  jr_college: 149900,
  degree: 249900,
};

export function isPlanCode(s: string): s is PlanCode {
  return s in PLANS;
}

/** The monthly plan that matches what the parent chose, and the yearly alternative. */
export function parentPlans(
  track: Track,
  subjectCount: number,
  totalSubjects: number,
): { monthly: Plan; yearly: Plan } {
  const all = totalSubjects > 0 && subjectCount >= totalSubjects;
  if (track === "degree") return { monthly: all ? PLANS.d_all : PLANS.d_four, yearly: PLANS.d_yearly };
  return { monthly: all ? PLANS.s_all : PLANS.s_four, yearly: PLANS.s_yearly };
}

// ---------- second enrolment of the same child ----------

/** Half-price add-on when the same child is also enrolled through a second tuition class, school or college. */
export type ParentPlanCode = Exclude<PlanCode, "teacher_pro" | TeacherAddon>;

export const ADDON_PAISE: Record<ParentPlanCode, number> = {
  s_four: 8500,
  s_all: 10900,
  s_yearly: 89900,
  d_four: 17500,
  d_all: 24900,
  d_yearly: 129900,
};

/** First add-on payment, pro-rated to the days left on the main plan (whole rupees, at least ₹1). */
export function addonCharge(
  mainPlan: PlanCode,
  periodStart: Date,
  periodEnd: Date,
  now: Date,
): { full_paise: number; charge_paise: number } {
  if (mainPlan === "teacher_pro" || TEACHER_ADDONS.includes(mainPlan as TeacherAddon)) {
    throw new Error("no add-on for teacher plans");
  }
  const full = ADDON_PAISE[mainPlan as ParentPlanCode];
  const total = periodEnd.getTime() - periodStart.getTime();
  const left = Math.max(0, periodEnd.getTime() - now.getTime());
  const share = total > 0 ? Math.min(1, left / total) : 0;
  const charge = Math.max(100, Math.round((full * share) / 100) * 100);
  return { full_paise: full, charge_paise: charge };
}

// ---------- tests parents check themselves ----------

/** Tests a parent can check each month by uploading the question paper, the answer key and the child's answers. */
export const PARENT_UPLOADS: Record<string, number> = {
  s_four: 4,
  d_four: 4,
  s_all: 10,
  d_all: 10,
  s_yearly: 10,
  d_yearly: 10,
};
/**
 * Add-on for a child on a paid plan: 20 more tests a month for ₹49 a month (25 until 17 Dec 2026). No commission is
 * paid on it (each test costs about ₹1.65 to read and check, plus about ₹0.15 for the step marks and red pen, so
 * 20 tests cost about ₹36).
 */
export const TESTS_ADDON: { code: "tests25"; paise: number; tests: number; days: number; label: string } = {
  code: "tests25",
  paise: 4900,
  tests: 20,
  days: 30,
  label: "20 more tests a month",
};
export const parentUploads = (plan: string | null | undefined, addonUntil?: string | null, now?: Date) =>
  plan ? (PARENT_UPLOADS[plan] ?? 0) + (addonUntil && now && new Date(addonUntil) > now ? TESTS_ADDON.tests : 0) : 0;

// ---------- staff access for schools, colleges and tuition classes ----------

/** ₹49 a year for each staff member; each chooses 2 subjects for the paid year. */
export const STAFF_SEAT: { paise: number; months: number; subjects: number } = { paise: 4900, months: 12, subjects: 2 };

// ---------- copy limits ----------

export let TEACHER_FREE_COPIES = 150;
export let TEACHER_PRO_COPIES = 1000;
export let DIVISION_BASE_COPIES = 800;
export let DIVISION_COPIES_PER_PAYING = 100;
export const DIVISION_CAP: Record<InstitutionKind, number> = { school: 3500, jr_college: 3500, degree: 4000 };

/** Copies a month for students without a paid plan. Copies of subscribed students never count. */
/** Teacher Pro is active (tuition teachers). School and college teachers are covered by their institution. */
export function teacherIsPro(plan: string, planUntil: string | null, now: Date): boolean {
  return plan === "pro" && (!planUntil || new Date(planUntil) > now);
}

export function teacherAllowance(plan: string, planUntil: string | null, now: Date): number {
  return teacherIsPro(plan, planUntil, now) ? TEACHER_PRO_COPIES : TEACHER_FREE_COPIES;
}

export function divisionAllowance(kind: InstitutionKind, payingStudents: number): number {
  return Math.min(DIVISION_CAP[kind], DIVISION_BASE_COPIES + DIVISION_COPIES_PER_PAYING * Math.max(0, payingStudents));
}

/** First day of the month in India time, as an ISO timestamp, for counting monthly copies. */
export function monthStartIST(now: Date): string {
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  const start = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 5.5 * 3600e3;
  return new Date(start).toISOString();
}

/** Calendar date in India, e.g. "2026-12-12". */
export function dayIST(now: Date): string {
  return new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
}

// ---------- commission ----------

/** Share of what the parent pays that goes to the class, school or college (25% from 16 Dec 2026; was 30%). */
export let COMMISSION_RATE = 0.25;
export let INSTITUTION_MIN_PAYING_SHARE = 0.5;

export type CommissionSource =
  | { type: "tuition"; teacherId: string }
  | { type: "institution"; institutionId: string; divisionId: string; paying: number; students: number };

/** 25% to the tuition class, school or college through which the child joined first, on the "Net Fee" of the
 *  partner agreements: what the parent paid, excluding GST. `gstRate` is 0 while Flairbary is not GST-registered
 *  (GST_RATE setting, e.g. 0.18 once registered). Schools and colleges earn it only when at least half of the
 *  division has a paid plan. */
export function commissionFor(
  amountPaise: number,
  source: CommissionSource | null,
  gstRate = 0,
): { amount_paise: number; note: string } {
  if (!source) return { amount_paise: 0, note: "no source" };
  const netFee = gstRate > 0 ? amountPaise / (1 + gstRate) : amountPaise;
  if (source.type === "tuition") {
    return { amount_paise: Math.round(netFee * COMMISSION_RATE), note: `tuition ${COMMISSION_RATE * 100}%` };
  }
  const share = source.students > 0 ? source.paying / source.students : 0;
  if (share < INSTITUTION_MIN_PAYING_SHARE) {
    return { amount_paise: 0, note: `division ${(share * 100).toFixed(0)}% paying, below 50%` };
  }
  return {
    amount_paise: Math.round(netFee * COMMISSION_RATE),
    note: `division ${(share * 100).toFixed(0)}% paying`,
  };
}

// ---------- referral credit ----------

export let REFUND_WINDOW_DAYS = 7;
export let REFERRALS_PER_BONUS = 10;
export let REFERRAL_BONUS_PAISE = 30000;
export let CREDIT_VALID_MONTHS = 5;

/** How many new ₹300 credits are due, given qualified referrals so far and credits already given. */
export function referralBonusesDue(qualifiedReferrals: number, bonusesGiven: number): number {
  return Math.max(0, Math.floor(qualifiedReferrals / REFERRALS_PER_BONUS) - bonusesGiven);
}

export function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

export interface Credit {
  id: string;
  remaining_paise: number;
  expires_at: string;
}

/** Use the credits that expire first. Returns what is left to pay and which credits to draw from. */
export function applyCredits(
  amountPaise: number,
  credits: Credit[],
  now: Date,
): { charge_paise: number; uses: { id: string; paise: number }[] } {
  let left = amountPaise;
  const uses: { id: string; paise: number }[] = [];
  const usable = credits.filter((c) => c.remaining_paise > 0 && new Date(c.expires_at) > now)
    .sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  for (const c of usable) {
    if (left <= 0) break;
    const take = Math.min(left, c.remaining_paise);
    uses.push({ id: c.id, paise: take });
    left -= take;
  }
  return { charge_paise: left, uses };
}

// ---------- study helper ----------

export let VOICE_REPLIES_PER_DAY = 3;
export let TEXT_REPLIES_PER_DAY = 30; // fair use; not advertised as a number

// ---------- storage ----------

export let DEFAULT_KEEP_DAYS = 30;

/** End of the academic year that contains `d`: 31 May, or the institution's own year end. */
export function academicYearEnd(d: Date, yearEnd?: string | null): Date {
  if (yearEnd) {
    const ye = new Date(yearEnd + "T23:59:59+05:30");
    if (ye > d) return ye;
  }
  const y = d.getUTCMonth() >= 5 ? d.getUTCFullYear() + 1 : d.getUTCFullYear(); // June onwards -> next May
  return new Date(`${y}-05-31T23:59:59+05:30`);
}

/** When the photos of a copy are deleted. */
export function keepUntil(uploadedAt: Date, keepYear: boolean, yearEnd?: string | null): Date {
  const thirty = new Date(uploadedAt.getTime() + DEFAULT_KEEP_DAYS * 864e5);
  if (!keepYear) return thirty;
  const end = academicYearEnd(uploadedAt, yearEnd);
  return end > thirty ? end : thirty;
}

/** Minutes a teacher would spend checking one copy by hand; used for the "time saved" line. */
export const MINUTES_SAVED_PER_COPY = 5;

// ---------- changed from the Admin page ----------

/** Every amount and limit above, as admins see it (rupees, counts, percentages). */
export interface BillingConfig {
  price: Record<PlanCode, number>;
  addon: Record<ParentPlanCode, number>;
  fee: Record<InstitutionKind, number>;
  pm_standard: number;
  lp_standard: number;
  tests_basic: number;
  tests_complete: number;
  tests_addon_price: number;
  tests_addon_count: number;
  staff_seat: number;
  staff_subjects: number;
  copies_teacher_free: number;
  copies_teacher_pro: number;
  copies_division_base: number;
  copies_division_per_paying: number;
  cap: Record<InstitutionKind, number>;
  commission_percent: number;
  commission_min_paying_percent: number;
  refund_days: number;
  referral_count: number;
  referral_bonus: number;
  referral_valid_months: number;
  helper_voice_per_day: number;
  helper_text_per_day: number;
  keep_days: number;
}

const r = (paise: number) => paise / 100;
/** What the code says (before any change in the Admin page). */
export const BILLING_DEFAULTS: BillingConfig = billingNow();

export function billingNow(): BillingConfig {
  return {
    price: Object.fromEntries(Object.values(PLANS).map((p) => [p.code, r(p.amount_paise)])) as Record<PlanCode, number>,
    addon: Object.fromEntries(Object.entries(ADDON_PAISE).map(([k, v]) => [k, r(v)])) as Record<ParentPlanCode, number>,
    fee: Object.fromEntries(Object.entries(ONBOARDING_FEE_PAISE).map(([k, v]) => [k, r(v)])) as Record<
      InstitutionKind,
      number
    >,
    pm_standard: r(PAPER_MAKER_STANDARD_PAISE),
    lp_standard: r(LESSON_PLANNER_STANDARD_PAISE),
    tests_basic: PARENT_UPLOADS.s_four,
    tests_complete: PARENT_UPLOADS.s_all,
    tests_addon_price: r(TESTS_ADDON.paise),
    tests_addon_count: TESTS_ADDON.tests,
    staff_seat: r(STAFF_SEAT.paise),
    staff_subjects: STAFF_SEAT.subjects,
    copies_teacher_free: TEACHER_FREE_COPIES,
    copies_teacher_pro: TEACHER_PRO_COPIES,
    copies_division_base: DIVISION_BASE_COPIES,
    copies_division_per_paying: DIVISION_COPIES_PER_PAYING,
    cap: { ...DIVISION_CAP },
    commission_percent: Math.round(COMMISSION_RATE * 100),
    commission_min_paying_percent: Math.round(INSTITUTION_MIN_PAYING_SHARE * 100),
    refund_days: REFUND_WINDOW_DAYS,
    referral_count: REFERRALS_PER_BONUS,
    referral_bonus: r(REFERRAL_BONUS_PAISE),
    referral_valid_months: CREDIT_VALID_MONTHS,
    helper_voice_per_day: VOICE_REPLIES_PER_DAY,
    helper_text_per_day: TEXT_REPLIES_PER_DAY,
    keep_days: DEFAULT_KEEP_DAYS,
  };
}

/** Puts the Admin page's amounts and limits to work (or back to the defaults); prices are charged from these. */
export function configureBilling(c: BillingConfig) {
  const p = (rupees: number) => Math.round(rupees * 100);
  for (const code of Object.keys(PLANS) as PlanCode[]) PLANS[code].amount_paise = p(c.price[code]);
  for (const code of Object.keys(ADDON_PAISE) as ParentPlanCode[]) ADDON_PAISE[code] = p(c.addon[code]);
  for (const k of Object.keys(ONBOARDING_FEE_PAISE) as InstitutionKind[]) ONBOARDING_FEE_PAISE[k] = p(c.fee[k]);
  for (const k of Object.keys(DIVISION_CAP) as InstitutionKind[]) DIVISION_CAP[k] = c.cap[k];
  PAPER_MAKER_STANDARD_PAISE = p(c.pm_standard);
  LESSON_PLANNER_STANDARD_PAISE = p(c.lp_standard);
  PARENT_UPLOADS.s_four = PARENT_UPLOADS.d_four = c.tests_basic;
  PARENT_UPLOADS.s_all =
    PARENT_UPLOADS.d_all =
    PARENT_UPLOADS.s_yearly =
    PARENT_UPLOADS.d_yearly =
      c.tests_complete;
  TESTS_ADDON.paise = p(c.tests_addon_price);
  TESTS_ADDON.tests = c.tests_addon_count;
  TESTS_ADDON.label = `${c.tests_addon_count} more tests a month`;
  STAFF_SEAT.paise = p(c.staff_seat);
  STAFF_SEAT.subjects = c.staff_subjects;
  TEACHER_FREE_COPIES = c.copies_teacher_free;
  TEACHER_PRO_COPIES = c.copies_teacher_pro;
  DIVISION_BASE_COPIES = c.copies_division_base;
  DIVISION_COPIES_PER_PAYING = c.copies_division_per_paying;
  COMMISSION_RATE = c.commission_percent / 100;
  INSTITUTION_MIN_PAYING_SHARE = c.commission_min_paying_percent / 100;
  REFUND_WINDOW_DAYS = c.refund_days;
  REFERRALS_PER_BONUS = c.referral_count;
  REFERRAL_BONUS_PAISE = p(c.referral_bonus);
  CREDIT_VALID_MONTHS = c.referral_valid_months;
  VOICE_REPLIES_PER_DAY = c.helper_voice_per_day;
  TEXT_REPLIES_PER_DAY = c.helper_text_per_day;
  DEFAULT_KEEP_DAYS = c.keep_days;
}
