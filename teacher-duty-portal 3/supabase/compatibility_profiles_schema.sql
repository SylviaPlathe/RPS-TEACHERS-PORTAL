-- RPS Teachers Portal: additive compatibility layer for the EXISTING profiles-based database.
-- Run this in Supabase SQL Editor BEFORE deploying the corrected frontend.
-- Does not drop tables or delete rows. Existing RLS policies are retained.
begin;

alter table public.profiles add column if not exists department text;

-- Fields used by the current portal UI but absent from the existing school schema.
alter table public.exam_duties add column if not exists class_name text;
alter table public.exam_duties add column if not exists subject text;
alter table public.exam_duties add column if not exists duty_type text default 'Invigilation';

alter table public.notices add column if not exists title text;
alter table public.notices add column if not exists priority text default 'Normal';
update public.notices
set title = coalesce(title, body),
    priority = coalesce(priority, case when is_important then 'Important' else 'Normal' end)
where title is null or priority is null;
alter table public.notices alter column title set not null;
alter table public.notices alter column priority set default 'Normal';
alter table public.notices alter column priority set not null;

-- One teacher can have only one entry per day/period. Existing timetable is currently empty;
-- this index also prevents accidental duplicate slots in future.
create unique index if not exists timetable_entries_teacher_day_period_uidx
on public.timetable_entries (teacher_id, day_of_week, period);

-- Login IDs are used to resolve a profile after authentication.
create unique index if not exists profiles_teacher_id_uidx
on public.profiles (teacher_id) where teacher_id is not null;

commit;

-- Verification (read-only)
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema='public'
  and table_name in ('profiles','timetable_entries','substitutions','exam_duties','notices','queries')
order by table_name, ordinal_position;
