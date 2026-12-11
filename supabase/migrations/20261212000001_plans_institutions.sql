-- Flairbary: plans from 12 Dec 2026.
-- Adds schools, junior colleges and degree colleges (institutions with divisions), new parent plans
-- for school and degree tracks, Teacher Pro, copy limits, commission rules, referral credit,
-- the study helper with daily voice limits, optional school-year storage, and AI usage logging.

-- ---------- institutions ----------
do $$ begin
  create type institution_kind as enum ('school', 'jr_college', 'degree');
exception when duplicate_object then null; end $$;

create table if not exists institutions (
  id uuid primary key default gen_random_uuid(),
  kind institution_kind not null,
  name text not null,
  town text,
  admin_contact_id uuid references contacts(id) on delete set null, -- Principal or Head of Department
  staff_code text unique not null default upper(substr(encode(gen_random_bytes(4),'hex'),1,6)),
  logo_path text,
  year_end date,                       -- end of the academic year; defaults to 31 May when null
  created_at timestamptz not null default now()
);

-- One row per standard (or year of a degree course) per academic year: the onboarding fee.
create table if not exists institution_standards (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  standard_label text not null,        -- "8", "11 Science", "FY BCom"
  board board,
  course_subjects text[] not null default '{}', -- degree colleges: the subjects of the course year
  academic_year text not null,         -- "2026-27"
  fee_paise int not null,
  paid_at timestamptz,                 -- set when the Zoho Books invoice is paid
  unique (institution_id, standard_label, academic_year)
);

create table if not exists divisions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  standard_label text not null,
  name text not null,                  -- "A", "B"
  join_code text unique not null default lower(substr(encode(gen_random_bytes(5),'hex'),1,8)),
  created_at timestamptz not null default now(),
  unique (institution_id, standard_label, name)
);

alter table teachers add column if not exists institution_id uuid references institutions(id) on delete set null;
alter table teachers add column if not exists current_division_id uuid references divisions(id) on delete set null;
alter table teachers add column if not exists plan_until timestamptz;  -- Teacher Pro paid until
alter table teachers add column if not exists logo_path text;
alter table teachers add column if not exists display_name text;      -- tuition class name shown on reports

-- Students of an institution belong to a division; tuition students belong to a teacher.
alter table students alter column teacher_id drop not null;
alter table students add column if not exists division_id uuid references divisions(id) on delete cascade;
alter table students add column if not exists track text not null default 'school'; -- school | degree
alter table students add column if not exists standard_label text;                 -- degree: "FY BCom"
alter table students drop constraint if exists students_standard_check;
alter table students add constraint students_standard_check check (standard is null or standard between 5 and 12);
create unique index if not exists students_division_roll on students (division_id, roll_no) where division_id is not null;

-- ---------- parents ----------
alter table parents add column if not exists referral_code text unique
  default upper(substr(encode(gen_random_bytes(4),'hex'),1,7));
update parents set referral_code = upper(substr(encode(gen_random_bytes(4),'hex'),1,7)) where referral_code is null;

alter table parent_students add column if not exists course_subjects text[] not null default '{}';
alter table parent_students add column if not exists child_ref uuid references students(id) on delete set null;
  -- the first student record of the same child; a plan bought for one record covers all records of the child
alter table parent_students add column if not exists referred_by_parent uuid references parents(id) on delete set null;
alter table parent_students add column if not exists keep_year boolean not null default false; -- school-year storage
alter table parent_students add column if not exists free_report_used boolean not null default false;
alter table parent_students add column if not exists joined_at timestamptz not null default now();

-- ---------- copies and papers ----------
alter table papers add column if not exists division_id uuid references divisions(id) on delete set null;
alter table papers add column if not exists subject_name text;    -- degree subjects are free text
alter table copies add column if not exists subject_name text;
alter table copies add column if not exists quota_scope text;     -- 'teacher:<id>' | 'division:<id>' | null when covered by a plan
alter table copies add column if not exists keep_until timestamptz; -- when photos are deleted
create index if not exists copies_quota on copies (quota_scope, created_at);
create index if not exists copies_student on copies (student_id, created_at);

-- ---------- money ----------
alter table subscriptions alter column parent_id drop not null;
alter table subscriptions alter column student_id drop not null;
alter table subscriptions add column if not exists teacher_id uuid references teachers(id) on delete cascade; -- Teacher Pro
alter table subscriptions add column if not exists track text;                 -- school | degree | teacher
alter table subscriptions add column if not exists referrer_parent_id uuid references parents(id) on delete set null;
alter table subscriptions add column if not exists credit_used_paise int not null default 0;
alter table subscriptions add column if not exists activated_at timestamptz;
alter table subscriptions add column if not exists refunded_at timestamptz;   -- set by staff when a refund is made
alter table subscriptions add column if not exists referral_qualified_at timestamptz;

alter table commissions alter column teacher_id drop not null;
alter table commissions add column if not exists institution_id uuid references institutions(id);
alter table commissions add column if not exists division_id uuid references divisions(id);
alter table commissions add column if not exists note text;
create unique index if not exists commissions_one_per_payment on commissions (subscription_id, month);

