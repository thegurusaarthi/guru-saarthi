# Flairbary

AI answer-copy checking on WhatsApp for tuition classes, schools, junior colleges and degree colleges in Maharashtra
(State Board, CBSE, ICSE; Std 5–12; degree courses). Teachers send photos of answer copies; parents and students get
reports, voice notes, progress tracking and a study helper in the language they choose.

Plans and prices (12 Dec 2026) are in `supabase/functions/_shared/billing.ts`; parent prices are on the website
(`website/pages.py`). Teacher, school and college prices and commission rates are not shown on the website: those pages
say "Contact for pricing" and invite partners to ask about commissions.

## Flairbary Scan

Teachers send `scan` and open `website/scan.html` on a phone over the desk. Pages are captured by themselves as they are turned
(still, new and sharp), kept on the phone until sent, and uploaded with one-time signed links to the private `copies` bucket. The tops
of three pages are stacked into one image and read for the name and roll number (`_shared/scan.ts`, `readTops`), so the phone shows
"Roll 12 · Riya Patil" as each copy starts. When the scan is done, `scan_sort` (`_shared/scan_jobs.ts`) sorts pages into copies:
a front page starts a copy, a supplement with the same roll joins it, clear new roll numbers become students, and copies go to marking
with the usual copy limits. Anything unsure (unreadable, roll and name of different students, a second copy for one student, pages
before any front page) waits on `website/review.html`, the teacher's check-and-fix link, where one tap places it. API: the `scan`
Edge Function (`_shared/scan_api.ts`); tables `scan_sessions`, `scan_pages` (`migrations/20261213000001_scan.sql`). Photos and PDFs
can be chosen instead of the camera. Reading page tops costs about ₹0.013 a page (≈ ₹6 for 40 copies of 12 sides).

## Plans at a glance

|                                                              | Free parent   | Any 4 subjects | All subjects   | Yearly         |
| ------------------------------------------------------------ | ------------- | -------------- | -------------- | -------------- |
| Every copy checked                                           | yes           | yes            | yes            | yes            |
| Marks and weak topic                                         | 6 pm next day | within minutes | within minutes | within minutes |
| Full report                                                  | first one     | every test     | every test     | every test     |
| Voice notes, study helper, practice questions, progress page | –             | yes            | yes            | yes            |
| Subjects                                                     | –             | any 4          | all            | all            |
| Upload school test copies                                    | –             | –              | yes            | yes            |
| Copies kept for the school year                              | –             | yes            | yes            | yes            |

Teachers: free (150 copies a month for students without a plan, class result sheet) or Teacher Pro (1,000 copies, logo,
detailed sheet with suggestions, private dashboard and its Monday email; Paper Maker as an add-on). The dashboard and
the weekly email are for Teacher Pro, school and college teachers, Principals / Heads of Department and paid parents
only.

**Setup:** see [docs/SETUP.md](docs/SETUP.md).

## How it works

```
Teacher / parent ── WhatsApp ──▶ whatsapp-webhook ──▶ conversation engine ──▶ replies
                                         │
                                         ▼ jobs table (Postgres)
                     pg_cron every minute ──▶ worker ──▶ jobs:
                        draft_scheme   read the question paper (+ key) into a marking scheme
                        mark_copy      photo check → two independent readings (no key) → compare
                                       → mark with past corrections, teacher rules, handwriting notes
                        send_report    first full report free, then preview (free) or full report + voice note
                                       (paid), with progress against earlier tests and the class logo
                        send_plans     plan menu, referral credit, Zoho Payments link
                        payment_paid   confirm with Zoho, activate plan, 30% commission (schools and colleges
                                       only when half the division pays), Teacher Pro
                        referral_check after the 7-day refund window; every 10 referrals = ₹300 credit (5 months)
                        assistant_reply study helper (text, or voice up to 3 a day), guides rather than solves
                        class_sheet / institution_report / monthly_digest / weekly_digest
                                       analysis (saved for dashboards), monthly summary, weekly email
                        batch_tick     students without a plan: readings via Gemini batch mode (half price),
                                       then marked; falls back to instant checking if a batch fails
dashboard function ── private link (7 days) ──▶ website/dashboard.html (Teacher Pro, school/college teacher, Principal/HoD, paid parent)
paper-maker function ── private link ──▶ website/paper-maker.html: choose standard, subject, marks, topics and
                        difficulty → AI writes new questions (patterns from checked papers, never copies) → click to
                        edit → approve → answer key + ready-to-check paper
Parents without a plan get reports at 6 pm the next day; parents on a plan get them as soon as a copy is checked.
                        learn_from_fix turn a teacher's correction into a marking rule
Zoho ── payment_link.paid ──▶ zoho-webhook ──▶ payment_paid job
```

