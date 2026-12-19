-- 1. Free add-ons given from the Admin page, each with a start and an end date.
--    Applied when the start date comes (now, or by the 10-minute tick below); taking one away puts back what was there.
create table if not exists free_grants (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('teacher_pro', 'paper_maker', 'lesson_planner', 'tests_addon', 'plan')),
  plan text check (plan is null or plan in ('s_four', 's_all', 's_yearly', 'd_four', 'd_all', 'd_yearly')),
  contact_id uuid not null references contacts(id) on delete cascade,
  teacher_id uuid references teachers(id) on delete cascade,
  parent_id uuid references parents(id) on delete cascade,
  student_id uuid references students(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'active', 'cancelled')),
  previous_plan text,             -- teacher_pro: the plan before it ('free' or 'pro')
  previous_until timestamptz,     -- the end date before it, put back if it is taken away early
  subscription_id uuid references subscriptions(id) on delete set null, -- kind 'plan': the plan row it made
  note text,
  tell boolean not null default true, -- send them a WhatsApp message when it starts
  given_by uuid,                  -- admin_users.id
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  cancelled_at timestamptz,
  check (ends_at > starts_at),
  check ((kind in ('teacher_pro', 'paper_maker', 'lesson_planner')) = (teacher_id is not null)),
  check ((kind in ('tests_addon', 'plan')) = (parent_id is not null and student_id is not null)),
  check ((kind = 'plan') = (plan is not null))
);
create index if not exists free_grants_due on free_grants (starts_at) where status = 'scheduled';
create index if not exists free_grants_contact on free_grants (contact_id, created_at desc);
alter table free_grants enable row level security;

create or replace function apply_free_grants()
returns int language plpgsql as $$
declare
  g free_grants;
  n int := 0;
  prev_until timestamptz;
  prev_plan text;
  sub uuid;
  ref uuid;
begin
  for g in
    select * from free_grants
    where status = 'scheduled' and starts_at <= now() and ends_at > now()
    order by starts_at
    for update skip locked
  loop
    prev_until := null; prev_plan := null; sub := null;
    if g.kind = 'teacher_pro' then
      select plan, plan_until into prev_plan, prev_until from teachers where id = g.teacher_id;
      -- Pro with no end date is Pro for good: leave it. Otherwise the later of the two end dates.
      update teachers
        set plan = 'pro',
            plan_until = case when plan = 'pro' and plan_until is null then null
                              when plan = 'pro' then greatest(plan_until, g.ends_at)
                              else g.ends_at end
        where id = g.teacher_id;
    elsif g.kind = 'paper_maker' then
      select paper_maker_until into prev_until from teachers where id = g.teacher_id;
      update teachers set paper_maker_until = greatest(paper_maker_until, g.ends_at) where id = g.teacher_id;
    elsif g.kind = 'lesson_planner' then
      select lesson_planner_until into prev_until from teachers where id = g.teacher_id;
      update teachers set lesson_planner_until = greatest(lesson_planner_until, g.ends_at) where id = g.teacher_id;
    elsif g.kind = 'tests_addon' then
      select tests_addon_until into prev_until from parent_students
        where parent_id = g.parent_id and student_id = g.student_id;
      update parent_students set tests_addon_until = greatest(tests_addon_until, g.ends_at)
        where parent_id = g.parent_id and student_id = g.student_id;
    elsif g.kind = 'plan' then
      -- Plans belong to the child's first student record (as when a parent pays).
      select coalesce(child_ref, student_id) into ref from parent_students
        where parent_id = g.parent_id and student_id = g.student_id;
      if ref is not null then
        insert into subscriptions (parent_id, student_id, plan, track, amount_paise, status, provider, provider_ref,
                                   period_start, activated_at, current_period_end)
        values (g.parent_id, ref, g.plan, case when g.plan like 'd\_%' then 'degree' else 'school' end, 0, 'active',
                'free', 'Free from the Admin page', g.starts_at, now(), g.ends_at)
        returning id into sub;
      end if;
    end if;
    update free_grants
      set status = 'active', applied_at = now(), previous_until = prev_until, previous_plan = prev_plan,
          subscription_id = sub
      where id = g.id;
    if g.tell then
      insert into jobs (kind, payload) values ('grant_notice', jsonb_build_object('grant_id', g.id));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Taking a free add-on away: a future one is simply cancelled; a running one puts back the end date from
