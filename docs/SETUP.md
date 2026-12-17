# Flairbary — setup guide

**Never paste keys, tokens or passwords into a chat.** Every secret goes into **GitHub secrets only**. The deploy
workflows copy them to Supabase (function secrets and the database vault) and to Cloudflare by themselves.

---

## 1. GitHub secrets

GitHub → repository → Settings → Secrets and variables → Actions → **New repository secret**.

| Secret                                                                                   | How to get it                                                                                                                           | Needed for      |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `GEMINI_API_KEY`                                                                         | Google AI Studio → API keys                                                                                                             | marking (done)  |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_PASSWORD`                      | Supabase → Project Settings → API / Database                                                                                            | (done)          |
| `SUPABASE_ACCESS_TOKEN`                                                                  | supabase.com → avatar → Account preferences → Access Tokens → Generate new token                                                        | deploy          |
| `SUPABASE_PROJECT_REF`                                                                   | Supabase → Project Settings → General → Project ID (the part before `.supabase.co`)                                                     | deploy          |
| `WHATSAPP_PHONE_NUMBER_ID`                                                               | `1499436666587440` (test number)                                                                                                        | bot             |
| `WHATSAPP_DISPLAY_NUMBER`                                                                | `15556532287` (test number, digits only)                                                                                                | bot             |
| `WHATSAPP_TOKEN`                                                                         | Permanent token, see step 3                                                                                                             | bot             |
| `WHATSAPP_APP_SECRET`                                                                    | developers.facebook.com → app → App settings → Basic → App secret                                                                       | bot             |
| `WHATSAPP_VERIFY_TOKEN`                                                                  | A long random text you make up; you type it once in Meta (step 3)                                                                       | bot             |
| `WORKER_SECRET`                                                                          | Another long random text                                                                                                                | background jobs |
| `ZOHO_WEBHOOK_KEY`                                                                       | Another long random text                                                                                                                | payments        |
| `FILES_SIGNING_KEY`                                                                      | Another long random text                                                                                                                | download links  |
| `CLOUDFLARE_API_TOKEN`                                                                   | dash.cloudflare.com → My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers** → your account, zone `flairbary.in` | website deploy  |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`                                   | Step 5                                                                                                                                  | Google Drive    |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_PAYMENTS_ACCOUNT_ID` | Step 6 (later)                                                                                                                          | payment links   |
| `BREVO_API_KEY` (optional)                                                               | Brevo free plan; verify `help@flairbary.in` as a sender                                                                                 | Monday email    |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`                                                          | Your admin sign-in for flairbary.in/admin.html. Password: 10+ characters. Changing it here and deploying resets it                      | admin page      |

Random texts: use a password generator, 40+ characters. Letters and digits are safest.

## 2. Go live

Merge the pull request into `main` (or run the workflows by hand: Actions → Run workflow).

- **Deploy to Supabase**: creates or updates the tables, copies the function secrets, deploys the functions
  (`whatsapp-webhook`, `worker`, `zoho-webhook`, `dashboard`, `paper-maker`, `scan`, `admin`, `class`, `drive-connect`)
  and sets the worker's two vault values. If the vault step warns, run this once in Supabase → SQL Editor:

  ```sql
  select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
  select vault.create_secret('<same text as WORKER_SECRET>', 'worker_secret');
  ```

- **Deploy website to Cloudflare**: builds flairbary.in and deploys it with the `/files/…` download worker. No more zip
  uploads; every change to `website/` on `main` goes live by itself.

## 3. WhatsApp (Meta)

Already done: app **Guru Saarthi Dev**, test number **+1 555 653 2287**, your number verified as a test recipient (the
test number can message up to 5 verified numbers).

**Permanent token**: business.facebook.com → Settings → Users → **System users** → Add (`flairbary-bot`, Admin) →
**Assign assets**: the app and your WhatsApp account (full control) → **Generate token** → expiry **Never** →
permissions `whatsapp_business_messaging`, `whatsapp_business_management`. Paste it straight into the GitHub secret
`WHATSAPP_TOKEN`.

**Webhook** (after the first deploy): Meta app → WhatsApp → Configuration → Webhook → Edit → Callback URL
`https://<project-ref>.supabase.co/functions/v1/whatsapp-webhook`, verify token = `WHATSAPP_VERIFY_TOKEN` → Verify and
save → subscribe to `messages`.

**Test**: send `Hi` to +1 555 653 2287 from your phone. You should get the language menu.

