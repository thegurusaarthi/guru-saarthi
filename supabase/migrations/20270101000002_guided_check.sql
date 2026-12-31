-- "Check a test" on WhatsApp, step by step (1 Jan 2027): parents scan their child's answer pages with the same
-- scanner as classes. A parent's scan belongs to one paper and one child, so it has no teacher or roll list.

alter table scan_sessions alter column teacher_id drop not null;
alter table scan_sessions add column if not exists parent_id uuid references parents(id) on delete cascade;
alter table scan_sessions add column if not exists student_id uuid references students(id) on delete cascade;
alter table scan_sessions drop constraint if exists scan_sessions_owner;
alter table scan_sessions add constraint scan_sessions_owner
  check (teacher_id is not null or (parent_id is not null and student_id is not null));
