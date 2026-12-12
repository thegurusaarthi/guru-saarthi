-- Flairbary, 12 Dec 2026 (afternoon):
-- 1. Second enrolment of the same child (tuition + school/college) is a half-price add-on, pro-rated to the main plan.
-- 2. Private dashboards for teachers, Principals / Heads of Department and paid parents; optional weekly email.
-- 3. Every student's copy is checked; copies of students without a plan go through Gemini batch mode (half price).

-- ---------- 1. add-on plans ----------
alter table subscriptions add column if not exists main_subscription_id uuid references subscriptions(id) on delete set null;
alter table subscriptions add column if not exists period_start timestamptz;

-- A plan now covers exactly the student record it was bought for (the add-on covers the second record).
create or replace function has_plan(p_parent uuid, p_student uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from subscriptions s
    where s.parent_id = p_parent and s.student_id = p_student
      and s.status in ('active', 'cancelled') and s.current_period_end > now());
$$;

-- Any active plan for the parent (study helper, voice notes, referrals, storage).
create or replace function parent_has_plan(p_parent uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from subscriptions s
    where s.parent_id = p_parent and s.student_id is not null
      and s.status in ('active', 'cancelled') and s.current_period_end > now());
$$;

-- ---------- 2. dashboards and email ----------
alter table contacts add column if not exists email text;
alter table papers add column if not exists suggestions text;      -- saved once, shown on the dashboard
alter table institutions add column if not exists analysis text;   -- weekly Principal / HoD analysis
alter table institutions add column if not exists analysis_at timestamptz;

create table if not exists dashboard_tokens (
  token_hash text primary key,          -- sha-256 of the token in the link; the token itself is never stored
  kind text not null check (kind in ('teacher', 'institution', 'parent')),
  subject_id uuid not null,             -- teacher id, institution id or parent id
  contact_id uuid not null references contacts(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists dashboard_tokens_expiry on dashboard_tokens (expires_at);
alter table dashboard_tokens enable row level security;

-- ---------- 3. batch checking ----------
alter table copies add column if not exists priority text not null default 'instant'; -- instant | batch

create table if not exists ai_batch_items (
  id uuid primary key default gen_random_uuid(),
  copy_id uuid not null references copies(id) on delete cascade,
  variant text not null,                -- reading A or B
  model text not null,
  body jsonb not null,                  -- generateContent request; images referenced by File API uri
  status text not null default 'pending' check (status in ('pending', 'submitted', 'done', 'failed')),
  batch_name text,
  response jsonb,
  error text,
  created_at timestamptz not null default now(),
  submitted_at timestamptz
);
create index if not exists ai_batch_items_status on ai_batch_items (status, created_at);
create index if not exists ai_batch_items_copy on ai_batch_items (copy_id);
alter table ai_batch_items enable row level security;

-- Every 10 minutes: submit waiting batch requests and collect finished ones.
select cron.schedule('flairbary-batch-tick', '*/10 * * * *',
  $$ insert into jobs (kind, payload) values ('batch_tick', '{}'::jsonb); $$);
-- Mondays 08:07 IST: weekly analysis for Principals / HoDs and the weekly dashboard email.
select cron.schedule('flairbary-weekly', '37 2 * * 1',
  $$ insert into jobs (kind, payload) values ('weekly_digest', '{}'::jsonb); $$);
-- Old dashboard links.
select cron.schedule('flairbary-token-cleanup', '13 22 * * *',
  $$ delete from dashboard_tokens where expires_at < now() - interval '1 day'; $$);

-- copy_stats with the date and paper, for dashboard trends.
drop function if exists copy_stats(uuid, uuid, timestamptz);
create or replace function copy_stats(p_paper uuid, p_institution uuid, p_since timestamptz, p_teacher uuid default null)
returns table (division_id uuid, standard_label text, division_name text, subject text, roll_no text,
               total numeric, max_total numeric, result jsonb, created_at timestamptz, paper_id uuid)
language sql stable as $$
  select st.division_id, coalesce(d.standard_label, st.standard::text), d.name,
         coalesce(p.subject_name, p.subject::text, c.subject_name, c.subject::text),
         st.roll_no, c.total, c.max_total, c.result, c.created_at, c.paper_id
  from copies c
  join students st on st.id = c.student_id
  left join divisions d on d.id = st.division_id
  left join papers p on p.id = c.paper_id
  where c.result is not null and c.total is not null and c.created_at >= p_since
    and (p_paper is null or c.paper_id = p_paper)
    and (p_institution is null or d.institution_id = p_institution)
    and (p_teacher is null or p.teacher_id = p_teacher);
$$;
