-- Value between tests (project doc "between-tests-plan.md"), for parents on a paid plan:
-- the 9 pm message (a question for the parent + a 2-minute fix of 3 practice questions from 3 subjects),
-- spaced repeats of missed questions, a weekly home mini-test, the weekly "what improved" line and a
-- countdown before logged tests. Everything uses only topics the class has already been taught.

-- ---------- what the class has been taught ----------
-- One row per topic and class. The class is a division (schools, colleges), a tuition teacher's standard,
-- an institution's standard (Paper Maker papers), or one student (a parent's own upload of a school test).
create table if not exists taught_topics (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid references teachers(id) on delete cascade,
  division_id uuid references divisions(id) on delete cascade,
  institution_id uuid references institutions(id) on delete cascade,
  student_id uuid references students(id) on delete cascade,
  standard text,                       -- tuition and institution scopes: "8", "FY BCom"; null = every standard
  subject_key text not null,           -- school subject ("maths") or a degree course subject name
  topic text not null,
  source text not null check (source in ('paper', 'papermaker', 'teacher', 'test')),
  source_id uuid,
  created_at timestamptz not null default now(),
  check (num_nonnulls(teacher_id, division_id, institution_id, student_id) >= 1)
);
create unique index if not exists taught_topics_unique on taught_topics (
  coalesce(teacher_id, '00000000-0000-0000-0000-000000000000'), coalesce(division_id, '00000000-0000-0000-0000-000000000000'),
  coalesce(institution_id, '00000000-0000-0000-0000-000000000000'), coalesce(student_id, '00000000-0000-0000-0000-000000000000'),
  coalesce(standard, ''), subject_key, lower(topic));
create index if not exists taught_topics_division on taught_topics (division_id);
create index if not exists taught_topics_teacher on taught_topics (teacher_id, standard);
create index if not exists taught_topics_student on taught_topics (student_id);
alter table taught_topics enable row level security;

