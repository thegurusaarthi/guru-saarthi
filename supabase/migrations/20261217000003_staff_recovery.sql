-- 17 Dec 2026 (second round):
-- - Password recovery by email: confirmed email addresses, and one-time links with a purpose.
-- - Parents: the ₹49 add-on that gives a child 25 more tests a month (until a date, given by an admin until payment
--   links work on the website).
-- - Staff access for schools, colleges and tuition classes: ₹49 a year for each staff member, who chooses 2 subjects
--   for the paid year. Wrong subjects are changed through a ticket to Flairbary.
-- - Tuition classes can add staff: a staff member's teacher record points at the class that added them.

-- ---------- confirmed emails, and what a one-time link is for ----------
alter table user_logins add column if not exists email_confirmed_at timestamptz;
alter table login_links add column if not exists purpose text not null default 'password'; -- password | reset | confirm
alter table login_links add column if not exists email text; -- for 'confirm': the address being confirmed

-- ---------- parents: 25 more tests a month ----------
alter table parent_students add column if not exists tests_addon_until timestamptz;

-- ---------- staff ----------
-- A tuition class's staff member works on the class owner's roll list and papers.
alter table teachers add column if not exists class_owner_id uuid references teachers(id) on delete cascade;
create index if not exists teachers_class_owner on teachers (class_owner_id) where class_owner_id is not null;

create table if not exists staff_seats (
  teacher_id uuid primary key references teachers(id) on delete cascade, -- the staff member
  institution_id uuid references institutions(id) on delete cascade,     -- school or college staff
  owner_teacher_id uuid references teachers(id) on delete cascade,      -- tuition class staff: the class
  subjects text[] not null default '{}',     -- at most 2, chosen by the staff member
  subjects_locked_until date,                -- the chosen subjects hold until this day; changes need a ticket
  paid_until date,                           -- access ends after this day; null = not paid yet
  requested_at timestamptz,                  -- the school or class asked us to activate it (payment pending)
  created_at timestamptz not null default now(),
  constraint staff_seats_owner check (num_nonnulls(institution_id, owner_teacher_id) = 1),
  constraint staff_seats_two_subjects check (cardinality(subjects) <= 2)
);
create index if not exists staff_seats_institution on staff_seats (institution_id);
create index if not exists staff_seats_owner on staff_seats (owner_teacher_id);
alter table staff_seats enable row level security;

-- Requests and tickets to Flairbary: subject changes, staff access to activate, the parents' test add-on.
create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts(id) on delete cascade, -- who raised it
  kind text not null,                        -- subjects | staff_access | tests_addon
  teacher_id uuid references teachers(id) on delete cascade,
  institution_id uuid references institutions(id) on delete cascade,
  details jsonb not null default '{}',
  status text not null default 'open',       -- open | done | declined
  admin_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists support_tickets_open on support_tickets (status, created_at);
alter table support_tickets enable row level security;

-- Staff who are already using Flairbary keep their access until 31 Jan 2027, so nobody is cut off mid-term
-- without notice; they still choose their 2 subjects.
insert into staff_seats (teacher_id, institution_id, paid_until)
select id, institution_id, date '2027-01-31' from teachers where institution_id is not null
on conflict (teacher_id) do nothing;

grant select, insert, update, delete on staff_seats, support_tickets to service_role;

notify pgrst, 'reload schema';
