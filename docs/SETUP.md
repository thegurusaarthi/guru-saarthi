# Flairbary — setup guide

Follow the steps in order. **Never paste keys, tokens or passwords into a chat.** They go only into GitHub secrets,
Supabase secrets or Supabase Vault, as described below.

Time needed: about 45 minutes, plus waiting time for Meta and Zoho reviews.

---

## 1. GitHub secrets (repository → Settings → Secrets and variables → Actions)

| Secret                      | Where to get it                                                 | Status    |
| --------------------------- | --------------------------------------------------------------- | --------- |
| `GEMINI_API_KEY`            | Google AI Studio → API keys (project with billing on)           | done      |
| `SUPABASE_URL`              | Supabase → Project Settings → API → Project URL                 | done      |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role`              | done      |
| `SUPABASE_DB_PASSWORD`      | the database password you chose                                 | done      |
| `SUPABASE_ACCESS_TOKEN`     | supabase.com → your avatar → Account → Access Tokens → Generate | **to do** |
| `SUPABASE_PROJECT_REF`      | the part before `.supabase.co` in your Project URL              | **to do** |
| `WHATSAPP_PHONE_NUMBER_ID`  | `1499436666587440` (test number)                                | **to do** |

The last three let the **Deploy to Supabase** workflow push the database and functions automatically.

## 2. Deploy

1. Merge the pull request into `main` (or open **Actions → Deploy to Supabase → Run workflow**).
2. The workflow creates all tables and deploys three functions: `whatsapp-webhook`, `worker`, `zoho-webhook`.

## 3. Supabase function secrets (Supabase → Edge Functions → Secrets)

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically. Add:

| Secret                     | Value                                                  |
| -------------------------- | ------------------------------------------------------ |
| `GEMINI_API_KEY`           | same key as in GitHub                                  |
| `WHATSAPP_TOKEN`           | permanent token from step 4                            |
| `WHATSAPP_PHONE_NUMBER_ID` | `1499436666587440`                                     |
| `WHATSAPP_APP_SECRET`      | Meta app → App settings → Basic → App secret           |
| `WHATSAPP_VERIFY_TOKEN`    | any long random text you make up (used once in step 4) |
| `WHATSAPP_DISPLAY_NUMBER`  | `15556532287` for the test number (digits only)        |
| `WORKER_SECRET`            | another long random text you make up                   |
| `ZOHO_WEBHOOK_KEY`         | another long random text (used in step 6)              |

Optional:

| Secret                                                         | Purpose                                                                                                                             |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `GEMINI_MODEL_READ`, `GEMINI_MODEL_MARK`, `GEMINI_MODEL_WRITE` | Override model ids (default `gemini-3.5-flash-lite`). Check the exact ids in AI Studio.                                             |
| `TTS_ENABLED`                                                  | Voice notes are on by default (Google Cloud WaveNet voices); set `false` to turn them off.                                          |
| `TTS_MODEL`, `TTS_VOICE`                                       | Optional: a Gemini-TTS model id and voice instead of WaveNet (costs several times more per note).                                   |
| `TTS_API_KEY`                                                  | Optional: a separate Google Cloud key with the Text-to-Speech API enabled (defaults to the Gemini key).                             |
| `SITE_URL`                                                     | Website for referral links, default `https://flairbary.in`.                                                                         |
| `GEMINI_BATCH`                                                 | Copies of students without a plan use Gemini batch mode (half price, within 24 hours). `false` checks them at once.                 |
| `BREVO_API_KEY`, `EMAIL_FROM`                                  | Weekly dashboard email (Brevo free plan, 300 emails a day). Verify the sender address (default `help@flairbary.in`) in Brevo first. |
| `DASHBOARD_ORIGINS`                                            | Websites allowed to load dashboards, default `https://flairbary.in,https://www.flairbary.in`.                                       |

## 4. WhatsApp (Meta)

Already done: app **Guru Saarthi Dev**, test number **+1 555 653 2287**, your number verified as a test recipient. The
test number can only message up to 5 verified numbers — enough for building and a tiny pilot.

**Permanent token** (the one on the API Setup page expires in 24 hours):

1. Open business.facebook.com → Settings → Users → **System users** → Add → name `guru-saarthi-bot`, role Admin.
2. **Assign assets**: the app _Guru Saarthi Dev_ (full control) and your WhatsApp account (full control).
3. **Generate token** → app _Guru Saarthi Dev_ → expiry **Never** → permissions `whatsapp_business_messaging` and
   `whatsapp_business_management`.
4. Copy it straight into the Supabase secret `WHATSAPP_TOKEN`.

**Webhook**:

1. Meta app → WhatsApp → **Configuration** → Webhook → Edit.
2. Callback URL: `https://<project-ref>.supabase.co/functions/v1/whatsapp-webhook`
3. Verify token: the same text as `WHATSAPP_VERIFY_TOKEN`. Click **Verify and save**.
4. Under Webhook fields, **Subscribe** to `messages`.

