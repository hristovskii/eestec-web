-- Scheduled jobs (M22c, D49): the database's own timer (pg_cron) cleans the rows itself. Files can only be removed
-- through Storage's API and accounts through Auth's, so for those it calls one protected address of the site (pg_net).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ───────────── Which files are still used ─────────────
-- Photos of Memories and profiles are not in the media library: unused means nothing points at them any more.
create function public.member_photo_used(p_media uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memories a where a.cover_media_id = p_media)
    or exists (select 1 from public.memory_photos p where p.media_id = p_media)
    or exists (select 1 from public.memory_revisions r where nullif(r.content#>>'{cover,fileId}','')::uuid = p_media)
    or exists (select 1 from public.memory_revision_photos p where p.media_id = p_media)
    or exists (select 1 from public.profiles p where p.photo_media_id = p_media)
    or exists (select 1 from public.events e where p_media in (e.cover_media_id, e.info_pack_id, e.seo_share_media_id))
    or exists (select 1 from public.event_gallery g where g.media_id = p_media)
$$;

create or replace function public.memory_queue_unused_media(p_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  insert into public.storage_cleanup_queue(bucket,path,reason)
  select m.bucket,m.path,'unused Memory photo' from public.media m
  where m.id = any(p_ids) and m.bucket = 'memory-photos' and m.path is not null
    and not public.member_photo_used(m.id)
    and not exists (select 1 from public.storage_cleanup_queue q where q.bucket = m.bucket and q.path = m.path)
$$;

-- An unknown bucket counts as used: the job never removes a file it does not understand.
create function public.storage_file_used(p_bucket text, p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_bucket = 'cvs' then exists (select 1 from public.member_accounts where cv_path = p_path)
    when p_bucket = 'submissions' then exists (select 1 from public.submission_files where path = p_path)
    when p_bucket = 'application-files' then exists (select 1 from public.application_files where path = p_path)
    when p_bucket in ('public-media', 'documents') then
      exists (select 1 from public.media where bucket = p_bucket and path = p_path)
    when p_bucket in ('avatars', 'memory-photos') then
      exists (select 1 from public.media m where m.bucket = p_bucket and m.path = p_path and public.member_photo_used(m.id))
    else true
  end
$$;

-- ───────────── Rows (every hour) ─────────────
create function public.cleanup_rows(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare months integer; person record;
begin
  delete from public.auth_links where coalesce(used_at, expires_at) < p_now - interval '1 day';
  delete from public.login_lockouts
    where updated_at < p_now - interval '1 day' and (locked_until is null or locked_until < p_now);
  delete from public.submission_log where created_at <= p_now - interval '1 hour'; -- D28

  -- D17: the addresses sent with contact messages, ideas and feedback go after the months chosen in Settings.
  select coalesce((select (value #>> '{}')::integer from public.site_settings where key = 'retentionMonths'), 12) into months;
  update public.contact_messages set email = null
    where email is not null and created_at < p_now - make_interval(months => months);
  update public.ideas set email = null where email is not null and created_at < p_now - make_interval(months => months);
  update public.feedback set email = null where email is not null and created_at < p_now - make_interval(months => months);

  -- Registrations whose address was never confirmed (30 days, no link still open). Not the account-deletion job: that
  -- one also deletes what was sent with the same address, and nobody proved that this address is theirs.
  for person in
    select u.id from auth.users u join public.profiles p on p.id = u.id
    where u.email_confirmed_at is null and p.status = 'pending' and u.created_at < p_now - interval '30 days'
      and not exists (select 1 from public.admin_roles r where r.user_id = u.id)
      and not exists (select 1 from public.auth_links l where l.user_id = u.id and l.used_at is null and l.expires_at > p_now)
    for update of u
  loop
    delete from auth.users where id = person.id;
  end loop;

  -- An upload to the media library that was started and never finished.
  delete from public.media where status = 'pending' and created_at < p_now - interval '1 day';

  -- Files nothing refers to. The grace covers forms that are still open: a file is sent before the form that uses it,
  -- and a member can write a Memory for days.
  insert into public.storage_cleanup_queue (bucket, path, reason, created_at)
    select o.bucket_id, o.name, 'not used by anything', p_now from storage.objects o
    where o.created_at < p_now - case when o.bucket_id = 'memory-photos' then interval '7 days' else interval '1 day' end
      and not public.storage_file_used(o.bucket_id, o.name)
      and not exists (select 1 from public.storage_cleanup_queue q where q.bucket = o.bucket_id and q.path = o.name);
end $$;

-- ───────────── Files (the site asks, removes them through Storage, and reports back) ─────────────
-- A file that is used again leaves the queue. The library row of a photo goes first, so nothing can start using the
-- photo between here and its removal. Memory photos wait a day: the editor may still hold one that was just taken out.
create function public.cleanup_files_take(p_limit integer) returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.storage_cleanup_queue q where public.storage_file_used(q.bucket, q.path);
  return query
    with due as (
      select distinct q.bucket, q.path from public.storage_cleanup_queue q
      where q.bucket <> 'memory-photos' or q.created_at < now() - interval '1 day'
      limit p_limit
    ), rows_gone as (
      delete from public.media m using due d where m.bucket = d.bucket and m.path = d.path
    )
    select d.bucket, d.path from due d;
end $$;
revoke execute on function public.cleanup_files_take(integer) from public, anon, authenticated;
grant execute on function public.cleanup_files_take(integer) to service_role;

-- What Storage really removed leaves the queue; the rest is tried again next hour.
create function public.cleanup_files_done(p_bucket text, p_paths text[]) returns integer
language sql security definer set search_path = '' as $$
  with gone as (
    delete from public.storage_cleanup_queue q
      where q.bucket = p_bucket and q.path = any (p_paths)
        and not exists (select 1 from storage.objects o where o.bucket_id = q.bucket and o.name = q.path)
      returning q.path
  ) select count(distinct path)::integer from gone
$$;
revoke execute on function public.cleanup_files_done(text, text[]) from public, anon, authenticated;
grant execute on function public.cleanup_files_done(text, text[]) to service_role;

-- ───────────── The timer ─────────────
-- The site's address and the shared secret are in Vault, made by hand once per project (docs/HANDOFF.md). Without them
-- (a developer's machine, CI) nothing is called.
create function public.call_site_jobs() returns void
language plpgsql security definer set search_path = '' as $$
declare site text; secret text;
begin
  select decrypted_secret into site from vault.decrypted_secrets where name = 'site_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'jobs_secret';
  if site is null or secret is null then return; end if;
  perform net.http_post(
    url := rtrim(site, '/') || '/api/jobs',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 60000
  );
end $$;

-- cron keeps the result of every run until somebody deletes it.
select cron.schedule('clean rows', '7 * * * *', 'select public.cleanup_rows()');
select cron.schedule('site jobs', '17 * * * *', 'select public.call_site_jobs()');
select cron.schedule('trim job history', '40 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);