create table if not exists referral_credits (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references parents(id) on delete cascade,
  amount_paise int not null,
  remaining_paise int not null,
  reason text not null default 'referral_10',
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists referral_credits_parent on referral_credits (parent_id, expires_at);

-- ---------- study helper ----------
create table if not exists assistant_usage (
  contact_id uuid not null references contacts(id) on delete cascade,
  day date not null,                   -- India date
  text_count int not null default 0,
  voice_count int not null default 0,
  primary key (contact_id, day)
);

-- Atomically count one use; returns the new count, or -1 if the limit was already reached.
create or replace function use_assistant(p_contact uuid, p_day date, p_voice boolean, p_limit int)
returns int
language plpgsql
as $$
declare n int;
begin
  insert into assistant_usage (contact_id, day) values (p_contact, p_day) on conflict do nothing;
  if p_voice then
    update assistant_usage set voice_count = voice_count + 1
      where contact_id = p_contact and day = p_day and voice_count < p_limit returning voice_count into n;
  else
    update assistant_usage set text_count = text_count + 1
      where contact_id = p_contact and day = p_day and text_count < p_limit returning text_count into n;
  end if;
  return coalesce(n, -1);
end $$;

-- ---------- measured AI cost ----------
create table if not exists ai_usage (
  id bigserial primary key,
  role text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  purpose text,                        -- photo_check | read | mark | report | assistant | ...
  created_at timestamptz not null default now()
);

alter table institutions enable row level security;
alter table institution_standards enable row level security;
alter table divisions enable row level security;
alter table referral_credits enable row level security;
alter table assistant_usage enable row level security;
alter table ai_usage enable row level security;

-- ---------- helpers for staff (run from the SQL editor) ----------
-- select * from add_institution('school', 'Example High School', 'Chembur', '919800000000');
create or replace function add_institution(p_kind institution_kind, p_name text, p_town text, p_admin_wa text)
returns table (institution_id uuid, staff_code text)
language plpgsql
as $$
declare c uuid; i institutions;
begin
  insert into contacts (wa_id) values (p_admin_wa) on conflict (wa_id) do nothing;
  select id into c from contacts where wa_id = p_admin_wa;
  insert into institutions (kind, name, town, admin_contact_id) values (p_kind, p_name, p_town, c) returning * into i;
  return query select i.id, i.staff_code;
end $$;

-- select * from add_division('<institution id>', '8', 'A');  -- returns the parent join code for that division
create or replace function add_division(p_institution uuid, p_standard text, p_name text)
returns table (division_id uuid, join_code text)
language sql
as $$
  insert into divisions (institution_id, standard_label, name) values (p_institution, p_standard, upper(p_name))
  on conflict (institution_id, standard_label, name) do update set name = excluded.name
  returning id, join_code;
$$;

-- ---------- plan coverage ----------
-- A plan is bought for a child's first student record (child_ref); it covers the same child's other records.
create or replace function child_key(p_parent uuid, p_student uuid)
returns uuid language sql stable as $$
  select coalesce(
    (select child_ref from parent_students where parent_id = p_parent and student_id = p_student),
    p_student);
$$;

create or replace function has_plan(p_parent uuid, p_student uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from subscriptions s
    where s.parent_id = p_parent and s.student_id = child_key(p_parent, p_student)
      and s.status in ('active', 'cancelled') and s.current_period_end > now());
$$;

create or replace function student_has_plan(p_student uuid)
returns boolean language sql stable as $$
  select exists (select 1 from parent_students ps where ps.student_id = p_student and has_plan(ps.parent_id, p_student));
$$;

-- Paying students and registered students of a division (for copy limits and the 50% commission rule).
create or replace function division_paying(p_division uuid)
returns table (paying int, students int) language sql stable as $$
  select count(*) filter (where student_has_plan(s.id))::int, count(*)::int
  from students s where s.division_id = p_division;
$$;

-- ---------- photo deletion ----------
-- Photos go after 30 days, unless a parent on a paid plan chose to keep them for the academic year
-- (until the institution's year end, or 31 May).
create or replace function copies_to_purge(p_limit int)
returns table (id uuid, page_paths text[]) language sql stable as $$
  select c.id, c.page_paths
  from copies c
  left join students st on st.id = c.student_id
  left join divisions d on d.id = st.division_id
  left join institutions i on i.id = d.institution_id
  where c.page_paths <> '{}'
    and c.created_at < now() - interval '30 days'
    and not (
      exists (select 1 from parent_students ps
              where ps.student_id = c.student_id and ps.keep_year and has_plan(ps.parent_id, c.student_id))
      and now() < coalesce(
        case when i.year_end is not null and i.year_end >= (c.created_at at time zone 'Asia/Kolkata')::date
             then (i.year_end + 1)::timestamp at time zone 'Asia/Kolkata' end,
        make_date(
          extract(year from c.created_at at time zone 'Asia/Kolkata')::int
            + case when extract(month from c.created_at at time zone 'Asia/Kolkata') >= 6 then 1 else 0 end,
          6, 1)::timestamp at time zone 'Asia/Kolkata')
    )
  order by c.created_at
  limit p_limit;
$$;

-- ---------- analysis ----------
create or replace function copy_stats(p_paper uuid, p_institution uuid, p_since timestamptz)
returns table (division_id uuid, standard_label text, division_name text, subject text, roll_no text,
               total numeric, max_total numeric, result jsonb)
language sql stable as $$
  select st.division_id, coalesce(d.standard_label, st.standard::text), d.name,
         coalesce(p.subject_name, p.subject::text, c.subject_name, c.subject::text),
         st.roll_no, c.total, c.max_total, c.result
  from copies c
  join students st on st.id = c.student_id
  left join divisions d on d.id = st.division_id
  left join papers p on p.id = c.paper_id
  where c.result is not null and c.total is not null and c.created_at >= p_since
    and (p_paper is null or c.paper_id = p_paper)
    and (p_institution is null or d.institution_id = p_institution);
$$;

-- ---------- monthly teacher summary ----------
-- 1st of every month, 09:07 IST: copies checked, hours saved and income from parent plans.
select cron.schedule('flairbary-monthly-digest', '37 3 1 * *',
  $$ insert into jobs (kind, payload) values ('monthly_digest', '{}'::jsonb); $$);
