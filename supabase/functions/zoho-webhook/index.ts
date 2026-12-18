// Zoho Payments webhook (payment_link.paid). The body is only a hint: the worker confirms
// the payment with Zoho's API before activating anything, so a forged call cannot unlock a plan.
// Protect the URL with a secret query parameter as well: .../zoho-webhook?key=<ZOHO_WEBHOOK_KEY>

import { refreshConfig } from "../_shared/config.ts";
import { env, services } from "../_shared/env.ts";

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method !== "POST" || url.searchParams.get("key") !== env("ZOHO_WEBHOOK_KEY")) {
    return new Response("forbidden", { status: 403 });
  }
  // deno-lint-ignore no-explicit-any
  const body: any = await req.json().catch(() => ({}));
  const event = String(body?.event_type ?? body?.event ?? "");
  const ref = body?.event_object?.payment_link?.reference_id ?? body?.reference_id ??
    body?.data?.payment_link?.reference_id;
  if (event.startsWith("payment_link.paid") && ref) {
    const s = services();
    await refreshConfig(s.db); // prices, limits and switches from the Admin page
    await s.repo.enqueue("payment_paid", { subscription_id: String(ref) });
  }
  return new Response("ok");
});
