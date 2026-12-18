-- Admin sign-in, second step: a 6-digit code from an authenticator app. Sessions have a level ("code": waiting for
-- the code; "setup": must set up the authenticator; "full"). Devices can be trusted for 30 days.

alter table admin_users add column if not exists totp_secret text;
alter table admin_users add column if not exists totp_pending text;
alter table admin_users add column if not exists totp_enabled_at timestamptz;
alter table admin_users add column if not exists totp_last_step bigint;
alter table admin_users add column if not exists recovery_hashes text[] not null default '{}';

alter table admin_sessions add column if not exists level text not null default 'full'
  check (level in ('full', 'code', 'setup'));

create table if not exists admin_devices (
  token_hash text primary key,          -- sha-256 of the device token kept in the admin's browser
  admin_id uuid not null references admin_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists admin_devices_admin on admin_devices (admin_id);
alter table admin_devices enable row level security;

-- The admin log, newest first, by admin and by target.
create index if not exists admin_log_at on admin_log (at desc);
create index if not exists admin_log_target on admin_log (target);