-- before it (only if nothing else has changed that date since), and a free plan ends now.
create or replace function cancel_free_grant(p_id uuid)
returns text language plpgsql as $$
declare g free_grants;
begin
  select * into g from free_grants where id = p_id for update;
  if not found then return 'missing'; end if;
  if g.status = 'cancelled' then return 'already'; end if;
  if g.status = 'active' and g.ends_at > now() then
    if g.kind = 'teacher_pro' then
      update teachers set plan = coalesce(g.previous_plan, 'free'), plan_until = g.previous_until
        where id = g.teacher_id and plan_until = g.ends_at;
    elsif g.kind = 'paper_maker' then
      update teachers set paper_maker_until = g.previous_until where id = g.teacher_id and paper_maker_until = g.ends_at;
    elsif g.kind = 'lesson_planner' then
      update teachers set lesson_planner_until = g.previous_until
        where id = g.teacher_id and lesson_planner_until = g.ends_at;
    elsif g.kind = 'tests_addon' then
      update parent_students set tests_addon_until = g.previous_until
        where parent_id = g.parent_id and student_id = g.student_id and tests_addon_until = g.ends_at;
    elsif g.kind = 'plan' and g.subscription_id is not null then
      update subscriptions set status = 'expired', current_period_end = now() where id = g.subscription_id;
    end if;
  end if;
  update free_grants set status = 'cancelled', cancelled_at = now() where id = p_id;
  return 'ok';
end $$;

select cron.schedule('flairbary-free-grants', '*/10 * * * *', $$ select apply_free_grants(); $$);

-- 2. Deleting a profile (the person asks, on the website or on WhatsApp).
-- Payment records are kept without names or numbers (accounts law), and links that used to block a delete
-- now let go: a school keeps copies its staff sent, commissions keep their amounts, referrals are forgotten.
create table if not exists payments_archive (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid,           -- the deleted plan row (no link: the row is gone)
  plan text,
  track text,
  amount_paise int,
  status text,
  provider text,
  provider_ref text,
  period_start timestamptz,
  period_end timestamptz,
  activated_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz,
  archived_at timestamptz not null default now(),
  reason text not null default 'profile deleted'
);
alter table payments_archive enable row level security;

alter table copies alter column uploaded_by drop not null;
alter table copies drop constraint if exists copies_uploaded_by_fkey;
alter table copies add constraint copies_uploaded_by_fkey
  foreign key (uploaded_by) references contacts(id) on delete set null;
alter table commissions drop constraint if exists commissions_subscription_id_fkey;
alter table commissions add constraint commissions_subscription_id_fkey
  foreign key (subscription_id) references subscriptions(id) on delete set null;
-- A school's paper can stay with its class after the teacher who made it leaves.
alter table papers drop constraint if exists papers_owner;
alter table papers add constraint papers_owner
  check (teacher_id is not null or parent_id is not null or division_id is not null);
alter table teachers drop constraint if exists teachers_referred_by_fkey;
alter table teachers add constraint teachers_referred_by_fkey
  foreign key (referred_by) references teachers(id) on delete set null;

-- What deleting this person removes (p_dry) or removes it. Returns counts, the reason it can't (blocked), and the
-- storage paths of the photos to remove afterwards.
--  - Parent: their profile, children's links, plans, own tests and photos. A class's copies of the child stay
--    with the class.
--  - Tuition teacher (class owner): their classes, students, papers, copies and photos. Not while other families'
--    paid plans depend on those students, or while commissions are on record (both need us first).
--  - School or class staff: their profile only. Papers and copies they made stay with the school (with the class
--    the paper was for) or with the tuition class owner.
create or replace function delete_profile(p_contact uuid, p_dry boolean default true)
returns jsonb language plpgsql as $$
declare
  t teachers;
  p parents;
  owner boolean := false;
  stud uuid[] := '{}';
  own_papers uuid[] := '{}';
  copy_ids uuid[] := '{}';
  staff uuid[] := '{}';
  subs uuid[] := '{}';
  paid int := 0;
  comm int := 0;
  kids int := 0;
  plans int := 0;
  blocked text := null;
  paths text[] := '{}';
