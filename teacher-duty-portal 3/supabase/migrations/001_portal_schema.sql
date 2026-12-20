-- ============================================================
-- Ramanujan Public School – Teacher Duty Portal
-- Migration 001: portal tables, security rules, realtime.
--
-- NON-DESTRUCTIVE: never drops a table, column or row, never deletes or rewrites existing data.
-- It runs as ONE transaction: if any step fails, nothing at all is changed.
--   * Fresh project  -> creates everything.
--   * Existing tables -> only adds missing columns/indexes, and replaces the security policies
--                        that earlier versions of THIS portal created.
--   * Incompatible or unknown tables/policies -> stops with a message instead of touching them.
-- Run 00_preflight_READONLY.sql first. Back up your data first (see README).
-- Safe to run more than once.
-- ============================================================
begin;

-- ---------- 0. SAFETY GUARDS (read-only checks) ----------
do $$
declare
  rec record;
  problems text := '';
begin
  -- 0a. Tables that already exist must contain the columns this portal needs.
  for rec in
    select * from (values
      ('teachers','id'),('teachers','name'),('teachers','subject'),('teachers','department'),
      ('admins','id'),('admins','name'),
      ('timetables','teacher_id'),('timetables','day'),('timetables','period'),('timetables','class'),('timetables','subject'),
      ('substitutions','date'),('substitutions','day'),('substitutions','period'),('substitutions','class'),
      ('substitutions','absent_teacher_id'),('substitutions','replacement_teacher_id'),
      ('exam_duties','teacher_id'),('exam_duties','exam_date'),('exam_duties','class'),
      ('notices','title'),('notices','priority'),
      ('queries','teacher_id'),('queries','message'),
      ('query_replies','query_id'),('query_replies','text')
    ) as v(tbl, col)
  loop
    if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = rec.tbl)
       and not exists (select 1 from information_schema.columns
                       where table_schema = 'public' and table_name = rec.tbl and column_name = rec.col) then
      problems := problems || format(E'\n  - table %I has no column %I', rec.tbl, rec.col);
    end if;
  end loop;

  -- 0b. Policies on these tables must be ones this portal (or its earlier versions) created.
  for rec in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('teachers','admins','timetables','substitutions','exam_duties','notices','queries','query_replies')
      and policyname not in (
        -- current policies
        'teachers: read','teachers: admins write','admins: read own','timetables: read','timetables: admins write',
        'substitutions: read','substitutions: admins write','exam_duties: read','exam_duties: admins write',
        'notices: read','notices: admins write','queries: read','queries: teachers create own','queries: admins change',
        'query_replies: read','query_replies: admins write',
        -- policies created by the first (demo) version of this portal
        'Authenticated read teachers','Authenticated read timetables','Authenticated read substitutions',
        'Authenticated read exam_duties','Authenticated read notices','Teacher reads own queries',
        'Teacher inserts own queries','Read replies to own queries','Admins manage teachers','Admins manage timetables',
        'Admins manage substitutions','Admins manage exam_duties','Admins manage notices','Admins manage all queries',
        'Admins manage replies')
  loop
    problems := problems || format(E'\n  - unknown policy "%s" on table %I', rec.policyname, rec.tablename);
  end loop;

  if problems <> '' then
    raise exception E'Stopped. Nothing was changed. This project already has items the portal does not recognise:%\nRun supabase/00_preflight_READONLY.sql and send me the output so the migration can be adapted safely.', problems;
  end if;
end $$;

