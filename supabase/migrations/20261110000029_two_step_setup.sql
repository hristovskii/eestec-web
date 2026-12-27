-- M21b: backup codes for the 2-step login. Ten codes per super admin, only their hashes are kept, each works once.
-- A code opens the session it was typed in: that session then counts as 2-step, no other one does.
alter table public.mfa_backup_codes add column used_session uuid;

-- As in 0010, and a super admin also counts in the session a backup code opened.
create or replace function public.current_admin_role() returns public.admin_role
language sql stable security definer set search_path = '' as $$
  select case when public.account_deletion_pending((select auth.uid())) then null
    when r.role = 'super_admin' and coalesce((select auth.jwt())->>'aal','') <> 'aal2' and not exists (
      select 1 from public.mfa_backup_codes b
      where b.user_id = r.user_id and b.used_session::text = (select auth.jwt())->>'session_id'
    ) then null else r.role end
  from public.admin_roles r where r.user_id = (select auth.uid())
$$;

-- For the server only: it counts wrong codes and pauses, and it knows the session from the checked token.
create function public.mfa_state(p_user uuid, p_session uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'codes', count(*),
    'left', count(*) filter (where used_at is null),
    'opened_here', coalesce(bool_or(used_session = p_session), false))
  from public.mfa_backup_codes where user_id = p_user
$$;

-- New codes replace all old ones, used or not.
create function public.mfa_codes_replace(p_user uuid, p_hashes text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.mfa_backup_codes where user_id = p_user;
  insert into public.mfa_backup_codes (user_id, code_hash) select p_user, h from unnest(p_hashes) h;
$$;

-- Uses a code once, for one session. false: not a code of this person, or used before.
create function public.mfa_code_use(p_user uuid, p_hash text, p_session uuid, p_now timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_session is null then raise exception 'A session is required' using errcode = '22023'; end if;
  update public.mfa_backup_codes set used_at = p_now, used_session = p_session
    where user_id = p_user and code_hash = p_hash and used_at is null;
  return found;
end $$;

revoke execute on function public.mfa_state(uuid, uuid), public.mfa_codes_replace(uuid, text[]),
  public.mfa_code_use(uuid, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.mfa_state(uuid, uuid), public.mfa_codes_replace(uuid, text[]),
  public.mfa_code_use(uuid, text, uuid, timestamptz) to service_role;

-- As in 0025, and only while the session exists.
create or replace function public.my_session() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  sid text := (select auth.jwt()) ->> 'session_id';
begin
  if uid is null or public.account_deletion_pending(uid) then return null; end if;
  -- An access token outlives its session by up to an hour: after a new password the other browsers are out at once.
  if sid is not null and not exists (select 1 from auth.sessions s where s.id = sid::uuid and s.user_id = uid) then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'user_id', u.id,
      'email', u.email,
      'name', coalesce(p.full_name, nullif(r.display_name, ''), u.email),
      'username', coalesce(p.username, ''),
      'member_status', p.status,
      'member_since', coalesce(p.member_since, (p.created_at at time zone 'Europe/Skopje')::date),
      'admin_role', public.current_admin_role(),
      'managed_event_ids', coalesce((select jsonb_agg(m.event_id order by m.event_id)
        from public.event_managers m where m.user_id = u.id), '[]'::jsonb),
      'teams', coalesce((select jsonb_agg(t.name order by t.sort_order)
        from public.member_teams mt join public.teams t on t.id = mt.team_id where mt.profile_id = u.id), '[]'::jsonb))
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.admin_roles r on r.user_id = u.id
    where u.id = uid);
end $$;
