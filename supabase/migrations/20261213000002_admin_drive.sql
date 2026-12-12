-- Admin page (owner only, WhatsApp login) and Google Drive storage for copies parents chose to keep.

-- ---------- admin ----------
alter table dashboard_tokens drop constraint if exists dashboard_tokens_kind_check;
alter table dashboard_tokens add constraint dashboard_tokens_kind_check
  check (kind in ('teacher', 'institution', 'parent', 'admin_login', 'admin'));

create table if not exists admin_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  admin_contact_id uuid references contacts(id) on delete set null,
  action text not null,
  target text,                 -- e.g. 'teacher:<id>'
  details jsonb
);
create index if not exists admin_log_at on admin_log (at desc);
alter table admin_log enable row level security;

-- Settings that are not secret (Drive folder id, connected account).
create table if not exists app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;

-- Secrets made by the app itself (the Google Drive sign-in), kept encrypted in Supabase Vault.
-- Only the server (service role) can call these.
create or replace function set_app_secret(p_name text, p_value text)
returns void language plpgsql security definer set search_path = public, vault as $$
declare _id uuid;
begin
  select id into _id from vault.secrets where name = p_name;
  if _id is null then perform vault.create_secret(p_value, p_name);
  else perform vault.update_secret(_id, p_value);
  end if;
end $$;

create or replace function get_app_secret(p_name text)
returns text language sql security definer set search_path = public, vault stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name;
$$;

create or replace function delete_app_secret(p_name text)
returns void language sql security definer set search_path = public, vault as $$
  delete from vault.secrets where name = p_name;
$$;

revoke all on function set_app_secret(text, text) from public, anon, authenticated;
revoke all on function get_app_secret(text) from public, anon, authenticated;
revoke all on function delete_app_secret(text) from public, anon, authenticated;
grant execute on function set_app_secret(text, text) to service_role;
grant execute on function get_app_secret(text) to service_role;
grant execute on function delete_app_secret(text) to service_role;

-- ---------- copies kept in Google Drive ----------
alter table copies add column if not exists drive_file_id text;  -- PDF of the copy in Flairbary's Google Drive
alter table copies add column if not exists drive_name text;
alter table copies add column if not exists archived_at timestamptz; -- photos moved to Drive or deleted

-- Marked copies a day old whose photos are still in Supabase storage. Copies of students on a paid plan go to
-- Drive (keep = true); the photos of everyone else are deleted, keeping only marks and reports.
create or replace function copies_to_archive(p_limit int)
returns table (id uuid, page_paths text[], keep boolean) language sql stable as $$
  select c.id, c.page_paths, coalesce(student_has_plan(c.student_id), false)
  from copies c
  where c.status = 'done'
    and c.page_paths <> '{}'
    and c.drive_file_id is null
    and c.archived_at is null
    and c.updated_at < now() - interval '24 hours'
  order by c.updated_at
  limit p_limit;
$$;

-- The 30-day / keep-for-the-year rule now also covers copies kept in Drive.
drop function if exists copies_to_purge(int);
create or replace function copies_to_purge(p_limit int)
returns table (id uuid, page_paths text[], drive_file_id text) language sql stable as $$
  select c.id, c.page_paths, c.drive_file_id
  from copies c
  left join students st on st.id = c.student_id
  left join divisions d on d.id = st.division_id
  left join institutions i on i.id = d.institution_id
  where (c.page_paths <> '{}' or c.drive_file_id is not null)
    and c.created_at < now() - interval '30 days'
    and not (
      exists (select 1 from parent_students ps
              where ps.student_id = c.student_id and ps.keep_year and has_plan(ps.parent_id, c.student_id))
      and now() < coalesce(
        case when i.year_end is not null and i.year_end >= (c.created_at at time zone 'Asia/Kolkata')::date
             then (i.year_end + 1)::timestamp at time zone 'Asia/Kolkata' end,
        make_date(
          extract(year from c.created_at at time zone 'Asia/Kolkata')::int
            + case when extract(month from c.created_at at time zone 'Asia/Kolkata') >= 6 then 1 else 0 end,
          6, 1)::timestamp at time zone 'Asia/Kolkata')
    )
  order by c.created_at
  limit p_limit;
$$;

-- Move or delete photos of marked copies every 15 minutes.
select cron.schedule('flairbary-archive', '*/15 * * * *', $$ select call_worker('archive'); $$);
