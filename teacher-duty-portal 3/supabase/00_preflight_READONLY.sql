-- ============================================================
-- PREFLIGHT CHECK — READ-ONLY. Changes nothing.
-- Run this in Supabase → SQL Editor BEFORE running any migration, then send me the result
-- (or read it yourself). It shows what already exists in your project so nothing is overwritten.
-- ============================================================
with portal_tables(t) as (
  values ('teachers'),('admins'),('timetables'),('substitutions'),('exam_duties'),('notices'),('queries'),('query_replies')
)
select * from (
  -- every table in the public schema, with RLS state and row count
  select 1 as ord, 'TABLE' as section,
         c.relname || '  | RLS ' || case when c.relrowsecurity then 'ON' else 'OFF' end
         || '  | rows: ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text
         || case when c.relname in (select t from portal_tables) then '  | NAME USED BY THIS PORTAL' else '' end as detail
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'

  union all
  -- columns of any table whose name this portal also uses
  select 2, 'COLUMN', table_name || '.' || column_name || ' (' || data_type || case when is_nullable = 'NO' then ', required' else '' end || ')'
  from information_schema.columns
  where table_schema = 'public' and table_name in (select t from portal_tables)

  union all
  -- existing security policies
  select 3, 'POLICY', tablename || ' :: ' || policyname || ' (' || cmd || ')'
  from pg_policies where schemaname = 'public'

  union all
  -- functions the portal would create (it uses the prefix rps_)
  select 4, 'FUNCTION', p.proname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'rps\_%'

  union all
  select 5, 'AUTH USERS', count(*)::text || ' accounts; sample emails: ' || coalesce((select string_agg(email, ', ') from (select email from auth.users order by created_at limit 5) s), 'none')
  from auth.users
) r
order by ord, detail;
