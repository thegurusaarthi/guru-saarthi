// Zoho Payments (India): payment links for parent plans.
// API: POST https://payments.zoho.in/api/v1/paymentlinks?account_id=... with "Zoho-oauthtoken" auth,
// scope ZohoPay.payments.CREATE. Webhook event payment_link.paid carries reference_id and payment_link_id.
// We never trust a webhook body on its own: the worker re-reads the link from Zoho before activating a plan.
// TODO(before go-live): confirm the request fields below and add X-Zoho-Webhook-Signature verification
// against Zoho's docs (Settings > Developer Space > Webhooks gives the signing key).

export interface Plan {
  code: "three_subjects" | "all_subjects" | "yearly";
  amount_paise: number;
  months: number;
}

export const PLANS: Record<Plan["code"], Plan> = {
  three_subjects: { code: "three_subjects", amount_paise: 12900, months: 1 },
  all_subjects: { code: "all_subjects", amount_paise: 19900, months: 1 },
  yearly: { code: "yearly", amount_paise: 149900, months: 12 },
};

export interface ZohoConfig {
  accountId: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetchFn?: typeof fetch;
}

export interface PaymentGateway {
  createLink(
    opts: { plan: Plan; reference: string; description: string; phone: string },
  ): Promise<{ id: string; url: string }>;
  isPaid(linkId: string): Promise<boolean>;
}

export class ZohoPayments implements PaymentGateway {
  private token: { value: string; expires: number } | null = null;
  constructor(private cfg: ZohoConfig) {}

  private get f() {
    return this.cfg.fetchFn ?? fetch;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > Date.now() + 60_000) return this.token.value;
    const body = new URLSearchParams({
      refresh_token: this.cfg.refreshToken,
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: "refresh_token",
    });
    const res = await this.f("https://accounts.zoho.in/oauth/v2/token", { method: "POST", body });
    const data = await res.json();
    if (!res.ok || !data.access_token) throw new Error(`Zoho token: ${JSON.stringify(data).slice(0, 200)}`);
    this.token = { value: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  async createLink(opts: { plan: Plan; reference: string; description: string; phone: string }) {
    const expires = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const res = await this.f(`https://payments.zoho.in/api/v1/paymentlinks?account_id=${this.cfg.accountId}`, {
      method: "POST",
      headers: { authorization: `Zoho-oauthtoken ${await this.accessToken()}`, "content-type": "application/json" },
      body: JSON.stringify({
        amount: opts.plan.amount_paise / 100,
        currency: "INR",
        description: opts.description,
        reference_id: opts.reference,
        phone: opts.phone,
        expires_at: expires,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.code !== 0) throw new Error(`Zoho link: ${JSON.stringify(data).slice(0, 300)}`);
    return { id: String(data.payment_links.payment_link_id), url: String(data.payment_links.url) };
  }

  async isPaid(linkId: string): Promise<boolean> {
    const res = await this.f(
      `https://payments.zoho.in/api/v1/paymentlinks/${linkId}?account_id=${this.cfg.accountId}`,
      {
        headers: { authorization: `Zoho-oauthtoken ${await this.accessToken()}` },
      },
    );
    const data = await res.json();
    return res.ok && String(data?.payment_links?.status ?? "").toLowerCase() === "paid";
  }
}

/** Fallback while Zoho API access is pending: fixed links created by hand in the Zoho dashboard.
 *  Activation is then manual (you confirm payments in Zoho and mark the subscription active). */
export class StaticLinks implements PaymentGateway {
  constructor(private links: Partial<Record<Plan["code"], string>>) {}
  async createLink(opts: { plan: Plan }) {
    const url = this.links[opts.plan.code];
    if (!url) throw new Error(`No static link configured for ${opts.plan.code}`);
    return { id: `static:${opts.plan.code}`, url };
  }
  async isPaid() {
    return false;
  }
}
