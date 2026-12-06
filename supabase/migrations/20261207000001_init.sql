-- Guru Saarthi: initial schema
-- Teachers send answer copies on WhatsApp; parents subscribe to reports in their chosen language.

create extension if not exists vector;
create extension if not exists pgcrypto;

-- ---------- reference enums ----------
do $$ begin
  create type board as enum ('STATE', 'CBSE', 'ICSE');
exception when duplicate_object then null; end $$;

do $$ begin
  create type subject as enum ('english','hindi','marathi','sanskrit','science','maths','history','geography');
exception when duplicate_object then null; end $$;

do $$ begin
  create type lang as enum ('en','mr','hi','gu','ur');
exception when duplicate_object then null; end $$;

do $$ begin
  create type user_role as enum ('teacher','parent');
exception when duplicate_object then null; end $$;

-- ---------- people ----------
-- One row per WhatsApp number. A number is either a teacher or a parent.
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  wa_id text unique not null,               -- WhatsApp id (phone number in E.164 without +)
  role user_role,
  name text,
  ui_lang lang not null default 'en',       -- language of bot menus
  state text not null default 'new',        -- conversation state machine position
  state_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists teachers (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid unique not null references contacts(id) on delete cascade,
  town text,
  boards board[] not null default '{}',
  standards int[] not null default '{}',
  subjects subject[] not null default '{}',
  referral_code text unique not null default upper(substr(encode(gen_random_bytes(4),'hex'),1,6)),
  referred_by uuid references teachers(id),
  plan text not null default 'free',        -- free | pro
  consent_link_code text unique not null default lower(substr(encode(gen_random_bytes(5),'hex'),1,8)),
  rules jsonb not null default '[]'::jsonb, -- learned marking-style rules (strings)
  created_at timestamptz not null default now()
);

create table if not exists students (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id) on delete cascade,
  roll_no text not null,
  display_name text,                        -- first name only; optional
  board board,
  standard int check (standard between 5 and 12),
  handwriting_notes jsonb not null default '[]'::jsonb, -- learned readings for this child
  created_at timestamptz not null default now(),
  unique (teacher_id, roll_no)
);

create table if not exists parents (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid unique not null references contacts(id) on delete cascade,
  report_lang lang not null default 'en',
  voice_lang lang not null default 'mr',
  created_at timestamptz not null default now()
);

-- A parent can follow several children; consent is recorded per child.
create table if not exists parent_students (
  parent_id uuid not null references parents(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  subjects subject[] not null default '{}',  -- subjects the parent wants reports for
  consent_at timestamptz,                    -- DPDP: verifiable parental consent timestamp
  consent_text_version text,
  learning_opt_out boolean not null default false, -- do not keep anonymised crops for learning
  primary key (parent_id, student_id)
);

-- ---------- papers and copies ----------
create table if not exists papers (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id) on delete cascade,
  board board,
  standard int,
  subject subject,
  title text,
  question_image_paths text[] not null default '{}',
  key_image_paths text[] not null default '{}',
  scheme jsonb,            -- structured marking scheme: [{q:'1a', max:2, points:[...], type:'short'}]
  scheme_approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists copies (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid references papers(id) on delete set null,
  student_id uuid references students(id) on delete set null,
  uploaded_by uuid not null references contacts(id),
  source text not null default 'teacher',   -- teacher | parent
  subject subject,                          -- set for parent uploads without a paper
  page_paths text[] not null default '{}',
  status text not null default 'received',  -- received | photo_rejected | reading | marking | needs_teacher | done | failed
  photo_issues jsonb,
  reading_a jsonb,
  reading_b jsonb,
  disagreements jsonb,
  result jsonb,          -- per-question marks, confidence, feedback
  total numeric,
  max_total numeric,
  pdf_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- learning loop ----------
create table if not exists corrections (
  id uuid primary key default gen_random_uuid(),
  copy_id uuid references copies(id) on delete set null,
  teacher_id uuid references teachers(id) on delete set null,
  board board,
  standard int,
  subject subject,
  question_type text,
  question_text text,
  student_answer_text text,    -- corrected transcription (no names)
  ai_mark numeric,
  correct_mark numeric,
  max_mark numeric,
  reason text,
  embedding vector(768),
  created_at timestamptz not null default now()
);
create index if not exists corrections_lookup on corrections (board, standard, subject, question_type);

-- ---------- money ----------
create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references parents(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  plan text not null,                 -- three_subjects | all_subjects | yearly
  amount_paise int not null,
  status text not null default 'pending', -- pending | active | cancelled | expired
  provider text not null default 'zoho',
  provider_ref text,
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists commissions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id),
  subscription_id uuid references subscriptions(id),
  amount_paise int not null,
  month date not null,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- background jobs ----------
create table if not exists jobs (
  id bigserial primary key,
  kind text not null,                 -- mark_copy | send_report | draft_scheme
  payload jsonb not null,
  status text not null default 'queued', -- queued | running | done | failed
  attempts int not null default 0,
  last_error text,
  run_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_queue on jobs (status, run_after);

-- Atomically claim up to n jobs for a worker.
create or replace function claim_jobs(n int)
returns setof jobs
language sql
as $$
  update jobs set status = 'running', attempts = attempts + 1, updated_at = now()
  where id in (
    select id from jobs
    where status = 'queued' and run_after <= now()
    order by id
    limit n
    for update skip locked
  )
  returning *;
$$;

-- Message log (for debugging and the weekly summary). Message bodies are not stored.
create table if not exists message_log (
  id bigserial primary key,
  contact_id uuid references contacts(id) on delete cascade,
  direction text not null,   -- in | out
  kind text not null,        -- text | image | interactive | template
  wa_message_id text,
  created_at timestamptz not null default now()
);

-- Row level security: everything is server-side only (service role). Lock tables for anon/auth users.
alter table contacts enable row level security;
alter table teachers enable row level security;
alter table students enable row level security;
alter table parents enable row level security;
alter table parent_students enable row level security;
alter table papers enable row level security;
alter table copies enable row level security;
alter table corrections enable row level security;
alter table subscriptions enable row level security;
alter table commissions enable row level security;
alter table jobs enable row level security;
alter table message_log enable row level security;

-- Private storage bucket for page images (deleted after 30 days by the cleanup job).
insert into storage.buckets (id, name, public)
values ('copies', 'copies', false)
on conflict (id) do nothing;
