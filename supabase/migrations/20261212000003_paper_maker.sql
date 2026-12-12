-- Paper Maker: model question papers with answer keys.
-- Teacher Pro add-on ₹99/month (30 papers a month); schools and colleges ₹999 per standard per year
-- (fair use 30 papers per standard a month).

alter table teachers add column if not exists paper_maker_until timestamptz;
alter table institution_standards add column if not exists paper_maker boolean not null default false;

-- Syllabus topics per board, standard and subject, written once by the AI and reused for everyone.
create table if not exists syllabus_topics (
  board board not null,
  standard text not null,
  subject text not null,
  topics text[] not null,
  created_at timestamptz not null default now(),
  primary key (board, standard, subject)
);

create table if not exists paper_drafts (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id) on delete cascade,
  institution_id uuid references institutions(id) on delete set null,
  board board,
  standard text not null,
  subject text not null,
  spec jsonb not null,                -- total marks, topics with counts and difficulty
  questions jsonb not null,           -- [{id, topic, difficulty, type, marks, question}]
  answer_key jsonb,                   -- scheme items after approval
  regenerations int not null default 0,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  paper_id uuid references papers(id) on delete set null, -- ready-to-check paper made on approval
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists paper_drafts_teacher on paper_drafts (teacher_id, created_at);
create index if not exists paper_drafts_institution on paper_drafts (institution_id, standard, created_at);

alter table syllabus_topics enable row level security;
alter table paper_drafts enable row level security;

-- Patterns from checked papers of this board, standard and subject: question types, usual marks and how
-- students actually scored. Only numbers leave the database, never another school's questions.
create or replace function paper_patterns(p_board board, p_standard int, p_subject text)
returns table (type text, questions int, avg_marks numeric, score_pct numeric)
language sql stable as $$
  with items as (
    select p.id as paper_id, i->>'q' as q, coalesce(i->>'type', 'short') as type, (i->>'max')::numeric as max
    from papers p, jsonb_array_elements(p.scheme) i
    where p.scheme is not null and p.standard = p_standard and (p_board is null or p.board = p_board)
      and coalesce(p.subject_name, p.subject::text) = p_subject
  ),
  scores as (
    select it.type, (m->>'awarded')::numeric as awarded, (m->>'max')::numeric as max
    from items it
    join copies c on c.paper_id = it.paper_id and c.result is not null
    cross join lateral jsonb_array_elements(c.result->'marks') m
    where m->>'q' = it.q
  )
  select it.type, count(*)::int, round(avg(it.max), 1),
         (select round(100 * sum(s.awarded) / nullif(sum(s.max), 0)) from scores s where s.type = it.type)
  from items it group by it.type order by count(*) desc;
$$;

-- Question texts already in our database for this subject, to make sure no generated question copies one.
create or replace function stored_questions(p_standard int, p_subject text, p_limit int)
returns table (question text)
language sql stable as $$
  select i->>'question'
  from papers p, jsonb_array_elements(p.scheme) i
  where p.scheme is not null and p.standard = p_standard and coalesce(p.subject_name, p.subject::text) = p_subject
    and coalesce(i->>'question', '') <> ''
  order by p.created_at desc
  limit p_limit;
$$;
