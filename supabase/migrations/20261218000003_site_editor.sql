-- Editing the website from the Admin page. Edits to elements (by their data-e key) and site-wide settings are saved
-- as drafts; publishing makes them live and keeps a copy of the whole live state (a release) for rolling back.
-- The Cloudflare worker reads the live state (published values only) and applies it as it serves each page.

create table if not exists site_edits (
  id uuid primary key default gen_random_uuid(),
  page text not null,                  -- 'index.html' …, or '*' for every page
  key text not null,                   -- the element's data-e key, or 'title' / 'description'
  kind text not null check (kind in ('text', 'html', 'href', 'src', 'alt', 'style', 'hide', 'content')),
  draft jsonb,                         -- waiting to be published (null with has_draft: back to the original)
  has_draft boolean not null default false,
  live jsonb,                          -- published
  original text,                       -- what it said before any edit
  label text,                          -- a short description, for the list of edits
  updated_by uuid references admin_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (page, key, kind)
);
create index if not exists site_edits_draft on site_edits (has_draft) where has_draft;
alter table site_edits enable row level security;

create table if not exists site_settings (
  key text primary key check (key in ('look', 'css', 'banner', 'maintenance', 'words', 'redirects')),
  draft jsonb,
  has_draft boolean not null default false,
  live jsonb,
  updated_by uuid references admin_users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table site_settings enable row level security;

create table if not exists site_releases (
  id bigserial primary key,
  at timestamptz not null default now(),
  admin_user_id uuid references admin_users(id) on delete set null,
  note text,
  changes int not null default 0,
  snapshot jsonb not null              -- the whole live state after this release
);
alter table site_releases enable row level security;

-- Pictures uploaded in the editor: public (they're on the website), up to 5 MB; PNG, JPEG, WebP, GIF (no SVG,
-- which could run code when opened from the site's own address).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site', 'site', true, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