### 3a. The 9 pm practice message (WhatsApp template)

Parents on a paid plan get one message a day at 9 pm IST: a question to ask their child, the child's 2-minute fix (3
short questions from 3 subjects, only from chapters already taught), a countdown before logged tests, and on Sundays a
"what improved" line and the weekly mini-test. Messages outside WhatsApp's 24-hour window must be an approved template,
so until the template below is approved the 9 pm message only reaches parents who wrote to the bot in the last 24 hours.

1. In WhatsApp Manager → Message templates → Create template: category **Utility**, name `nightly_practice`, language
   English. Body (keep the wording about the child's checked papers, so Meta treats it as an account update and not
   marketing):

   ```
   Today's practice for {{1}}, from papers checked so far.

   Ask tonight: {{2}}

   2-minute fix (reply with the answers): {{3}}

   {{4}}

   Reply PRACTICE OFF to stop these messages.
   ```

   Sample values: `Riya` · `Riya (Maths): Why is 3/4 bigger than 2/3?` · `1. Maths: Which is bigger, 0.5 or 0.45? Why?`
   · `Stuck on homework? Send a photo or a voice note and ask.`
2. Add the same template name in Marathi (`mr`) and Hindi (`hi`) with the body translated (parents get their report
   language).
3. When approved: GitHub → Settings → Secrets and variables → Actions → **Variables** → `WA_TEMPLATE_NIGHTLY` =
   `nightly_practice`, then run "Deploy to Supabase". (Optional: `WA_TEMPLATE_NIGHTLY_SUNDAY` for a separate Sunday
   template with the same four parameters.)
4. If Meta later moves the template to **Marketing**, it costs about ₹0.86 per message instead of about ₹0.115; reword
   it as an update about the child's checked papers and submit it again.

Teachers tell Flairbary what has been taught: checked papers and approved Paper Maker papers count by themselves;
teachers can add chapters on WhatsApp (`taught maths Fractions, Decimals`, add `std 8` if they teach several standards),
log a test (`test maths 20 dec Fractions`), and on the trial class page tick chapters and add the next test. Parents:
`mini test` (one per child per week; the week starts Sunday 12:00 am IST), `practice off` / `practice on`. A teacher can
mark a question as needing exact wording with `exact 3` (or the Exact tick on the class page); all other answers are
marked for the idea, in the student's own words.

Lesson planner (its own add-on: ₹99 a month on top of Teacher Pro for tuition teachers, ₹999 per standard per year for
schools and colleges, switched on per standard on the admin page; Paper Maker stays a separate add-on at ₹99 / ₹999).
The teacher chooses the class, subject and chapter, tested or not, and the period length (30–60 minutes). The class's
own results (last 120 days of checked copies) give the warm-up scores, the class's mistakes, questions from its own
papers, groups by score and homework, with no AI call. Teaching notes for the chapter (objectives, steps, usual
mistakes, a board example, questions, an activity, homework) are written once per board, standard, subject and chapter
(about ₹0.17), saved in `lesson_outlines`, and shared by every teacher after that. With no chapter chosen, the plan
re-teaches the topics where the class lost the most marks. Teachers send `lesson maths Fractions` (add `std 8` if they
teach several standards) for a private link, `buy lesson planner` to buy it, or open the Lesson planner tab of
paper-maker.html. Free-trial teachers get it on the class page. Zoho static link fallback:
`ZOHO_STATIC_LINK_LESSON_PLANNER`.

## 4. Admin page

