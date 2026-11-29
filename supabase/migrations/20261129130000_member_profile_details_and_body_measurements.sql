-- Profile v2: body basics, goal tags, health flags, weekly sessions and phone live in one
-- optional JSON object (validated by the member API), and body tests get their own table.
alter table public.members
  add column profile_details jsonb not null default '{"schemaVersion":1}'::jsonb;

alter table public.members
  add constraint members_profile_details_v1_check check (
    pg_catalog.jsonb_typeof(profile_details) = 'object'
    and profile_details->>'schemaVersion' = '1'
    and pg_catalog.octet_length(profile_details::text) <= 8000
  );

create table public.member_body_measurements (
  id uuid primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  measured_on date not null,
  weight_kg numeric(5, 1) check (weight_kg between 20 and 300),
  body_fat_pct numeric(4, 1) check (body_fat_pct between 2 and 70),
  skeletal_muscle_kg numeric(5, 1) check (skeletal_muscle_kg between 5 and 120),
  waist_cm numeric(5, 1) check (waist_cm between 30 and 200),
  hip_cm numeric(5, 1) check (hip_cm between 40 and 200),
  thigh_cm numeric(5, 1) check (thigh_cm between 20 and 120),
  upper_arm_cm numeric(5, 1) check (upper_arm_cm between 10 and 80),
  chest_cm numeric(5, 1) check (chest_cm between 40 and 200),
  resting_hr integer check (resting_hr between 30 and 220),
  note text check (note is null or pg_catalog.char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint member_body_measurements_has_value check (
    coalesce(weight_kg, body_fat_pct, skeletal_muscle_kg, waist_cm, hip_cm, thigh_cm, upper_arm_cm, chest_cm, resting_hr) is not null
  )
);

create index member_body_measurements_member_date_idx
  on public.member_body_measurements (member_id, measured_on desc, created_at desc);

alter table public.member_body_measurements enable row level security;
revoke all on table public.member_body_measurements from public, anon, authenticated;
grant select, insert, delete on table public.member_body_measurements to service_role;
