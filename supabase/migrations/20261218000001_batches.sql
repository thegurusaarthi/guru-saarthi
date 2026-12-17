-- 18 Dec 2026 (owner): one tuition teacher teaches several standards and batches.
-- A tuition class now has batches ("Std 8 Morning", "Std 9"), each with its own standard, roll list (the same roll
-- numbers may be used in two batches), papers, scans, results, chapters taught, tests and parents' join code.
-- The teacher works on one batch at a time (teachers.current_batch_id), like a school teacher's current division.
-- Existing tuition classes get one batch per standard they teach, and their students, papers and topics move into it.

create table if not exists batches (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id) on delete cascade,   -- the class owner
  name text not null,
  standard int check (standard between 1 and 12),
  board board,
  join_code text unique not null default lower(substr(encode(gen_random_bytes(5), 'hex'), 1, 8)),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists batches_teacher on batches (teacher_id, created_at);
alter table batches enable row level security;
grant select, insert, update, delete on batches to service_role;

alter table teachers add column if not exists current_batch_id uuid references batches(id) on delete set null;
alter table students add column if not exists batch_id uuid references batches(id) on delete restrict;
alter table papers add column if not exists batch_id uuid references batches(id) on delete set null;
alter table scan_sessions add column if not exists batch_id uuid references batches(id) on delete set null;
alter table taught_topics add column if not exists batch_id uuid references batches(id) on delete cascade;
alter table upcoming_tests add column if not exists batch_id uuid references batches(id) on delete cascade;
alter table link_requests add column if not exists batch_id uuid references batches(id) on delete set null;

-- The same roll number in two batches of one class.
alter table students drop constraint if exists students_teacher_id_roll_no_key;
create unique index if not exists students_teacher_batch_roll on students (teacher_id, batch_id, roll_no)
  nulls not distinct where teacher_id is not null;
create index if not exists students_batch on students (batch_id);
create index if not exists papers_batch on papers (batch_id);

drop index if exists taught_topics_unique;
create unique index if not exists taught_topics_unique on taught_topics (
  coalesce(teacher_id, '00000000-0000-0000-0000-000000000000'), coalesce(division_id, '00000000-0000-0000-0000-000000000000'),
  coalesce(institution_id, '00000000-0000-0000-0000-000000000000'), coalesce(student_id, '00000000-0000-0000-0000-000000000000'),
  coalesce(batch_id, '00000000-0000-0000-0000-000000000000'), coalesce(standard, ''), subject_key, lower(topic));

-- ---------- existing tuition classes: one batch per standard ----------
do $$
declare
  t record;
  s int;
  first_batch uuid;
  b uuid;
begin
  for t in select * from teachers where institution_id is null and class_owner_id is null loop
    if exists (select 1 from batches where teacher_id = t.id) then
      continue;
    end if;
    first_batch := null;
    if coalesce(array_length(t.standards, 1), 0) = 0 then
      insert into batches (teacher_id, name, standard, board)
      values (t.id, 'My class', null, t.boards[1]) returning id into first_batch;
    else
      foreach s in array t.standards loop
        insert into batches (teacher_id, name, standard, board)
        values (t.id, 'Std ' || s, s, t.boards[1]) returning id into b;
        if first_batch is null then first_batch := b; end if;
      end loop;
    end if;
    -- Students, papers, scans, topics and tests go to the batch of their standard (else the first batch).
    update students st set batch_id = coalesce(
      (select x.id from batches x where x.teacher_id = t.id and x.standard = st.standard order by x.created_at limit 1),
      first_batch)
    where st.teacher_id = t.id and st.division_id is null and st.batch_id is null;
    update papers p set batch_id = coalesce(
      (select x.id from batches x where x.teacher_id = t.id and x.standard = p.standard order by x.created_at limit 1),
      first_batch)
    where p.teacher_id = t.id and p.batch_id is null;
    update scan_sessions ss set batch_id = (select p.batch_id from papers p where p.id = ss.paper_id)
    where ss.teacher_id = t.id and ss.division_id is null and ss.batch_id is null;
    update taught_topics tt set batch_id = coalesce(
      (select x.id from batches x where x.teacher_id = t.id and x.standard::text = tt.standard order by x.created_at limit 1),
      first_batch)
    where tt.teacher_id = t.id and tt.division_id is null and tt.student_id is null and tt.batch_id is null;
    update upcoming_tests u set batch_id = coalesce(
      (select x.id from batches x where x.teacher_id = t.id and x.standard::text = u.standard order by x.created_at limit 1),
      first_batch)
    where u.teacher_id = t.id and u.division_id is null and u.batch_id is null;
    update teachers set current_batch_id = first_batch where id = t.id or class_owner_id = t.id;
  end loop;
end $$;

