-- ============================================================
-- PERMISSION CHECK — proves the security rules work on YOUR database.
-- Changes nothing (everything is rolled back). Run in Supabase → SQL Editor, one block at a time.
-- I have NOT been able to run this against a real database; please run it and read the results.
--
-- Before you start, find two auth user ids (copy the "id" values):
--   select id, email from auth.users where email in ('admin01@rps-portal.example.com', 'tch101@rps-portal.example.com');
-- Replace TEACHER_UUID and ADMIN_UUID below.
-- ============================================================

-- ---- A. Acting as a TEACHER ----
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"TEACHER_UUID","role":"authenticated"}', true);

select 'A1 expect: only my own rows' as test, count(*) as rows_visible from public.queries;
select 'A2 expect: all notices'      as test, count(*) as rows_visible from public.notices;
select 'A3 expect: only my timetable' as test, count(distinct teacher_id) as teachers_visible from public.timetables;   -- 1
select 'A4 expect: only my duties'   as test, count(distinct teacher_id) as teachers_visible from public.exam_duties;   -- 0 or 1

-- Each of these must FAIL with "new row violates row-level security policy" (or change 0 rows):
insert into public.notices (title) values ('teacher should not be able to post');
-- (run each of the next ones separately if the first error stops the block)
-- update public.queries set resolved = true;                       -- expect: UPDATE 0
-- delete from public.substitutions;                                -- expect: DELETE 0
-- insert into public.teachers (id,name,subject,department) values ('TCH999','x','x','x');  -- expect: error
rollback;

-- ---- B. Acting as an ADMIN ----
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ADMIN_UUID","role":"authenticated"}', true);
select 'B1 expect: all teachers' as test, count(*) from public.teachers;
select 'B2 expect: all queries'  as test, count(*) from public.queries;
insert into public.notices (title) values ('admin test notice');   -- expect: succeeds (rolled back below)
rollback;

-- ---- C. NOT signed in (anon key only) ----
begin;
set local role anon;
select 'C1 expect: permission denied / 0 rows' as test, count(*) from public.teachers;
rollback;
