-- Flairbary accounts on the website for teachers, parents, Principals and Heads of Department.
-- A person (contact) signs in with their email or phone number and a password. Tuition teachers can sign up by
-- themselves; parents and school staff set their password from a one-time link (sent by an admin now, and by the
-- WhatsApp bot once it is live), because a phone number can't be checked on the website.

create table if not exists user_logins (
  contact_id uuid primary key references contacts(id) on delete cascade,
  email text unique,                       -- lower case; optional
  phone text,                              -- digits with country code, e.g. 919820543299 (for signing in)
  password_hash text not null,
  failed_count int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists user_logins_phone on user_logins (phone) where phone is not null;
alter table user_logins enable row level security;

create table if not exists user_sessions (
  token_hash text primary key,             -- sha-256 of the session token; the token itself is never stored
  contact_id uuid not null references contacts(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists user_sessions_contact on user_sessions (contact_id);
create index if not exists user_sessions_expiry on user_sessions (expires_at);
alter table user_sessions enable row level security;

-- One-time links to set or reset a password.
create table if not exists login_links (
  token_hash text primary key,
  contact_id uuid not null references contacts(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by text,                         -- 'admin:<id>', 'trial', 'whatsapp'
  created_at timestamptz not null default now()
);
create index if not exists login_links_contact on login_links (contact_id);
alter table login_links enable row level security;

-- Counts for rate limits (sign-ups and failed sign-ins per network address, hashed).
create table if not exists auth_events (
  id bigint generated always as identity primary key,
  kind text not null,                      -- 'signup' | 'signin_fail'
  key_hash text not null,
  at timestamptz not null default now()
);
create index if not exists auth_events_lookup on auth_events (kind, key_hash, at);
alter table auth_events enable row level security;

-- Clean up old sessions, links and rate-limit rows every night.
create or replace function auth_cleanup() returns void language sql as $$
  delete from user_sessions where expires_at < now() - interval '1 day';
  delete from login_links where expires_at < now() - interval '7 days';
  delete from auth_events where at < now() - interval '2 days';
$$;

select cron.schedule('flairbary-auth-cleanup', '47 21 * * *', $$ select auth_cleanup(); $$); -- 03:17 IST

grant select, insert, update, delete on user_logins, user_sessions, login_links, auth_events to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function auth_cleanup() to service_role;

notify pgrst, 'reload schema';