Open flairbary.in/admin.html and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` (the first deploy after adding them
creates your admin account). A session lasts 12 hours in that browser tab. Five wrong passwords lock the account for 15
minutes. Forgot the password? Put a new `ADMIN_PASSWORD` in GitHub and run "Deploy to Supabase": the next sign-in uses
it. Other admins can be added on the page (Admins card); give them their password in person or by phone.

On the admin page: find anyone by phone, name, child's name or school; change names and languages; switch Teacher Pro
and Paper Maker and their end dates; give, extend or end a parent's plan by hand; switch "keep copies for the year"; add
schools and colleges, their standards (mark the invoice paid, switch Paper Maker on) and divisions; connect Google
Drive. Every change is recorded in `admin_log`.

**Free trials** (Free trials card): enter the teacher's name, class, phone and optionally the roll list, then "Start the
trial". You get a private link to flairbary.in/class.html for the teacher; send it on WhatsApp or by email. For 7 days
the class has Teacher Pro on the website: the teacher adds the question paper photos, checks the marking scheme, opens
the scanner, and sees marks (and confirms flagged answers) on the class page. Trial copies are checked straight away,
not in batch mode. No WhatsApp is needed. "+7 days" extends a trial; "End" stops it and the link.

## 5. Google Drive (copies parents keep)

A day after a copy is marked, photos of students without a plan are deleted (marks and reports stay). For students on a
paid plan, the copy becomes one PDF in Flairbary's Google Drive, kept 30 days or the school year as the parent chose,
then deleted. Parents send `copies`, teachers send `copy 12`, and parents' progress pages show download links (7 days
each). Downloads are streamed by Cloudflare, so they do not use Supabase's data allowance.

1. console.cloud.google.com (signed in as gurusaarthi@gmail.com) → APIs & Services → Library → **Google Drive API** →
   Enable.
2. **Google Auth Platform** → Get started: app name _Flairbary_, audience **External**, your emails. Branding: home page
   `https://flairbary.in`, privacy policy `https://flairbary.in/privacy`, authorised domain `flairbary.in`. Data access:
   add the scope `https://www.googleapis.com/auth/drive.file` (Flairbary can only see files it creates).
3. Audience → **Publish app** (In production). In Testing, Google disconnects Drive every 7 days.
4. Clients → Create client → **Web application** → authorised redirect URI
   `https://<project-ref>.supabase.co/functions/v1/drive-connect` → put the Client ID and secret into the GitHub secrets
   `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` → run **Deploy to Supabase**.
5. Admin page → **Connect Google Drive** → sign in with gurusaarthi@gmail.com → allow. The sign-in is stored encrypted
   in Supabase Vault. Until Drive is connected, kept copies simply stay in Supabase for 30 days.

Storage: Drive's free 15 GB is shared with Gmail and Photos. Google AI Plus (₹399/month) or a Google One plan adds more.

## 6. Zoho Payments, Billing and Books (later)

1. Create the Zoho Payments account (India) and finish verification.
2. Connect it to Zoho Books and Zoho Billing for GST invoices.
3. api-console.zoho.in → **Self Client** → code with scopes `ZohoPay.payments.CREATE,ZohoPay.payments.READ` → exchange
   for a refresh token → GitHub secrets `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`,
   `ZOHO_PAYMENTS_ACCOUNT_ID`.
4. Webhook: Zoho Payments → Settings → Developer Space → Webhooks →
   `https://<project-ref>.supabase.co/functions/v1/zoho-webhook?key=<ZOHO_WEBHOOK_KEY>`, event `payment_link.paid`.

Until then, give plans by hand on the admin page after a parent pays you directly.

## 7. Day to day

- **Teachers**: `scan` (scan a class), `dashboard`, `sheet`, `copy 12`, `paper maker`, `help`.
- **Parents**: `plans`, `dashboard`, `copies`, `storage`, `refer`, `help`.
- **Schools**: onboard on the admin page; staff send `STAFF <code>`, then `class 8A`; the Principal sends `report`.
- **Gold set** (accuracy testing): private bucket `goldset` with `goldset.zip`, then Actions → Gold-set evaluation.

## 8. Before real parents use it

- A native speaker reviews the Marathi and Hindi texts in `supabase/functions/_shared/i18n.ts`.
- A lawyer reviews the consent text and the partner commission agreement.
- Upgrade Supabase to Pro (about ₹2,250/month) when several classes use it every week, so the project never pauses.
- Meta: a real business number, business verification and display-name approval to leave the 5-number test limit.

### Shared question bank (built 14 Dec 2026)

Evening practice questions, parents' questions and home mini-test questions that Flairbary writes are saved in
`question_bank` (board, standard, subject, topic, language, kind, level 1–3) and reused for other students at the same
level: other classes, other schools and later years. A student never gets a question they have already had (`bank_pick`
checks practice items and mini-tests). New questions are written only when the bank has no unseen one, or when the
student made a fresh mistake on the topic in the last 14 days; they are written three at a time and kept. Questions that
name a student are never saved. After 20 answers, a question almost nobody gets right is retired. Mini-tests are built
from, in order: the student's missed practice questions, questions from the student's own class tests they lost marks on
(the teacher's questions, reused only for that teacher's own students and never put in the bank), unseen bank questions
at the student's level, and only then newly written questions for the marks left.

