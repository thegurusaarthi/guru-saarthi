-- Which parents joined a class (1 Jan 2027): teachers, class owners, school staff and Principals see, for their
-- roll list, which students' parents are on Flairbary, how they joined and their mobile numbers.
--   link     the class's parents' link (WhatsApp "join <code>", with or without another parent's referral)
--   request  the parent asked on the website to link their child, and Flairbary approved it after checking
--   own      the parent's own record of their child (made at website sign-up; never a class's)

alter table parent_students add column if not exists joined_via text
  check (joined_via in ('link', 'request', 'own'));

-- Links made before today.
update parent_students ps set joined_via = 'request'
where ps.joined_via is null and exists (
  select 1 from link_requests r
  where r.status = 'approved' and r.parent_id = ps.parent_id and r.linked_student_id = ps.student_id
);
update parent_students ps set joined_via = 'own'
where ps.joined_via is null and exists (
  select 1 from link_requests r where r.parent_id = ps.parent_id and r.own_student_id = ps.student_id
);
update parent_students ps set joined_via = 'link'
from students s
where ps.joined_via is null and s.id = ps.student_id and (s.teacher_id is not null or s.division_id is not null);

create index if not exists parent_students_student on parent_students (student_id);

-- Division counts for the school's Divisions page: families with a plan, and students with a parent on Flairbary.
drop function if exists division_paying(uuid);
create or replace function division_paying(p_division uuid)
returns table (paying int, students int, with_parent int) language sql stable as $$
  select count(*) filter (where student_has_plan(s.id))::int,
         count(*)::int,
         count(*) filter (where exists (
           select 1 from parent_students ps where ps.student_id = s.id and ps.joined_via is distinct from 'own'
         ))::int
  from students s where s.division_id = p_division;
$$;
