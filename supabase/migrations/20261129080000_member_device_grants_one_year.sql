-- A coach's own phone stays authorized for a year instead of 30 days.
create or replace function public.member_redeem_device_grant(p_enrollment_hash text, p_device_hash text)
returns timestamptz
language sql
security invoker
set search_path = ''
as $$
  with claimed as (
    delete from public.member_device_grants
    where token_hash = p_enrollment_hash and kind = 'enrollment' and expires_at > now()
    returning token_hash
  ), issued as (
    insert into public.member_device_grants (token_hash, kind, expires_at)
    select p_device_hash, 'device', now() + interval '1 year'
    from claimed
    on conflict (token_hash) do nothing
    returning expires_at
  )
  select coalesce(
    (select expires_at from issued),
    (select expires_at from public.member_device_grants
     where token_hash = p_device_hash and kind = 'device' and expires_at > now())
  );
$$;

revoke execute on function public.member_redeem_device_grant(text, text) from public, anon, authenticated;
grant execute on function public.member_redeem_device_grant(text, text) to service_role;

-- Devices already authorized keep working for a year from when they were authorized.
update public.member_device_grants
set expires_at = created_at + interval '1 year'
where kind = 'device' and expires_at > now();