Both readings of every copy now send the page photos first, one reading after the other, so Gemini can serve the second
reading's photos from its cache. `ai_usage.cached_tokens` shows how many input tokens came from the cache.

## Website accounts (sign-in for teachers, parents and Principals)

- **flairbary.in/login.html**: sign in with mobile number or email and a password. Sessions last 30 days. Five wrong
  passwords lock an account for 15 minutes; too many failures or sign-ups from one network address are slowed down.
- **Tuition teachers** can create an account themselves ("New teacher account"). They start on the free plan (150 copies
  a month for students without a plan). A mobile number that is already on Flairbary can't sign up again: that person
  needs a sign-in link, because the website can't check who owns a phone.
- **Parents, school teachers, Principals and Heads of Department** set their password from a one-time link (works once,
  7 days): admin page → open the person → _Make a sign-in link_ (copy it or send it on WhatsApp); or the person sends
  **login** to the bot once WhatsApp is live; or a trial teacher presses _Create your sign-in_ on the class page.
- **flairbary.in/app.html** is the signed-in app:
  - Teachers: Today (setup steps, every student of the latest test on one line, copies used, answers to check, class
    average by week, topics where marks were lost, students below 35%, tests coming up), Papers (upload, marks per
    question, scan, result sheet with per-question cells, fixing marks, question analysis), Students, Planner (lesson
    plans, chapters taught, tests), Your plan, Settings.
  - Free teachers get every class tool and the result sheet of each test; the charts over weeks, question analysis and
    student trends show a Teacher Pro preview. The lesson planner needs its add-on (checked on the server too).
  - Parents: their child's latest test, subjects, every test over time, results and downloads (paid plan); free parents
    see what a plan adds.
  - Principals and Heads of Department: school average, weekly trend, classes and subjects, divisions with families on a
    plan and copies used, and the saved suggestions.
- Server: `supabase/functions/account` (`_shared/account_api.ts`, `_shared/user_auth.ts`), tables `user_logins`,
  `user_sessions`, `login_links`, `auth_events` (migration 20261217000001). Cloudflare passes `/api/account` through.
- Known gap: a teacher who signs up on the website gets a website-only record (`web:<number>`). When WhatsApp goes live
  and the same person messages the bot, the two records are not joined yet.

### First password, forgotten passwords and confirmed emails (17 Dec 2026)

- Signing up with a number that is already on Flairbary (WhatsApp, or added by a school or class) goes to **Sign in →
  First time on the website?**. The person proves the number is theirs with a link sent to the email we already have, or
  by sending `login` to Flairbary on WhatsApp (our reply is a free-form reply to their message, not a paid template).
- **Forgot password?** sends a reset link (1 hour, once) **only to a confirmed email**. New accounts get a confirmation
  email at sign-up; Settings shows "Send the link again". Changing the email needs confirming again.
- A website-only account (`web:<number>`) that later writes on WhatsApp from the same number becomes the same contact
  (`repo.getOrCreateContact`).
- **Needs email to be set up:** create a free Brevo account, verify `help@flairbary.in` as a sender (Brevo shows the DNS
  records for flairbary.in; add them in Cloudflare DNS), then add the GitHub secret `BREVO_API_KEY` and run "Deploy to
  Supabase". Until then, "Forgot password?" says recovery by email isn't switched on yet, and nothing breaks.

### Staff access (₹49 a year each, 2 subjects)

- Schools and colleges: staff join with the staff code on WhatsApp, or the Principal adds them under **Staff** on the
  website. Tuition classes: the owner adds staff under **Staff**; staff work on the class's roll list and papers.
- The school or class ticks staff and presses **Ask to activate**; the admin page shows it under "Staff access and
  tickets". After payment, **Paid: activate for a year**. Access runs a year from today, or from the end of the current
  year when renewing.
- Each staff member chooses 2 subjects for the paid year (website, or `subjects 1 3` on WhatsApp) and sees and adds
  papers only in those. Changes come in as tickets; **Change them** on the admin page.
- Staff who were in schools before 17 Dec keep access until 31 Jan 2027 (migration `20261217000003`).

### Parents: tests they check themselves

Basic 4 a month, Complete and Yearly 10, for each child on a plan (WhatsApp photos of school tests count too). The ₹49
add-on gives 25 more a month for 30 days: parents ask on the website, the admin page shows it under "Asking for a plan",
and **Paid: give 30 days** switches it on.