**Test**: from your phone, send `Hi` to +1 555 653 2287. You should get the language menu.

**Going live later** needs a real number not already on WhatsApp, business verification and display-name approval in
Meta Business Manager.

## 5. Background worker (Supabase → SQL Editor)

Run once, with your own values:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<same text as WORKER_SECRET>', 'worker_secret');
```

The migration already schedules the worker every minute and a daily 03:00 IST clean-up of photos older than 30 days.

## 6. Zoho Payments, Billing and Books

1. Create the Zoho Payments account (India) and finish verification (Zoho says 2–3 business days).
2. Connect it to Zoho Books and Zoho Billing so payments land in your accounts with GST invoices.
3. API access: open api-console.zoho.in → **Self Client** → generate a code with scopes
   `ZohoPay.payments.CREATE,ZohoPay.payments.READ` → exchange it for a refresh token. Add Supabase secrets
   `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_PAYMENTS_ACCOUNT_ID`.
4. Webhook: Zoho Payments → Settings → Developer Space → Webhooks → URL
   `https://<project-ref>.supabase.co/functions/v1/zoho-webhook?key=<ZOHO_WEBHOOK_KEY>`, event `payment_link.paid`.

Until step 3 is done, the bot cannot create payment links; parents who type _plans_ get a polite "not understood" reply.
Fallback: fixed payment links made by hand in Zoho, as secrets `ZOHO_STATIC_LINK_S_FOUR`, `ZOHO_STATIC_LINK_ALL`,
`ZOHO_STATIC_LINK_S_YEARLY`, `ZOHO_STATIC_LINK_D_FOUR`, `ZOHO_STATIC_LINK_D_ALL`, `ZOHO_STATIC_LINK_D_YEARLY`,
`ZOHO_STATIC_LINK_PRO` (plans are then activated by hand).

Refunds: after refunding in Zoho, set `refunded_at` on the subscription row so the refund is not counted as a referral.

## 6a. Dashboards

The `dashboard` function serves the data and `website/dashboard.html` (on flairbary.in) shows it. Teachers send
`dashboard`, Principals / HoDs send `dashboard`, parents on a plan send `dashboard` or `progress`; each gets a private
link valid for 7 days. Teachers and Principals can send `email name@example.com` for the link every Monday.

## 6a-2. Paper Maker

Tuition teachers on Teacher Pro send `buy paper maker` (₹99/month, 30 papers), then `paper maker` for their private
link. For a school or college standard (₹999 per standard per year, invoiced in Zoho Books), switch it on after payment:

```sql
update institution_standards set paper_maker = true
where institution_id = '<institution id>' and standard_label = '8' and academic_year = '2026-27';
```

Staff of that school then send `paper maker`. Fair use: 30 papers per standard a month. Generated questions are checked
against stored questions so no school's paper is copied into another's.

## 6b. Onboarding a school or college (Supabase → SQL Editor)

```sql
-- 1. The institution and its Principal / Head of Department (WhatsApp number, digits only). Note the staff_code.
select * from add_institution('school', 'Sunrise High School', 'Chembur', '919800000000');
-- kind: 'school', 'jr_college' or 'degree'

-- 2. One row per standard (or course year) per academic year: the onboarding fee, invoiced in Zoho Books.
insert into institution_standards (institution_id, standard_label, board, academic_year, fee_paise)
values ('<institution id>', '8', 'STATE', '2026-27', 149900);
-- degree colleges: add the course subjects, fee 249900
-- insert into institution_standards (institution_id, standard_label, course_subjects, academic_year, fee_paise)
-- values ('<id>', 'FY BCom', '{Accountancy,Economics,Business Law,Maths,English}', '2026-27', 249900);
-- when the invoice is paid: update institution_standards set paid_at = now() where id = '<id>';

-- 3. Divisions. Each returns the parent join code for that division.
select * from add_division('<institution id>', '8', 'A');
select * from add_division('<institution id>', '8', 'B');
```

Staff send `STAFF <staff_code>` to the Flairbary number, then `class 8A`. Parents join with the division link the bot
shows the teacher (`code`). The Principal sends `report` for the analysis.

## 7. Gold set (accuracy testing)

1. Collect teacher-marked copies with parents' consent and names covered.
2. Build `cases.json` as described at the top of `eval/run_gold_set.ts`, zip it with the images as `goldset.zip`.
3. Supabase → Storage → create a **private** bucket `goldset` → upload `goldset.zip`.
4. GitHub → Actions → **Gold-set evaluation** → Run workflow. Results appear in the run summary.

A question type should leave teacher-confirm mode only when "Unflagged within ½" is at least 90%.

## 8. Before real parents use it

- Have a native speaker review the Marathi and Hindi texts in `supabase/functions/_shared/i18n.ts`.
- Have a lawyer review the consent text (`consent` key) against the DPDP Rules.
- Upgrade Supabase to Pro so the project never pauses.
