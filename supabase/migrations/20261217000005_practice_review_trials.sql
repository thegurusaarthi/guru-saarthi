-- 17 Dec 2026 (evening, owner):
-- 1. Practice papers wait for an admin to check the questions and answer key before any family gets one. Families
--    who ask meanwhile wait in practice_requests and get the paper when it is approved.
-- 2. Free trials for every kind of account: a teacher or tuition class, a school or college, or a parent. During a
--    trial the account has every feature, and every family of the trial's class or school (or the trial parent's
--    children) has the Complete plan, as subscriptions with provider 'trial' (₹0, no commission, not counted as paying).

-- ---------- 1. practice papers: admin review ----------
alter table practice_papers add column if not exists status text not null default 'waiting';
alter table practice_papers add column if not exists reviewed_by uuid references admin_users(id) on delete set null;
alter table practice_papers add column if not exists reviewed_at timestamptz;
alter table practice_papers drop constraint if exists practice_papers_status_check;
alter table practice_papers add constraint practice_papers_status_check check (status in ('waiting', 'approved', 'rejected'));
create index if not exists practice_papers_status on practice_papers (status, created_at);

create table if not exists practice_requests (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references parents(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  subject text not null,
  chapter text,
  practice_paper_id uuid references practice_papers(id) on delete set null,
  paper_id uuid references papers(id) on delete set null,   -- the family's copy, once given
  created_at timestamptz not null default now(),
  done_at timestamptz,
  failed_at timestamptz                                      -- the paper was rejected: ask again
);
create index if not exists practice_requests_student on practice_requests (student_id, created_at desc);
create index if not exists practice_requests_open on practice_requests (practice_paper_id) where done_at is null and failed_at is null;
alter table practice_requests enable row level security;
grant select, insert, update, delete on practice_requests to service_role;

-- ---------- 2. trials for every kind of account ----------
alter table trials add column if not exists kind text not null default 'class';
alter table trials drop constraint if exists trials_kind_check;
alter table trials add constraint trials_kind_check check (kind in ('class', 'school', 'parent'));
alter table trials add column if not exists institution_id uuid references institutions(id) on delete cascade;
alter table trials add column if not exists parent_id uuid references parents(id) on delete cascade;
alter table trials alter column teacher_id drop not null;
alter table trials alter column contact_id drop not null;

alter table institutions add column if not exists trial_until timestamptz;

alter table subscriptions add column if not exists trial_id uuid references trials(id) on delete cascade;
create index if not exists subscriptions_trial on subscriptions (trial_id) where trial_id is not null;

-- Gives the Complete plan, until the trial ends, to every family-child link the trial covers that doesn't have it yet.
create or replace function trial_cover(p_trial uuid)
returns int language plpgsql as $$
declare
  t trials;
  n int := 0;
begin
  select * into t from trials where id = p_trial;
  if t.id is null or t.ended_at is not null or t.ends_at <= now() then
    return 0;
  end if;
  insert into subscriptions (parent_id, student_id, plan, track, amount_paise, status, provider, period_start,
                             current_period_end, trial_id)
  select ps.parent_id, ps.student_id,
         case when s.track = 'degree' then 'd_all' else 's_all' end,
         case when s.track = 'degree' then 'degree' else 'school' end,
         0, 'active', 'trial', now(), t.ends_at, t.id
  from parent_students ps
  join students s on s.id = ps.student_id
  where ((t.kind = 'class' and s.teacher_id = t.teacher_id)
      or (t.kind = 'school' and s.division_id in (select d.id from divisions d where d.institution_id = t.institution_id))
      or (t.kind = 'parent' and ps.parent_id = t.parent_id))
    and not exists (select 1 from subscriptions x
                    where x.trial_id = t.id and x.parent_id = ps.parent_id and x.student_id = ps.student_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- A family that joins a class or school during its trial (or a trial parent adding a child) is covered at once.
create or replace function trial_cover_new_link()
returns trigger language plpgsql as $$
begin
  perform trial_cover(t.id)
  from trials t
  where t.ended_at is null and t.ends_at > now()
    and ((t.kind = 'parent' and t.parent_id = new.parent_id)
      or (t.kind = 'class' and t.teacher_id = (select s.teacher_id from students s where s.id = new.student_id))
      or (t.kind = 'school' and t.institution_id = (
            select d.institution_id from students s join divisions d on d.id = s.division_id where s.id = new.student_id)));
  return new;
end $$;
drop trigger if exists parent_students_trial on parent_students;
create trigger parent_students_trial after insert on parent_students
  for each row execute function trial_cover_new_link();

-- While a trial runs, its Complete plan is the one that applies (a family on Basic gets every subject too).
create or replace function plan_of(p_parent uuid, p_student uuid)
returns text language sql stable as $$
  select s.plan from subscriptions s
  where s.parent_id = p_parent
    and (s.student_id = p_student or s.student_id = (
      select ps.covered_by from parent_students ps where ps.parent_id = p_parent and ps.student_id = p_student))
    and s.status in ('active', 'cancelled') and s.current_period_end > now()
    and s.plan <> 'addon'
  order by (s.provider = 'trial') desc, s.current_period_end desc limit 1;
$$;

create or replace function nightly_targets()
returns table (parent_id uuid, wa_id text, report_lang lang, student_id uuid, plan text)
language sql stable as $$
  select distinct on (s.parent_id, s.student_id)
         s.parent_id, c.wa_id, p.report_lang, s.student_id, coalesce(m.plan, s.plan)
  from subscriptions s
  join parents p on p.id = s.parent_id
  join contacts c on c.id = p.contact_id
  left join subscriptions m on m.id = s.main_subscription_id
  where s.parent_id is not null and s.student_id is not null
    and s.status in ('active', 'cancelled') and s.current_period_end > now()
    and not p.nightly_off
  order by s.parent_id, s.student_id, (s.provider = 'trial') desc, s.current_period_end desc;
$$;

-- Paying families only (trials don't count): copy allowances and the 50% rule for school commissions.
create or replace function student_pays(p_student uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from parent_students ps join subscriptions s on s.parent_id = ps.parent_id
    where ps.student_id = p_student
      and (s.student_id = p_student or s.student_id = ps.covered_by)
      and s.provider <> 'trial'
      and s.status in ('active', 'cancelled') and s.current_period_end > now());
$$;

create or replace function division_paying(p_division uuid)
returns table (paying int, students int) language sql stable as $$
  select count(*) filter (where student_pays(s.id))::int, count(*)::int
  from students s where s.division_id = p_division;
$$;

grant execute on function trial_cover(uuid), student_pays(uuid), division_paying(uuid), plan_of(uuid, uuid),
  nightly_targets() to service_role;

notify pgrst, 'reload schema';