## Code map

| Path                                             | What it is                                             |
| ------------------------------------------------ | ------------------------------------------------------ |
| `supabase/migrations/`                           | Database schema, job queue, scheduling                 |
| `supabase/functions/_shared/conversation.ts`     | WhatsApp sign-up and commands for teachers and parents |
| `supabase/functions/_shared/marking.ts`          | The marking pipeline and its prompts                   |
| `supabase/functions/_shared/jobs.ts`             | Background jobs                                        |
| `supabase/functions/_shared/report.ts`, `tts.ts` | Parent reports and voice notes                         |
| `supabase/functions/_shared/i18n.ts`             | Bot texts in English, Marathi, Hindi                   |
| `supabase/functions/_shared/payments.ts`         | Zoho Payments                                          |
| `supabase/functions/_shared/billing.ts`          | Plans, copy limits, commission, referral credit rules  |
| `supabase/functions/_shared/accounts.ts`         | Institutions, limits, credit, study helper data access |
| `supabase/functions/_shared/assistant.ts`        | Study helper                                           |
| `supabase/functions/_shared/analysis.ts`         | Result sheets and Principal / HoD analysis             |
| `supabase/functions/_shared/ai.ts`               | The one place that calls the AI provider               |
| `tests/`                                         | Unit tests with an in-memory database and a fake AI    |
| `eval/run_gold_set.ts`                           | Accuracy test on real teacher-marked copies            |

## Teacher commands (WhatsApp)

- photo + caption `paper` / `key` — question paper / answer key
- photo + caption = roll number (e.g. `12`) — start a student's copy; more photos without caption add pages
- `done` — finish the paper or copy
- `ok 12` — accept flagged marks for roll 12
- `fix 12 q3 2 reason` — change a mark; saved as a correction the checker learns from
- `code` — show the parent join link
- `dashboard`, `email you@example.com` — private dashboard and its Monday email (Teacher Pro, schools, colleges)
- `scan` — a link (3 days, can be forwarded to a helper) to scan the whole class for the latest paper
- `sheet` — result sheet for the latest paper (with suggestions on Teacher Pro, schools and colleges)
- `pro` — Teacher Pro payment link; photo + caption `logo` — logo on reports (Pro, schools, colleges)
- School and college staff: `STAFF <code>` to join, then `class 8A` to choose the class
- Principal / Head of Department: `report` — whole-institution analysis for the last 30 days

## Parent commands

`plans`, `refer`, `storage` (keep copies for the school year), `language`, `subjects`, `cancel`, `optout`, `delete`; any
other message (or a voice note) on a paid plan goes to the study helper.

## Development

```sh
deno task test    # unit tests
deno task check   # type-check functions and tests
deno fmt && deno lint
```

## Known gaps (before launch)

- Marathi and Hindi texts need a native speaker's review; Gujarati and Urdu menus fall back to English.
- Gemini and Gemini-TTS model ids must be confirmed in Google's current docs (set via secrets).
- Zoho webhook signature check is not implemented; payments are confirmed by re-reading the link from Zoho's API
  instead. Confirm Zoho request fields on the first sandbox run.
- Similar-correction search uses filters (board, standard, subject, question type), not embeddings yet.
- Image clean-up (deskew, shadow removal) is not done before reading; the photo check asks for retakes.
- Teacher payouts are recorded in `commissions`; paying them and booking in Zoho Books is manual.
- Reports, monthly summaries and referral messages are sent as free-form WhatsApp messages. Outside the 24-hour window
  Meta only delivers approved templates: create utility templates for "report ready" and the monthly summary before
  launch.
- School and college onboarding (institution, standards, divisions, fee) is set up by staff with SQL (see SETUP).
