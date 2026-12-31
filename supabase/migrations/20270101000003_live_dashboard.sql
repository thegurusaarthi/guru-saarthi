-- Live dashboards and checking copies on the website (1 Jan 2027).
--
-- 1. class_pulse / parent_pulse: a short fingerprint of everything a teacher's class (or a parent's children) shows
--    on the website: papers and their pages, marking schemes, copies, scans, the roll list and joined parents. The
--    website asks every few seconds whether it changed, and redraws the page only when it did. Question papers,
--    answer keys and scans sent on WhatsApp so appear on the dashboard by themselves.
-- 2. copies.teacher_told_at and papers.digest_due_at: the teacher gets one WhatsApp message when a test's copies are
--    checked (not one message per copy), with a link to the copies that need their check on the website.

alter table copies add column if not exists teacher_told_at timestamptz;
alter table papers add column if not exists digest_due_at timestamptz;
-- Copies checked before today were told about one by one already.
update copies set teacher_told_at = coalesce(updated_at, created_at) where teacher_told_at is null and result is not null;

-- Copies of a paper, and a teacher's papers, are read on every dashboard page.
create index if not exists copies_paper on copies (paper_id, created_at);
create index if not exists papers_teacher on papers (teacher_id, created_at desc);

-- The class being viewed: a school division, or a tuition batch, or (neither) all the teacher's papers. The same
-- rules as the website's lists (supabase_admin.ts: papers, sessions, students).
create or replace function class_pulse(p_teacher uuid, p_division uuid, p_batch uuid)
returns jsonb language sql stable as $$
  with ps as (
    select p.id, p.scheme, p.scheme_approved, p.subject, p.subject_name,
           cardinality(p.question_image_paths) as q, cardinality(p.key_image_paths) as k
    from papers p
    where p.teacher_id = p_teacher
      and (p_division is null or p.division_id = p_division)
      and (p_division is not null or p_batch is null or p.batch_id = p_batch)
    order by p.created_at desc
    limit 30
  ),
  cs as (
    select c.status, c.updated_at, c.report_hold, c.checked_at
    from copies c
    where c.paper_id in (select id from ps)
  ),
  ss as (
    select s.id, s.status, s.sorted_at
    from scan_sessions s
    where s.teacher_id = p_teacher
      and (p_division is null or s.division_id = p_division)
      and (p_division is not null or p_batch is null or s.batch_id = p_batch)
    order by s.created_at desc
    limit 20
  ),
  sp as (
    select count(*) as n,
           count(*) filter (where x.uploaded) as up,
           count(*) filter (where x.removed) as rm,
           count(x.copy_id) as cp,
           count(x.student_id) as st,
           max(x.read_at) as rd
    from scan_pages x
    where x.session_id in (select id from ss)
  ),
  roll as (
    select st.id
    from students st
    where case
      when p_division is not null then st.division_id = p_division
      when p_batch is not null then st.teacher_id = p_teacher and st.batch_id = p_batch
      else st.teacher_id = p_teacher
    end
  )
  select jsonb_build_object(
    'stamp', md5(concat_ws('|',
      (select string_agg(concat_ws(':', id, md5(coalesce(scheme::text, '')), scheme_approved, q, k, subject, subject_name),
                         ',' order by id) from ps),
      (select concat_ws(':', count(*), max(updated_at), count(*) filter (where report_hold is not null), max(checked_at))
       from cs),
      (select string_agg(concat_ws(':', id, status, sorted_at), ',' order by id) from ss),
      (select concat_ws(':', n, up, rm, cp, st, rd) from sp),
      (select count(*) from roll),
      (select count(*) from parent_students x where x.student_id in (select id from roll))
    )),
    'to_confirm', (select count(*) from cs where status = 'needs_teacher'),
    'checking', (select count(*) from cs where status in ('received', 'queued', 'reading', 'marking', 'batch_wait'))
  );
$$;

-- A parent's children (linked through classes, and their own records), their copies, the parent's own papers and plans.
create or replace function parent_pulse(p_parent uuid)
returns jsonb language sql stable as $$
  with kids as (
    select x.student_id as id from parent_students x where x.parent_id = p_parent
    union
    select st.id from students st where st.parent_id = p_parent
  ),
  pp as (
    select p.id, cardinality(p.question_image_paths) as q, cardinality(p.key_image_paths) as k, p.scheme is not null as rd
    from papers p
    where p.parent_id = p_parent
    order by p.created_at desc
    limit 40
  ),
  cs as (
    select c.id, c.status, c.updated_at, c.report_hold from copies c where c.student_id in (select id from kids)
    union
    select c.id, c.status, c.updated_at, c.report_hold from copies c where c.paper_id in (select id from pp)
  )
  select jsonb_build_object(
    'stamp', md5(concat_ws('|',
      (select string_agg(concat_ws(':', id, q, k, rd), ',' order by id) from pp),
      (select concat_ws(':', count(*), max(updated_at), count(*) filter (where report_hold is not null)) from cs),
      (select count(*) from kids),
      (select concat_ws(':', count(*), max(activated_at), max(current_period_end))
       from subscriptions where parent_id = p_parent and status = 'active')
    ))
  );
$$;

revoke all on function class_pulse(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function parent_pulse(uuid) from public, anon, authenticated;
grant execute on function class_pulse(uuid, uuid, uuid) to service_role;
grant execute on function parent_pulse(uuid) to service_role;

-- Jobs the worker was cut off in the middle of (a run stops after a few minutes at most) stayed "running" for ever,
-- and their copies stayed "being checked". They are now tried again after 10 minutes, and marked failed after the
-- fifth try (they then show in the Admin page).
create or replace function claim_jobs(n int)
returns setof jobs
language plpgsql
as $$
begin
  update jobs set status = 'failed', last_error = coalesce(last_error, 'stopped while running'), updated_at = now()
  where status = 'running' and updated_at < now() - interval '10 minutes' and attempts >= 5;
  return query
  update jobs set status = 'running', attempts = attempts + 1, updated_at = now()
  where id in (
    select id from jobs
    where (status = 'queued' and run_after <= now())
       or (status = 'running' and updated_at < now() - interval '10 minutes')
    order by id
    limit n
    for update skip locked
  )
  returning *;
end;
$$;
grant execute on function claim_jobs(int) to service_role;
