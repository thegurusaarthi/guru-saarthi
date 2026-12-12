-- Flairbary Scan: teachers (or anyone they forward the link to) scan a whole class by turning pages under the
-- phone camera. Every page is read for the name and roll number written at the top, sorted into copies,
-- and only doubtful pages wait for the teacher on the check-and-fix page.

create table if not exists scan_sessions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teachers(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,  -- the teacher; gets the summary
  paper_id uuid not null references papers(id) on delete cascade,
  division_id uuid references divisions(id) on delete set null,         -- school and college classes
  label text not null,                                                  -- e.g. "8A Science", shown on the pages
  scan_token_hash text not null unique,     -- sha-256 of the scan link token; the link can be forwarded
  review_token_hash text unique,            -- sha-256 of the check-and-fix link token; teacher only
  status text not null default 'open',      -- open | sorting | sorted
  expires_at timestamptz not null,          -- scan link stops working after this
  created_at timestamptz not null default now(),
  sorted_at timestamptz
);
create index if not exists scan_sessions_teacher on scan_sessions (teacher_id, created_at desc);
alter table scan_sessions enable row level security;

create table if not exists scan_pages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references scan_sessions(id) on delete cascade,
  seq int not null,                         -- capture order
  path text not null,                       -- full page in the private "copies" bucket
  thumb_path text not null,                 -- small preview for the check-and-fix page
  uploaded boolean not null default false,
  new_copy boolean not null default false,  -- the scanner was told a new student's copy starts here
  read_at timestamptz,                      -- when the top of the page was read
  first_page boolean,                       -- a name or roll number is written at the top
  read_roll text,
  read_name text,
  roll_sure boolean,
  not_page boolean not null default false,  -- a hand, the desk, an empty frame
  student_id uuid references students(id) on delete set null,  -- fixed by sorting or by the teacher
  assigned_by text,                         -- auto | teacher
  removed boolean not null default false,   -- undone in the scanner or removed by the teacher
  copy_id uuid references copies(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (session_id, seq)
);
create index if not exists scan_pages_session on scan_pages (session_id, seq);
alter table scan_pages enable row level security;

-- Files of scanned pages that never became part of a copy (removed, not a page, never sorted) are deleted
-- after 30 days with their session, like every other photo. Pages that did become copies are deleted by
-- copies_to_purge, which already follows the parent's keep-for-the-year choice.
create or replace function scan_files_to_purge(p_limit int)
returns table (session_id uuid, paths text[]) language sql stable as $$
  select s.id,
         coalesce(array_agg(p.path) filter (where p.copy_id is null), '{}')
           || coalesce(array_agg(p.thumb_path), '{}')
  from scan_sessions s
  left join scan_pages p on p.session_id = s.id
  where s.created_at < now() - interval '30 days'
  group by s.id
  order by min(s.created_at)
  limit p_limit;
$$;
