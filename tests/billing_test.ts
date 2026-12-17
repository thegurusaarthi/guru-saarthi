import { deepStrictEqual as assertEquals } from "node:assert";
import {
  academicYearEnd,
  applyCredits,
  commissionFor,
  divisionAllowance,
  keepUntil,
  monthStartIST,
  parentPlans,
  PLANS,
  referralBonusesDue,
  teacherAllowance,
} from "../supabase/functions/_shared/billing.ts";

Deno.test("plan prices match the website", () => {
  const rs = Object.fromEntries(Object.values(PLANS).map((p) => [p.code, p.amount_paise / 100]));
  assertEquals(rs, {
    s_four: 169,
    s_all: 219,
    s_yearly: 1799,
    d_four: 349,
    d_all: 499,
    d_yearly: 2599,
    teacher_pro: 499,
    paper_maker: 99,
    lesson_planner: 99,
  });
});

Deno.test("parentPlans picks the 4-subject or all-subject plan", () => {
  assertEquals(parentPlans("school", 4, 8).monthly.code, "s_four");
  assertEquals(parentPlans("school", 8, 8).monthly.code, "s_all");
  assertEquals(parentPlans("degree", 4, 6).monthly.code, "d_four");
  assertEquals(parentPlans("degree", 6, 6).yearly.code, "d_yearly");
});

Deno.test("copy limits", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  assertEquals(teacherAllowance("free", null, now), 150);
  assertEquals(teacherAllowance("pro", "2027-01-12T00:00:00Z", now), 1000);
  assertEquals(teacherAllowance("pro", "2026-12-01T00:00:00Z", now), 150); // lapsed
  assertEquals(divisionAllowance("jr_college", 31), 3500);
  assertEquals(divisionAllowance("degree", 35), 4000);
});

Deno.test("months start at midnight India time", () => {
  assertEquals(monthStartIST(new Date("2026-12-31T20:00:00Z")), "2026-12-31T18:30:00.000Z"); // 1 Jan IST
  assertEquals(monthStartIST(new Date("2026-12-12T10:00:00Z")), "2026-11-30T18:30:00.000Z");
});

Deno.test("commission: tuition always, institutions only at 50% paying", () => {
  assertEquals(commissionFor(21900, { type: "tuition", teacherId: "t" }), { amount_paise: 5475, note: "tuition 25%" });
  const inst = (paying: number) =>
    commissionFor(21900, { type: "institution", institutionId: "i", divisionId: "d", paying, students: 40 })
      .amount_paise;
  assertEquals(inst(19), 0);
  assertEquals(inst(20), 5475);
  assertEquals(commissionFor(21900, null).amount_paise, 0);
  // Once GST-registered: 25% of the price excluding GST (₹219 / 1.18 = ₹185.59 → ₹46.40).
  assertEquals(commissionFor(21900, { type: "tuition", teacherId: "t" }, 0.18).amount_paise, 4640);
});

Deno.test("referral credit: one ₹300 credit per 10 qualified referrals", () => {
  assertEquals(referralBonusesDue(9, 0), 0);
  assertEquals(referralBonusesDue(10, 0), 1);
  assertEquals(referralBonusesDue(10, 1), 0);
  assertEquals(referralBonusesDue(25, 1), 1);
});

Deno.test("credits: earliest expiry first, expired credit ignored", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  const r = applyCredits(19900, [
    { id: "late", remaining_paise: 30000, expires_at: "2027-06-01T00:00:00Z" },
    { id: "soon", remaining_paise: 5000, expires_at: "2027-02-01T00:00:00Z" },
    { id: "gone", remaining_paise: 30000, expires_at: "2027-01-01T00:00:00Z" },
  ], now);
  assertEquals(r, { charge_paise: 0, uses: [{ id: "soon", paise: 5000 }, { id: "late", paise: 14900 }] });
  assertEquals(applyCredits(14900, [], now).charge_paise, 14900);
});

Deno.test("storage: 30 days by default, academic year end when chosen", () => {
  const up = new Date("2026-12-12T06:00:00Z");
  assertEquals(keepUntil(up, false).toISOString(), "2027-01-11T06:00:00.000Z");
  assertEquals(keepUntil(up, true).toISOString().slice(0, 10), "2027-05-31");
  assertEquals(academicYearEnd(new Date("2027-07-01T00:00:00Z")).toISOString().slice(0, 10), "2028-05-31");
  assertEquals(academicYearEnd(up, "2027-04-30").toISOString().slice(0, 10), "2027-04-30");
});