begin
  if not exists (select 1 from contacts where id = p_contact) then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into t from teachers where contact_id = p_contact;
  select * into p from parents where contact_id = p_contact;

  if t.id is not null then
    owner := t.institution_id is null and t.class_owner_id is null;
    select count(*) into comm from commissions where teacher_id = t.id;
    if owner then
      select coalesce(array_agg(id), '{}') into stud from students where teacher_id = t.id;
      select coalesce(array_agg(contact_id), '{}') into staff from teachers where class_owner_id = t.id;
      select coalesce(array_agg(id), '{}') into own_papers from papers
        where teacher_id = t.id or teacher_id in (select id from teachers where class_owner_id = t.id);
      select count(distinct s.parent_id) into paid from subscriptions s
        where s.student_id = any(stud) and s.status in ('active', 'cancelled') and s.current_period_end > now()
          and s.amount_paise > 0;
    elsif t.class_owner_id is null then
      -- School staff: a paper not tied to any class can't stay with the school, so it goes.
      select coalesce(array_agg(id), '{}') into own_papers from papers where teacher_id = t.id and division_id is null;
    end if;
  end if;
  if p.id is not null then
    select count(*) into kids from parent_students where parent_id = p.id;
    select coalesce(array_agg(id), '{}') into own_papers from (
      select id from papers where parent_id = p.id union select unnest(own_papers)) x;
  end if;

  -- Copies that go: the person's own uploads (not a school's), and everything of a tuition class that goes.
  select coalesce(array_agg(id), '{}') into copy_ids from copies c
    where (c.uploaded_by = p_contact and (t.id is null or owner))
       or (owner and (c.student_id = any(stud) or c.paper_id = any(own_papers)))
       or (p.id is not null and c.paper_id = any(own_papers));
  select coalesce(array_agg(id), '{}') into subs from subscriptions s
    where (p.id is not null and s.parent_id = p.id) or (t.id is not null and s.teacher_id = t.id)
       or (owner and s.student_id = any(stud));
  select count(*) into plans from subscriptions
    where id = any(subs) and (p.id is not null and parent_id = p.id or t.id is not null and teacher_id = t.id)
      and status in ('active', 'cancelled') and current_period_end > now() and amount_paise > 0;

  if paid > 0 then blocked := 'paid_families';
  elsif comm > 0 then blocked := 'commissions';
  end if;

  if p_dry or blocked is not null then
    return jsonb_build_object(
      'role', case when t.id is not null then case when owner then 'teacher' else 'staff' end
                   when p.id is not null then 'parent' else 'other' end,
      'children', kids, 'students', coalesce(array_length(stud, 1), 0),
      'papers', coalesce(array_length(own_papers, 1), 0), 'copies', coalesce(array_length(copy_ids, 1), 0),
      'staff', coalesce(array_length(staff, 1), 0), 'paid_plans', plans, 'paid_families', paid,
      'principal', exists (select 1 from institutions where admin_contact_id = p_contact),
      'blocked', blocked, 'deleted', false);
  end if;

  -- Photos to remove from storage once the rows are gone.
  select coalesce(array_agg(x), '{}') into paths from (
    select unnest(page_paths) x from copies where id = any(copy_ids)
    union all select pdf_path from copies where id = any(copy_ids) and pdf_path is not null
    union all select unnest(question_image_paths) from papers where id = any(own_papers)
    union all select unnest(key_image_paths) from papers where id = any(own_papers)
    union all select sp.path from scan_pages sp join scan_sessions ss on ss.id = sp.session_id
      where ss.contact_id = p_contact or (owner and ss.teacher_id = t.id)
    union all select sp.thumb_path from scan_pages sp join scan_sessions ss on ss.id = sp.session_id
      where (ss.contact_id = p_contact or (owner and ss.teacher_id = t.id)) and sp.thumb_path is not null
    union all select t.logo_path where t.logo_path is not null
  ) y where x is not null;

  insert into payments_archive (subscription_id, plan, track, amount_paise, status, provider, provider_ref,
                                period_start, period_end, activated_at, refunded_at, created_at)
    select id, plan, track, amount_paise, status, provider, provider_ref, period_start, current_period_end,
           activated_at, refunded_at, created_at
    from subscriptions where id = any(subs) and amount_paise > 0;

  if owner then
    -- The class's staff start afresh (their staff rows go with the class).
    update contacts set role = null, state = 'new', state_data = '{}' where id = any(staff);
  elsif t.class_owner_id is not null then
    -- A tuition class's papers stay with the class owner.
    update papers set teacher_id = t.class_owner_id where teacher_id = t.id;
  elsif t.id is not null then
    -- A school's papers stay with the class they were for.
    update papers set teacher_id = null where teacher_id = t.id and division_id is not null;
  end if;
  delete from copies where id = any(copy_ids);
  if owner then
    delete from students where id = any(stud);
  end if;
  delete from papers where id = any(own_papers);
  delete from contacts where id = p_contact; -- the rest goes with it (teacher, parent, sign-in, sessions…)
  return jsonb_build_object('deleted', true, 'paths', to_jsonb(paths));
end $$;
