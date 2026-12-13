-- Lesson planner: its own add-on (₹99 a month on Teacher Pro, ₹999 per standard per year for schools and colleges),
-- separate from Paper Maker. Teachers choose the chapter they will teach, tested or not.

alter table teachers add column if not exists lesson_planner_until timestamptz;
alter table institution_standards add column if not exists lesson_planner boolean not null default false;

-- Teaching notes for a chapter, written once and shared by every teacher who plans that chapter (so each plan
-- after the first costs nothing). The class's own results are added when the plan is made.
create table if not exists lesson_outlines (
  id uuid primary key default gen_random_uuid(),
  board text,
  standard text not null,
  subject text not null,
  chapter text not null,
  outline jsonb not null,
  created_at timestamptz not null default now()
);
create unique index if not exists lesson_outlines_key
  on lesson_outlines (coalesce(board, ''), standard, lower(subject), lower(chapter));
alter table lesson_outlines enable row level security;

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
