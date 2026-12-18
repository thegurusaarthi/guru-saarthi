// Prices, limits and switches from the Admin page: saved, put to work (charges, limits, messages, the website's
// shown values), turned off features, and undo from the activity log.

import { deepStrictEqual as assertEquals, ok as assert, rejects } from "node:assert";
import { applyConfig, cfg, configView, saveConfig, writeConfig } from "../supabase/functions/_shared/config.ts";
import {
  addonCharge,
  commissionFor,
  divisionAllowance,
  parentUploads,
  PLANS,
  STAFF_SEAT,
  teacherAllowance,
  TESTS_ADDON,
} from "../supabase/functions/_shared/billing.ts";
import { PRACTICE_PER_DAY } from "../supabase/functions/_shared/practice_papers.ts";
import { allShown, on } from "../supabase/functions/_shared/live_values.ts";
import { t } from "../supabase/functions/_shared/i18n.ts";
import { liveBundle } from "../supabase/functions/_shared/site_edit.ts";
import { MemDb } from "./memory_db.ts";

const NOW = new Date("2026-12-18T10:00:00Z");

Deno.test("config: defaults are the code's values; changes are charged, limited and shown", async () => {
  applyConfig({});
  assertEquals([PLANS.s_all.amount_paise, cfg("price.s_all"), allShown()["price.s_yearly"]], [21900, 219, "₹1,799"]);
  assert(t("en", "quota_more_teacher").includes("₹499/month for 1,000 copies"));
  assert(t("mr", "pro_link", { url: "u" }).includes("₹499"));

  const db = new MemDb() as never;
  await rejects(() => saveConfig(db, { "price.s_all": 0 }, NOW), /between/);
  await rejects(() => saveConfig(db, { "nope": 1 }, NOW), /No setting/);
  const out = await saveConfig(db, {
    "price.s_all": 249,
    "price.teacher_pro": 599,
    "copies.teacher_pro": 1500,
    "tests.complete": 12,
    "price.tests_addon": 59,
    "tests.addon": 25,
    "price.staff_seat": 99,
    "commission.percent": 20,
    "practice.per_day": 5,
    "cap.school": 4000,
    "on.practice_papers": false,
    "price.s_four": 169, // the same as the code: not kept
  }, NOW);
  assertEquals(Object.keys(out.after).includes("price.s_four"), false);
  assertEquals(PLANS.s_all.amount_paise, 24900);
  assertEquals(PLANS.teacher_pro.amount_paise, 59900);
  assertEquals(teacherAllowance("pro", null, NOW), 1500);
  assertEquals(parentUploads("s_all", "2027-01-01", NOW), 12 + 25);
  assertEquals([TESTS_ADDON.paise, TESTS_ADDON.label, STAFF_SEAT.paise], [5900, "25 more tests a month", 9900]);
  assertEquals(commissionFor(10000, { type: "tuition", teacherId: "t" }).amount_paise, 2000);
  assertEquals(PRACTICE_PER_DAY, 5);
  assertEquals(divisionAllowance("school", 100), 4000);
  assertEquals(on("practice_papers"), false);
  assert(addonCharge("s_all", new Date("2026-12-01"), new Date("2027-01-01"), new Date("2026-12-01")).full_paise > 0);
  // Messages and the website show the new values.
  assert(t("en", "quota_more_teacher").includes("₹599/month for 1,500 copies"));
  assertEquals(allShown()["save.s_yearly"], "₹1,189"); // 12 × 249 − 1,799
  const bundle = await liveBundle(db) as { cfg?: Record<string, string> };
  assertEquals(bundle.cfg?.["price.s_all"], "₹249");

  // The Admin page sees every setting, the changed ones marked.
  const view = await configView(db);
  const s = view.settings.find((x) => x.key === "price.s_all")!;
  assertEquals([s.value, s.changed, s.def], [249, true, 219]);

  // Undo (the activity log puts back what was there before); null puts one back to the code's value.
  await writeConfig(db, out.before, NOW);
  assertEquals([PLANS.s_all.amount_paise, on("practice_papers")], [21900, true]);
  await saveConfig(db, { "price.s_all": 199 }, NOW);
  await saveConfig(db, { "price.s_all": null }, NOW);
  assertEquals(PLANS.s_all.amount_paise, 21900);
  assertEquals((await liveBundle(db) as { cfg?: unknown }).cfg, undefined);
  applyConfig({});
});
