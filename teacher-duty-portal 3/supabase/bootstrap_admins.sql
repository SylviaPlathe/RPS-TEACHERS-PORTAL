-- ============================================================
-- One-time setup: link the three admin logins to the portal.
-- Run AFTER migrations/001_portal_schema.sql.
--
-- 1. Supabase → Authentication → Users → Add user → "Create new user".
--    Create these three, tick "Auto Confirm User", and give each a STRONG, DIFFERENT password
--    (at least 12 characters). Do not share these passwords in chat or commit them anywhere.
--        admin01@rps-portal.example.com   (Principal)
--        admin02@rps-portal.example.com   (Headmaster)
--        admin03@rps-portal.example.com   (Coordinator)
-- 2. Run this file in the SQL Editor.
-- Staff then sign in to the portal with  ADMIN01 / ADMIN02 / ADMIN03  + their password.
--
-- SAFE: it only ADDS rows. If an admin row with the same id already exists it is left untouched
-- (nothing is overwritten). The result below shows which admins are linked to a login.
-- ============================================================
insert into public.admins (id, name, role, auth_user_id)
select v.id, v.name, v.role, u.id
from (values
  ('ADMIN01', 'Ms. Ipsita Chaudhary', 'Principal',   'admin01@rps-portal.example.com'),
  ('ADMIN02', 'Mr. Umang Mehrotra',   'Headmaster',  'admin02@rps-portal.example.com'),
  ('ADMIN03', 'Mr. Ankit Paul',       'Coordinator', 'admin03@rps-portal.example.com')
) as v(id, name, role, email)
join auth.users u on u.email = v.email
on conflict (id) do nothing;

-- Expect 3 rows with linked = true. If one shows linked = false, an admin row already existed without a login:
-- link it deliberately with (replace the email/id):
--   update public.admins set auth_user_id = (select id from auth.users where email = 'admin01@rps-portal.example.com')
--   where id = 'ADMIN01' and auth_user_id is null;
select id, name, role, (auth_user_id is not null) as linked from public.admins order by id;

-- OPTIONAL — only for a Coordinator who also teaches (Mr. Ankit Paul). First add him as a teacher in the portal
-- (Admin → Teachers → Add Teacher), then run this with the Teacher ID the portal showed:
-- update public.admins set teacher_id = 'TCH123' where id = 'ADMIN03';
