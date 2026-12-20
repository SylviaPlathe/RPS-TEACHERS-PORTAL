-- Link the TWO EXISTING Supabase Auth accounts to the portal's profiles table.
-- Passwords are not changed. Safe to run again.
-- Run AFTER compatibility_profiles_schema.sql.
begin;

insert into public.profiles
  (id, teacher_id, full_name, role, subject, department, is_active, must_change_password, created_at)
select
  u.id,
  v.teacher_id,
  v.full_name,
  'admin',
  'Administration',
  'Administration',
  true,
  false,
  now()
from (values
  ('IPSADMIN01', 'Ms. Ipsita Choudhury', 'admiin95@example.com'),
  ('UMGADMIN02', 'Mr. Umang Mehrotra', 'admiin2@example.com')
) as v(teacher_id, full_name, email)
join auth.users u on lower(u.email) = lower(v.email)
on conflict (id) do update set
  teacher_id = excluded.teacher_id,
  full_name = excluded.full_name,
  role = 'admin',
  subject = excluded.subject,
  department = excluded.department,
  is_active = true,
  must_change_password = false;

commit;

-- Must return exactly two rows. If it returns fewer, check Authentication > Users for the exact emails.
select id, teacher_id, full_name, role, is_active
from public.profiles
where teacher_id in ('IPSADMIN01','UMGADMIN02')
order by teacher_id;
