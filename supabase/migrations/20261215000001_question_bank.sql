-- Shared question bank (evening practice, parents' questions, home mini-tests).
-- Every question Flairbary writes is saved here and reused for students at the same board, standard, subject, topic,
-- language and level (other classes, other schools, later years), so each question is paid for once.
-- A student never gets a question they have already had. Teachers' own paper questions never go in the bank: they
-- are only reused for that teacher's own students (see student_wrong_questions). The bank holds no student data.

create table if not exists question_bank (
  id uuid primary key default gen_random_uuid(),
  board text,
  standard text not null,
  subject_key text not null,
  topic text not null,
  topic_key text not null,                 -- topic in lower case without punctuation, for matching
  lang text not null,                      -- the language the question is written in
  kind text not null check (kind in ('practice', 'parent', 'test')),
  level smallint not null default 2 check (level between 1 and 3), -- 1 needs support, 2 on track, 3 ready for more
  question text not null,
  key_points jsonb not null default '[]'::jsonb,
  shows text,                              -- parent's question: what a good answer shows
  marks numeric,                           -- test questions
  qtype text,                              -- test questions: short, long, numerical...
  asked int not null default 0,
  answered int not null default 0,
  right_count int not null default 0,
  flagged int not null default 0,
  retired boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists question_bank_text
  on question_bank (coalesce(board, ''), standard, lower(subject_key), lang, kind, md5(lower(question)));
create index if not exists question_bank_find
  on question_bank (coalesce(board, ''), standard, lower(subject_key), lang, kind, topic_key, level) where not retired;
alter table question_bank enable row level security;

alter table practice_items add column if not exists bank_id uuid references question_bank(id) on delete set null;
create index if not exists practice_items_bank on practice_items (student_id, bank_id) where bank_id is not null;
alter table ai_usage add column if not exists cached_tokens int not null default 0;

-- Questions this student has not had yet, nearest level first. Questions that most students get right (or wrong)
-- are used less; new questions are tried before heavily used ones; the order differs from student to student so
-- classmates get different questions where the bank allows.
create or replace function bank_pick(
  p_board text, p_standard text, p_subject text, p_lang text, p_kind text, p_topic_key text, p_level int,
  p_student uuid, p_limit int)
returns setof question_bank
language sql stable as $$
  select q.* from question_bank q
  where not q.retired and coalesce(q.board, '') = coalesce(p_board, '') and q.standard = p_standard
    and lower(q.subject_key) = lower(p_subject) and q.lang = p_lang and q.kind = p_kind and q.topic_key = p_topic_key
    and not exists (select 1 from practice_items i where i.student_id = p_student and i.bank_id = q.id)
    and not exists (select 1 from mini_tests m, jsonb_array_elements(m.questions) x
                    where m.student_id = p_student and x->>'bank_id' = q.id::text)
  order by abs(q.level - p_level),
           case when q.answered >= 5 then abs(q.right_count::numeric / q.answered - 0.6) else 0.2 end,
           q.asked,
           md5(q.id::text || p_student::text)
  limit p_limit;
$$;

create or replace function bank_used(p_ids uuid[]) returns void
language sql as $$
  update question_bank set asked = asked + 1 where id = any(p_ids);
$$;

-- A checked answer. After 20 answers, a question almost nobody gets right is retired (usually unclear or wrong).
create or replace function bank_answered(p_id uuid, p_right boolean) returns void
language sql as $$
  update question_bank
     set answered = answered + 1,
         right_count = right_count + case when p_right then 1 else 0 end,
         retired = retired or (answered + 1 >= 20
           and (right_count + case when p_right then 1 else 0 end)::numeric / (answered + 1) < 0.05)
   where id = p_id;
$$;

-- Questions from the student's own class tests that the student lost marks on and has not had in a mini-test yet.
create or replace function student_wrong_questions(p_student uuid, p_subject text, p_since timestamptz)
returns table (paper_id uuid, q text, topic text, question text, points jsonb, max numeric, awarded numeric,
               qtype text, at timestamptz)
language sql stable as $$
  select p.id, m->>'q', nullif(i->>'topic', ''), i->>'question', coalesce(i->'points', '[]'::jsonb),
         (m->>'max')::numeric, (m->>'awarded')::numeric, coalesce(nullif(i->>'type', ''), 'short'), c.created_at
  from copies c
  join papers p on p.id = c.paper_id
  cross join lateral jsonb_array_elements(c.result->'marks') m
  join lateral (
    select x from jsonb_array_elements(coalesce(p.scheme, '[]'::jsonb)) x where x->>'q' = m->>'q' limit 1
  ) s(i) on true
  where c.student_id = p_student and c.result is not null and c.mini_test_id is null and c.created_at >= p_since
    and coalesce(p.subject_name, p.subject::text) = p_subject
    and (m->>'awarded')::numeric < (m->>'max')::numeric
    and coalesce(i->>'question', '') <> ''
    and not exists (select 1 from mini_tests mt, jsonb_array_elements(mt.questions) x
                    where mt.student_id = p_student and x->>'source' = 'paper:' || p.id::text || ':' || (m->>'q'))
  order by c.created_at desc
  limit 200;
$$;

grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
notify pgrst, 'reload schema';