-- Tests a teacher has logged ("test maths 20 dec ch 4, ch 5"), for the 5-day countdown.
create table if not exists upcoming_tests (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid references teachers(id) on delete cascade,
  division_id uuid references divisions(id) on delete cascade,
  standard text,
  subject_key text not null,
  test_on date not null,
  chapters text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists upcoming_tests_when on upcoming_tests (test_on);
alter table upcoming_tests enable row level security;

-- The class of a student, for matching the two tables above.
create or replace function student_scope(p_student uuid)
returns table (student_id uuid, teacher_id uuid, division_id uuid, institution_id uuid, std text, div_std text)
language sql stable as $$
  select st.id, st.teacher_id, st.division_id, d.institution_id,
         coalesce(st.standard::text, st.standard_label), d.standard_label
  from students st left join divisions d on d.id = st.division_id
  where st.id = p_student;
$$;

create or replace function taught_for_student(p_student uuid)
returns table (subject_key text, topic text, added_at timestamptz)
language sql stable as $$
  select t.subject_key, min(t.topic), min(t.created_at)
  from taught_topics t, student_scope(p_student) s
  where t.student_id = s.student_id
     or (t.division_id is not null and t.division_id = s.division_id)
     or (t.division_id is null and t.student_id is null and t.teacher_id is not null
         and t.teacher_id = s.teacher_id and (t.standard is null or t.standard = s.std))
     or (t.division_id is null and t.student_id is null and t.institution_id is not null
         and t.institution_id = s.institution_id and t.standard = s.div_std)
  group by t.subject_key, lower(t.topic);
$$;

create or replace function tests_for_student(p_student uuid, p_from date, p_to date)
returns table (id uuid, subject_key text, test_on date, chapters text[])
language sql stable as $$
  select u.id, u.subject_key, u.test_on, u.chapters
  from upcoming_tests u, student_scope(p_student) s
  where u.test_on between p_from and p_to
    and ((u.division_id is not null and u.division_id = s.division_id)
      or (u.division_id is null and u.teacher_id = s.teacher_id and (u.standard is null or u.standard = s.std)))
  order by u.test_on;
$$;

-- Questions the student got wrong in checked copies, with the topic of each question (for "weakest topic").
create or replace function student_mistakes(p_student uuid, p_since timestamptz)
returns table (subject_key text, topic text, lost text, at timestamptz)
language sql stable as $$
  select coalesce(p.subject_name, p.subject::text, c.subject_name, c.subject::text),
         coalesce(nullif(i->>'topic', ''), nullif(c.result->>'weakest_topic', ''), p.title),
         m->>'lost', c.created_at
  from copies c
  left join papers p on p.id = c.paper_id
  cross join lateral jsonb_array_elements(c.result->'marks') m
  left join lateral (
    select x from jsonb_array_elements(coalesce(p.scheme, '[]'::jsonb)) x where x->>'q' = m->>'q' limit 1
  ) sch(i) on true
  where c.student_id = p_student and c.result is not null and c.created_at >= p_since
    and (m->>'awarded')::numeric < (m->>'max')::numeric
  order by c.created_at desc
  limit 200;
$$;

-- ---------- practice ----------
alter table parents add column if not exists nightly_off boolean not null default false; -- "practice off"

-- Each student's subject order for the daily rotation, and whose turn the parent's question is.
create table if not exists practice_state (
  student_id uuid primary key references students(id) on delete cascade,
  rotation text[] not null default '{}',
  pointer int not null default 0,
  parent_turn int not null default 0,
  updated_at timestamptz not null default now()
);
alter table practice_state enable row level security;

create table if not exists practice_items (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  kind text not null default 'practice' check (kind in ('practice', 'parent')),
  subject_key text not null,
  topic text not null,
  question text not null,
  key_points jsonb not null default '[]'::jsonb,
  lang text not null default 'en',
  status text not null default 'open' check (status in ('open', 'repeat', 'done')),
  step int not null default 0,          -- repeats after 2, 5, 10 days
  times_right int not null default 0,   -- done after 2 right answers once missed (or 1 if never missed)
  times_wrong int not null default 0,
  due_on date,                          -- next turn for a missed question
  last_asked_on date,
  last_answered_at timestamptz,
  last_right boolean,
  created_at timestamptz not null default now()
);
create index if not exists practice_items_due on practice_items (student_id, status, due_on);
create index if not exists practice_items_answered on practice_items (student_id, last_answered_at);
alter table practice_items enable row level security;

-- One 9 pm message per parent and day; the student's typed reply is matched to the latest set.
create table if not exists practice_sets (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references parents(id) on delete cascade,
  sent_on date not null,
  item_ids uuid[] not null default '{}',
  body text,
  delivered boolean not null default false,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  unique (parent_id, sent_on)
);
alter table practice_sets enable row level security;

-- Weekly home mini-test: one per student per week; the week starts Sunday 12:00 am IST.
create table if not exists mini_tests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  parent_id uuid not null references parents(id) on delete cascade,
  week_start date not null,
  subject_key text not null,
  questions jsonb not null default '[]'::jsonb,
  scheme jsonb,
  status text not null default 'making' check (status in ('making', 'sent', 'submitted', 'marked', 'failed')),
  copy_id uuid references copies(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (student_id, week_start)
);
alter table mini_tests enable row level security;
alter table copies add column if not exists mini_test_id uuid references mini_tests(id) on delete set null;

-- Parents to send the 9 pm message to: active (or cancelled but still paid) plans for a student,
-- with the plan whose subject rule applies (a half-price add-on follows its main plan).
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
  order by s.parent_id, s.student_id, s.current_period_end desc;
$$;

-- 9 pm IST (15:30 UTC) every day: one job per parent is queued by the worker.
select cron.schedule('flairbary-nightly', '30 15 * * *',
  $$ insert into jobs (kind, payload) values ('nightly_fanout', '{}'::jsonb); $$);

-- Server role rights for the new tables (newer projects need them explicitly; see 20261213000004).
grant all privileges on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
notify pgrst, 'reload schema';
