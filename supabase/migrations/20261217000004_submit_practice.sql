-- 17 Dec 2026 (evening):
-- - Students send their own copies on WhatsApp: a teacher opens a 6-digit code for a paper; a parent sends the answer
--   pages with "test <code>" as the caption and "done" after the last page.
-- - Practice papers: papers in the board's pattern, written once and shared by every family at that board,
--   standard and subject. A child gets each paper once; checking needs only the answer pages.

alter table papers add column if not exists submit_code text;
alter table papers add column if not exists submit_until timestamptz;
create unique index if not exists papers_submit_code on papers (submit_code) where submit_code is not null;

create table if not exists practice_papers (
  id uuid primary key default gen_random_uuid(),
  board text,
  standard int,
  subject text not null,
  chapter text,                          -- null: a mixed paper
  title text not null,
  questions jsonb not null,              -- [{q, text, max}] to print
  scheme jsonb not null,                 -- marking scheme (SchemeItem[])
  total int not null,
  created_at timestamptz not null default now()
);
create index if not exists practice_papers_find on practice_papers (board, standard, subject);
alter table practice_papers enable row level security;

-- Which child got which practice paper (so nobody gets the same one twice), and the copy it became.
create table if not exists practice_given (
  practice_paper_id uuid not null references practice_papers(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  parent_id uuid not null references parents(id) on delete cascade,
  paper_id uuid references papers(id) on delete set null, -- the parent's paper made from it, for checking
  given_at timestamptz not null default now(),
  primary key (practice_paper_id, student_id)
);
alter table practice_given enable row level security;

grant select, insert, update, delete on practice_papers, practice_given to service_role;

notify pgrst, 'reload schema';
