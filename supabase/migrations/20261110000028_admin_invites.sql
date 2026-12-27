-- M21d: inviting people to the admin. The server makes the Auth account and the link; these functions keep who has
-- which role. A super admin with a 2-step session calls them as themselves, so the database checks it again.

-- Gives a person a board role: `invited_by` is the caller. `p_name` is for someone without a member profile (a member
-- keeps the name on their profile). false: they already have a role.
create function public.admin_add_role(p_user uuid, p_role public.admin_role, p_name text, p_events uuid[],
  p_now timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.account_deletion_jobs where user_id = p_user) then
    raise exception 'This account is being deleted' using errcode = '23505';
  end if;
  insert into public.admin_roles (user_id, role, display_name, invited_by, invited_at)
    values (p_user, p_role,
      case when exists (select 1 from public.profiles where id = p_user) then null else nullif(trim(p_name), '') end,
      (select auth.uid()), p_now)
    on conflict (user_id) do nothing;
  if not found then return false; end if;
  if p_role = 'event_manager' then
    insert into public.event_managers (event_id, user_id)
      select e.id, p_user from public.events e where e.id = any (p_events)
      on conflict do nothing;
  end if;
  return true;
end $$;
revoke execute on function public.admin_add_role(uuid, public.admin_role, text, uuid[], timestamptz) from public, anon;
grant execute on function public.admin_add_role(uuid, public.admin_role, text, uuid[], timestamptz) to authenticated;

-- "Resend invite": dates the invite again. false: no role, not invited, or the person signed in already.
create function public.admin_mark_invited(p_user uuid, p_now timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.admin_roles r set invited_at = p_now
    where r.user_id = p_user and r.invited_at is not null
      and exists (select 1 from auth.users u where u.id = p_user and u.last_sign_in_at is null);
  return found;
end $$;
revoke execute on function public.admin_mark_invited(uuid, timestamptz) from public, anon;
grant execute on function public.admin_mark_invited(uuid, timestamptz) to authenticated;

-- As in 0025, and what belonged to the admin access goes too: the backup codes and a link that was not used yet (an
-- invite stops working). The server removes the authenticators, and the account of someone who never signed in.
create or replace function public.admin_remove_role(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from public.admin_roles where user_id = p_user;
  if not found then return false; end if;
  delete from public.event_managers where user_id = p_user;
  delete from public.mfa_backup_codes where user_id = p_user;
  delete from public.auth_links where user_id = p_user and kind = 'reset' and used_at is null;
  return true;
end $$;
