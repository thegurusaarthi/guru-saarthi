-- Admin sign-in with email and password (no more WhatsApp login links), and 7-day web trials for classes.

-- ---------- admins ----------
create table if not exists admin_users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text,
  password_hash text not null,          -- PBKDF2-SHA256, "pbkdf2$<iterations>$<salt b64>$<hash b64>"
  disabled boolean not null default false,
  failed_count int not null default 0,  -- wrong passwords in a row
  locked_until timestamptz,             -- set after 5 wrong passwords
  last_login_at timestamptz,
  created_by uuid references admin_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists admin_users_email on admin_users (lower(email));
alter table admin_users enable row level security;

create table if not exists admin_sessions (
  token_hash text primary key,          -- sha-256 of the session token; the token itself is never stored
  admin_id uuid not null references admin_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists admin_sessions_expiry on admin_sessions (expires_at);
alter table admin_sessions enable row level security;

alter table admin_log add column if not exists admin_user_id uuid references admin_users(id) on delete set null;

-- ---------- trials ----------
alter table teachers add column if not exists trial_until timestamptz;

create table if not exists trials (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  teacher_name text not null,
  class_name text not null,
  phone text,
  email text,
  board board,
  standard int check (standard between 5 and 12),
  notes text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ended_at timestamptz,                 -- ended early by an admin
  created_by uuid references admin_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists trials_created on trials (created_at desc);
alter table trials enable row level security;

-- Class page links for trial teachers.
alter table dashboard_tokens drop constraint if exists dashboard_tokens_kind_check;
alter table dashboard_tokens add constraint dashboard_tokens_kind_check
  check (kind in ('teacher', 'institution', 'parent', 'admin_login', 'admin', 'class'));

-- Old WhatsApp admin login links are no longer accepted.
delete from dashboard_tokens where kind in ('admin_login', 'admin');

-- Expired admin sessions are cleaned up with the other expired links.
select cron.schedule('flairbary-admin-sessions', '17 3 * * *',
  $$ delete from admin_sessions where expires_at < now() - interval '1 day'; $$);
