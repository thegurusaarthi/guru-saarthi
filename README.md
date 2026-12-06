# Guru Saarthi (गुरु सारथी)

AI answer-copy checking on WhatsApp for tuition teachers in Maharashtra (State Board, CBSE, ICSE; Std 5–12). Teachers
send photos of answer copies; parents get reports and voice notes in the language they choose.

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
                        send_report    preview (free) or full report + voice note (paid), parent's language
                        send_plans     Zoho Payments link
                        payment_paid   confirm with Zoho, activate plan, book 30% teacher commission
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
