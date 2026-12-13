-- Lesson plans (Teaching kit = Paper Maker + lesson plans; ₹149 a month on Teacher Pro, ₹1,499 per standard per
-- year for schools and colleges). Plans are built from the class's checked copies with no AI call, so they cost ₹0.

-- Every marked question of a class in one subject: the student, the paper, the question's topic, text and points,
-- and the marks. The class is a division, or a tuition teacher's standard (or all their standards).
create or replace function class_question_rows(
  p_teacher uuid, p_division uuid, p_standard int, p_subject text, p_since timestamptz)
returns table (copy_id uuid, student_id uuid, roll_no text, name text, paper_id uuid, paper_title text,
               at timestamptz, q text, topic text, question text, points jsonb, max numeric, awarded numeric,
               lost text)
language sql stable as $$
  select c.id, st.id, st.roll_no, st.display_name, p.id, p.title, c.created_at,
         m->>'q', nullif(i->>'topic', ''), i->>'question', coalesce(i->'points', '[]'::jsonb),
         (m->>'max')::numeric, (m->>'awarded')::numeric, nullif(m->>'lost', '')
  from copies c
  join papers p on p.id = c.paper_id
  join students st on st.id = c.student_id
  cross join lateral jsonb_array_elements(c.result->'marks') m
  left join lateral (
    select x from jsonb_array_elements(coalesce(p.scheme, '[]'::jsonb)) x where x->>'q' = m->>'q' limit 1
  ) sch(i) on true
  where c.result is not null and c.created_at >= p_since and c.status not in ('cancelled', 'photo_rejected')
    and coalesce(p.subject_name, p.subject::text) = p_subject
    and ((p_division is not null and st.division_id = p_division)
      or (p_division is null and p.teacher_id = p_teacher and (p_standard is null or st.standard = p_standard)))
  order by c.created_at desc
  limit 5000;
$$;

-- Subjects with checked copies for a class, newest first.
create or replace function class_subjects(p_teacher uuid, p_division uuid, p_standard int, p_since timestamptz)
returns table (subject text, copies bigint, last_at timestamptz)
language sql stable as $$
  select coalesce(p.subject_name, p.subject::text), count(distinct c.id), max(c.created_at)
  from copies c
  join papers p on p.id = c.paper_id
  join students st on st.id = c.student_id
  where c.result is not null and c.created_at >= p_since and c.status not in ('cancelled', 'photo_rejected')
    and coalesce(p.subject_name, p.subject::text) is not null
    and ((p_division is not null and st.division_id = p_division)
      or (p_division is null and p.teacher_id = p_teacher and (p_standard is null or st.standard = p_standard)))
  group by 1
  order by 3 desc;
$$;

grant execute on all functions in schema public to service_role;
notify pgrst, 'reload schema';
