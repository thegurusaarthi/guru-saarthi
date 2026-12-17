-- 17 Dec 2026 (night, owner): families no longer send class-test copies with a test code. Every test a school,
-- college or tuition class gives is scanned by its teachers or staff; tests parents check stay with the family.
drop index if exists papers_submit_code;
alter table papers drop column if exists submit_code;
alter table papers drop column if exists submit_until;
notify pgrst, 'reload schema';