-- School and college papers made on the website before today have no division: give them the teacher's current one,
-- so the paper list (now per division) still shows them.
update papers p set division_id = t.current_division_id
from teachers t
where p.teacher_id = t.id and t.institution_id is not null and p.division_id is null and t.current_division_id is not null;

-- ---------- what a student's class has taught and tested: their own batch ----------
create or replace function taught_for_student(p_student uuid)
returns table (subject_key text, topic text, added_at timestamptz)
language sql stable as $$
  select t.subject_key, min(t.topic), min(t.created_at)
  from taught_topics t, student_scope(p_student) s,
       (select batch_id from students where id = p_student) b
  where t.student_id = s.student_id
     or (t.division_id is not null and t.division_id = s.division_id)
     or (t.division_id is null and t.student_id is null and t.teacher_id is not null
         and t.teacher_id = s.teacher_id and (t.batch_id is null or t.batch_id = b.batch_id)
         and (t.standard is null or t.standard = s.std))
     or (t.division_id is null and t.student_id is null and t.institution_id is not null
         and t.institution_id = s.institution_id and t.standard = s.div_std)
  group by t.subject_key, lower(t.topic);
$$;

create or replace function tests_for_student(p_student uuid, p_from date, p_to date)
returns table (id uuid, subject_key text, test_on date, chapters text[])
language sql stable as $$
  select u.id, u.subject_key, u.test_on, u.chapters
  from upcoming_tests u, student_scope(p_student) s,
       (select batch_id from students where id = p_student) b
  where u.test_on between p_from and p_to
    and ((u.division_id is not null and u.division_id = s.division_id)
      or (u.division_id is null and u.teacher_id = s.teacher_id
          and (u.batch_id is null or u.batch_id = b.batch_id)
          and (u.standard is null or u.standard = s.std)))
  order by u.test_on;
$$;

-- ---------- the lesson planner reads one batch's copies ----------
drop function if exists class_question_rows(uuid, uuid, int, text, timestamptz);
drop function if exists class_subjects(uuid, uuid, int, timestamptz);

create or replace function class_question_rows(
  p_teacher uuid, p_division uuid, p_standard int, p_subject text, p_since timestamptz, p_batch uuid default null)
returns table (copy_id uuid, student_id uuid, roll_no text, name text, paper_id uuid, paper_title text,
               at timestamptz, q text, topic text, question text, points jsonb, max numeric, awarded numeric,
               lost text)
language sql stable as $$
  select c.id, st.id, st.roll_no, st.display_name, p.id, p.title, c.created_at,
         m->>'q', nullif(i->>'topic', ''), i->>'question', coalesce(i->'points', '[]'::jsonb),
         (m->>'max')::numeric, (m->>'awarded')::numeric, nullif(m->>'lost', '')
  from copies c
  join papers p on p.id = c.paper_id
  join students st on st.id = c.student_id
  cross join lateral jsonb_array_elements(c.result->'marks') m
  left join lateral (
    select x from jsonb_array_elements(coalesce(p.scheme, '[]'::jsonb)) x where x->>'q' = m->>'q' limit 1
  ) sch(i) on true
  where c.result is not null and c.created_at >= p_since and c.status not in ('cancelled', 'photo_rejected')
    and coalesce(p.subject_name, p.subject::text) = p_subject
    and ((p_division is not null and st.division_id = p_division)
      or (p_division is null and p_batch is not null and p.teacher_id = p_teacher and st.batch_id = p_batch)
      or (p_division is null and p_batch is null and p.teacher_id = p_teacher
          and (p_standard is null or st.standard = p_standard)))
  order by c.created_at desc
  limit 5000;
$$;

create or replace function class_subjects(
  p_teacher uuid, p_division uuid, p_standard int, p_since timestamptz, p_batch uuid default null)
returns table (subject text, copies bigint, last_at timestamptz)
language sql stable as $$
  select coalesce(p.subject_name, p.subject::text), count(distinct c.id), max(c.created_at)
  from copies c
  join papers p on p.id = c.paper_id
  join students st on st.id = c.student_id
  where c.result is not null and c.created_at >= p_since and c.status not in ('cancelled', 'photo_rejected')
    and coalesce(p.subject_name, p.subject::text) is not null
    and ((p_division is not null and st.division_id = p_division)
      or (p_division is null and p_batch is not null and p.teacher_id = p_teacher and st.batch_id = p_batch)
      or (p_division is null and p_batch is null and p.teacher_id = p_teacher
          and (p_standard is null or st.standard = p_standard)))
  group by 1
  order by 3 desc;
$$;

grant execute on function taught_for_student(uuid), tests_for_student(uuid, date, date),
  class_question_rows(uuid, uuid, int, text, timestamptz, uuid), class_subjects(uuid, uuid, int, timestamptz, uuid)
  to service_role;

notify pgrst, 'reload schema';
