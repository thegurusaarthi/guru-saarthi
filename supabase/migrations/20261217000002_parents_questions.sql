-- 1. Rules for checking: a teacher's own set, and a set for one paper (null = the teacher's).
alter table teachers add column if not exists check_rules jsonb;
alter table papers add column if not exists check_rules jsonb;

-- 2. Parents who sign up on the website check their own child's tests: a question paper of their own, and a child
--    record that belongs to them (no class or school yet).
alter table papers alter column teacher_id drop not null;
alter table papers add column if not exists parent_id uuid references parents(id) on delete cascade;
alter table papers drop constraint if exists papers_owner;
alter table papers add constraint papers_owner check (teacher_id is not null or parent_id is not null);
create index if not exists papers_parent on papers (parent_id, created_at) where parent_id is not null;

alter table students add column if not exists parent_id uuid references parents(id) on delete cascade;
create index if not exists students_parent on students (parent_id) where parent_id is not null;

-- School and tuition details parents give for their child: to approach those schools and classes.
create table if not exists child_details (
  student_id uuid primary key references students(id) on delete cascade,
  parent_id uuid not null references parents(id) on delete cascade,
  school_name text,
  school_area text,
  medium text,
  tuition_name text,
  tuition_teacher text,
  tuition_area text,
  tuition_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists child_details_school on child_details (lower(school_name));
alter table child_details enable row level security;

-- 3. Linking a parent's own child to a class or school that joined later, after Flairbary checks it.
--    On approval the class's record of the child is linked to the parent with covered_by = the parent's own record,
--    so the plan bought on the parent's own record covers the class's copies too. The subscription stays on the
--    parent's own record, so no commission goes to the class for that plan.
create table if not exists link_requests (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references parents(id) on delete cascade,
  own_student_id uuid not null references students(id) on delete cascade,
  target_kind text not null check (target_kind in ('teacher', 'division')),
  target_id uuid not null,
  target_label text,
  roll_no text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  note text,
  linked_student_id uuid references students(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text
);
create index if not exists link_requests_status on link_requests (status, created_at);
create unique index if not exists link_requests_one_pending on link_requests (own_student_id, target_id) where status = 'pending';
alter table link_requests enable row level security;

alter table parent_students add column if not exists covered_by uuid references students(id) on delete set null;

create or replace function has_plan(p_parent uuid, p_student uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from subscriptions s
    where s.parent_id = p_parent
      and (s.student_id = p_student or s.student_id = (
        select ps.covered_by from parent_students ps where ps.parent_id = p_parent and ps.student_id = p_student))
      and s.status in ('active', 'cancelled') and s.current_period_end > now());
$$;

-- The plan a parent has for a child record (or the record that covers it): s_four, s_all, s_yearly, d_...
create or replace function plan_of(p_parent uuid, p_student uuid)
returns text language sql stable as $$
  select s.plan from subscriptions s
  where s.parent_id = p_parent
    and (s.student_id = p_student or s.student_id = (
      select ps.covered_by from parent_students ps where ps.parent_id = p_parent and ps.student_id = p_student))
    and s.status in ('active', 'cancelled') and s.current_period_end > now()
    and s.plan <> 'addon'
  order by s.current_period_end desc limit 1;
$$;

-- 4. A parent on the website asks for a plan (until payment links work on the website, we send one by hand).
create table if not exists plan_requests (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references parents(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  plan text not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
alter table plan_requests enable row level security;

grant select, insert, update, delete on child_details, link_requests, plan_requests to service_role;
grant execute on function has_plan(uuid, uuid), plan_of(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
