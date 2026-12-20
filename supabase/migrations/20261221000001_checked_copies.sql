-- Pen-checked copies (21 Dec 2026): a PDF of the student's copy with red-pen notes beside it, made when the report
-- goes out, kept in Google Drive (or in Supabase storage until Drive is connected) and opened from a short link
-- (flairbary.in/c/<code>). Families on a plan get it with every report; parents without a plan once, with their
-- first full report (kept 7 days). Class-test reports wait until the teacher taps "Send to parents".

alter table copies add column if not exists checked_path text;          -- in Supabase storage, when Drive is off
alter table copies add column if not exists checked_at timestamptz;     -- when the pen-checked PDF was made
alter table copies add column if not exists checked_for text;           -- the marks it shows (a hash of the result)
alter table copies add column if not exists checked_taste boolean not null default false; -- made only for a free taste
alter table copies add column if not exists report_hold text;           -- 'teacher': waiting for "Send to parents"
alter table copies add column if not exists report_released_at timestamptz;
create index if not exists copies_held on copies (paper_id) where report_hold is not null;

-- When the person last wrote to us: WhatsApp delivers free-form messages only within 24 hours of that.
alter table contacts add column if not exists last_inbound_at timestamptz;

-- Short links to pen-checked copies. A link works as long as the copy is kept; nothing else is in the code.
create table if not exists copy_links (
  code text primary key,
  copy_id uuid not null unique references copies(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table copy_links enable row level security;

-- A day after marking (or after the teacher sent the reports): kept copies become one PDF in Drive (the
-- pen-checked one when it shows the current marks); other photos are deleted. Class tests still waiting for the
-- teacher keep their photos, so a correction can still redraw the copy.
drop function if exists copies_to_archive(int);
create or replace function copies_to_archive(p_limit int)
returns table (id uuid, page_paths text[], keep boolean, drive_file_id text, checked_for text)
language sql stable as $$
  select c.id, c.page_paths, coalesce(student_has_plan(c.student_id), false), c.drive_file_id, c.checked_for
  from copies c
  where c.status = 'done'
    and c.page_paths <> '{}'
    and c.archived_at is null
    and c.report_hold is null
    and coalesce(c.report_released_at, c.updated_at) < now() - interval '24 hours'
  order by c.updated_at
  limit p_limit;
$$;

-- 30 days (or the school year when a parent on a plan chose to keep copies), and 7 days for a free taste.
drop function if exists copies_to_purge(int);
create or replace function copies_to_purge(p_limit int)
returns table (id uuid, page_paths text[], drive_file_id text, checked_path text)
language sql stable as $$
  with c2 as (
    select c.id, c.created_at, c.page_paths, c.drive_file_id, c.checked_path,
      (c.created_at < now() - interval '30 days' and not (
        exists (select 1 from parent_students ps
                where ps.student_id = c.student_id and ps.keep_year and has_plan(ps.parent_id, c.student_id))
        and now() < coalesce(
          case when i.year_end is not null and i.year_end >= (c.created_at at time zone 'Asia/Kolkata')::date
               then (i.year_end + 1)::timestamp at time zone 'Asia/Kolkata' end,
          make_date(
            extract(year from c.created_at at time zone 'Asia/Kolkata')::int
              + case when extract(month from c.created_at at time zone 'Asia/Kolkata') >= 6 then 1 else 0 end,
            6, 1)::timestamp at time zone 'Asia/Kolkata')
      )) as expired,
      (c.checked_taste and c.checked_at < now() - interval '7 days'
        and not coalesce(student_has_plan(c.student_id), false)) as taste_over
    from copies c
    left join students st on st.id = c.student_id
    left join divisions d on d.id = st.division_id
    left join institutions i on i.id = d.institution_id
    where c.page_paths <> '{}' or c.drive_file_id is not null or c.checked_path is not null
  )
  select id, case when expired then page_paths else '{}'::text[] end, drive_file_id, checked_path
  from c2
  where expired or (taste_over and (drive_file_id is not null or checked_path is not null))
  order by created_at
  limit p_limit;
$$;

-- Teachers with class-test reports waiting, for the morning reminder (8:31 am India time).
create or replace function held_reports()
returns table (paper_id uuid, teacher_id uuid, copies int, oldest timestamptz)
language sql stable as $$
  select c.paper_id, p.teacher_id, count(*)::int, min(c.updated_at)
  from copies c join papers p on p.id = c.paper_id
  where c.report_hold = 'teacher' and c.result is not null and c.status in ('done', 'needs_teacher')
  group by c.paper_id, p.teacher_id;
$$;
select cron.schedule('flairbary-held-reports', '1 3 * * *', $$ select call_worker('held'); $$);