-- ---------- 1. TABLES (created only if missing) ----------
create table if not exists public.teachers (
  id text primary key check (id ~ '^TCH[0-9]+$'),
  name text not null,
  subject text not null,
  department text not null,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.admins (
  id text primary key check (id ~ '^ADMIN[0-9]+$'),
  name text not null,
  role text not null default 'Coordinator' check (role in ('Principal', 'Headmaster', 'Coordinator')),
  teacher_id text references public.teachers(id) on delete set null,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.timetables (
  id uuid primary key default gen_random_uuid(),
  teacher_id text not null references public.teachers(id) on delete cascade,
  day text not null check (day in ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat')),
  period int not null check (period between 1 and 8),
  class text not null,
  subject text not null,
  unique (teacher_id, day, period)
);

-- ---------- 2. HELPER FUNCTIONS (prefixed rps_ so nothing existing is replaced) ----------
-- SECURITY DEFINER: lets the security rules look inside admins/teachers without being blocked by RLS themselves.
create or replace function public.rps_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where auth_user_id = auth.uid());
$$;
create or replace function public.rps_my_teacher_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.teachers where auth_user_id = auth.uid();
$$;
create or replace function public.rps_my_admin_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.admins where auth_user_id = auth.uid();
$$;
revoke all on function public.rps_is_admin(), public.rps_my_teacher_id(), public.rps_my_admin_id() from public, anon;
grant execute on function public.rps_is_admin(), public.rps_my_teacher_id(), public.rps_my_admin_id() to authenticated;

create table if not exists public.substitutions (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  day text not null check (day in ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat')),
  period int not null check (period between 1 and 8),
  class text not null,
  absent_teacher_id text not null references public.teachers(id) on delete cascade,
  replacement_teacher_id text not null references public.teachers(id) on delete cascade,
  created_by text default public.rps_my_admin_id() references public.admins(id) on delete set null,
  created_at timestamptz not null default now(),
  check (absent_teacher_id <> replacement_teacher_id)
);

create table if not exists public.exam_duties (
  id uuid primary key default gen_random_uuid(),
  teacher_id text not null references public.teachers(id) on delete cascade,
  exam_name text not null check (exam_name in ('PA 1', 'PA 2', 'PA 3', 'Half Yearly', 'Annual', 'Pre-Board')),
  exam_date date not null,
  time_label text,
  room text,
  class text not null,
  subject text,
  duty_type text not null default 'Invigilation' check (duty_type in ('Invigilation', 'Subject Expert', 'Relief Duty')),
  created_by text default public.rps_my_admin_id() references public.admins(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  priority text not null default 'Normal' check (priority in ('Normal', 'Important', 'Urgent')),
  created_by text default public.rps_my_admin_id() references public.admins(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.queries (
  id uuid primary key default gen_random_uuid(),
  teacher_id text not null references public.teachers(id) on delete cascade,
  message text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.query_replies (
  id uuid primary key default gen_random_uuid(),
  query_id uuid not null references public.queries(id) on delete cascade,
  from_role text not null default 'Admin' check (from_role in ('Admin', 'Teacher')),
  text text not null,
  created_at timestamptz not null default now()
);

-- ---------- 3. ADDITIVE COMPATIBILITY FIXES for tables made by an earlier version ----------
-- (add-only; existing rows and columns are left exactly as they are)
alter table public.teachers      add column if not exists auth_user_id uuid;
alter table public.admins        add column if not exists auth_user_id uuid;
alter table public.admins        add column if not exists teacher_id text;
alter table public.admins        add column if not exists role text not null default 'Coordinator';  -- very first demo version had no role column
alter table public.exam_duties   add column if not exists time_label text;
alter table public.exam_duties   add column if not exists exam_name text;
alter table public.exam_duties   add column if not exists room text;
alter table public.exam_duties   add column if not exists subject text;
alter table public.substitutions add column if not exists created_at timestamptz not null default now();
alter table public.queries       add column if not exists resolved boolean not null default false;
alter table public.queries       add column if not exists created_at timestamptz not null default now();
alter table public.notices       add column if not exists created_at timestamptz not null default now();

-- The first version of the portal required a subject on queries; the form no longer asks for one.
-- Dropping a NOT NULL rule loses no data.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'queries' and column_name = 'subject' and is_nullable = 'NO') then
    alter table public.queries alter column subject drop not null;
  end if;
  -- Fill the new time_label from the old start/end times where it is still empty (copies data, removes nothing).
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_duties' and column_name = 'start_time')
     and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_duties' and column_name = 'end_time') then
    update public.exam_duties
       set time_label = to_char(start_time, 'HH24:MI') || ' – ' || to_char(end_time, 'HH24:MI')
     where time_label is null and start_time is not null and end_time is not null;
  end if;
end $$;

create index if not exists rps_timetables_teacher_idx on public.timetables (teacher_id);
create index if not exists rps_subs_date_idx on public.substitutions (date);
create index if not exists rps_subs_absent_idx on public.substitutions (absent_teacher_id);
create index if not exists rps_subs_replacement_idx on public.substitutions (replacement_teacher_id);
create index if not exists rps_duties_teacher_date_idx on public.exam_duties (teacher_id, exam_date);
create index if not exists rps_queries_teacher_idx on public.queries (teacher_id);
create index if not exists rps_replies_query_idx on public.query_replies (query_id);

-- ---------- 4. SECURITY (row level security) ----------
-- Admins: everything. Teachers: only their own timetable, substitutions, duties and queries,
-- plus notices and the teacher name list. Not signed in: nothing.
alter table public.teachers enable row level security;
alter table public.admins enable row level security;
alter table public.timetables enable row level security;
alter table public.substitutions enable row level security;
alter table public.exam_duties enable row level security;
alter table public.notices enable row level security;
alter table public.queries enable row level security;
alter table public.query_replies enable row level security;

-- remove only policies made by earlier versions of this portal (policies hold no data)
drop policy if exists "Authenticated read teachers" on public.teachers;
drop policy if exists "Authenticated read timetables" on public.timetables;
drop policy if exists "Authenticated read substitutions" on public.substitutions;
drop policy if exists "Authenticated read exam_duties" on public.exam_duties;
drop policy if exists "Authenticated read notices" on public.notices;
drop policy if exists "Teacher reads own queries" on public.queries;
drop policy if exists "Teacher inserts own queries" on public.queries;
drop policy if exists "Read replies to own queries" on public.query_replies;
drop policy if exists "Admins manage teachers" on public.teachers;
drop policy if exists "Admins manage timetables" on public.timetables;
drop policy if exists "Admins manage substitutions" on public.substitutions;
drop policy if exists "Admins manage exam_duties" on public.exam_duties;
drop policy if exists "Admins manage notices" on public.notices;
drop policy if exists "Admins manage all queries" on public.queries;
drop policy if exists "Admins manage replies" on public.query_replies;

-- (re)create the current policies
drop policy if exists "teachers: read" on public.teachers;
create policy "teachers: read" on public.teachers for select to authenticated using (true);
drop policy if exists "teachers: admins write" on public.teachers;
create policy "teachers: admins write" on public.teachers for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

drop policy if exists "admins: read own" on public.admins;
create policy "admins: read own" on public.admins for select to authenticated
  using (auth_user_id = auth.uid());

drop policy if exists "timetables: read" on public.timetables;
create policy "timetables: read" on public.timetables for select to authenticated
  using (public.rps_is_admin() or teacher_id = public.rps_my_teacher_id());
drop policy if exists "timetables: admins write" on public.timetables;
create policy "timetables: admins write" on public.timetables for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

drop policy if exists "substitutions: read" on public.substitutions;
create policy "substitutions: read" on public.substitutions for select to authenticated
  using (public.rps_is_admin()
         or absent_teacher_id = public.rps_my_teacher_id()
         or replacement_teacher_id = public.rps_my_teacher_id());
drop policy if exists "substitutions: admins write" on public.substitutions;
create policy "substitutions: admins write" on public.substitutions for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

drop policy if exists "exam_duties: read" on public.exam_duties;
create policy "exam_duties: read" on public.exam_duties for select to authenticated
  using (public.rps_is_admin() or teacher_id = public.rps_my_teacher_id());
drop policy if exists "exam_duties: admins write" on public.exam_duties;
create policy "exam_duties: admins write" on public.exam_duties for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

drop policy if exists "notices: read" on public.notices;
create policy "notices: read" on public.notices for select to authenticated using (true);
drop policy if exists "notices: admins write" on public.notices;
create policy "notices: admins write" on public.notices for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

drop policy if exists "queries: read" on public.queries;
create policy "queries: read" on public.queries for select to authenticated
  using (public.rps_is_admin() or teacher_id = public.rps_my_teacher_id());
drop policy if exists "queries: teachers create own" on public.queries;
create policy "queries: teachers create own" on public.queries for insert to authenticated
  with check (teacher_id = public.rps_my_teacher_id() and resolved = false);
drop policy if exists "queries: admins change" on public.queries;
create policy "queries: admins change" on public.queries for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

drop policy if exists "query_replies: read" on public.query_replies;
create policy "query_replies: read" on public.query_replies for select to authenticated
  using (public.rps_is_admin()
         or exists (select 1 from public.queries q
                    where q.id = query_id and q.teacher_id = public.rps_my_teacher_id()));
drop policy if exists "query_replies: admins write" on public.query_replies;
create policy "query_replies: admins write" on public.query_replies for all to authenticated
  using (public.rps_is_admin()) with check (public.rps_is_admin());

-- ---------- 5. REALTIME (dashboards update live) ----------
do $$
declare t text;
begin
  foreach t in array array['substitutions', 'exam_duties', 'notices', 'queries', 'query_replies', 'timetables'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;
