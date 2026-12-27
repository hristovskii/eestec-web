-- Takes the seeded local database through the launch: confirm every setting, page and list, replace what cannot stay,
-- purge. For scripts/smoke-purged.sh; `pnpm db:reset` brings the sample content back.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at) values ('f0000000-0000-0000-0000-000000000001','authenticated','authenticated','purge@example.invalid',now());
insert into public.admin_roles(user_id,role) values ('f0000000-0000-0000-0000-000000000001','super_admin');
-- By hand what the board does on its screens: the real legal data, the policy, its own photos.
update public.site_settings set value = replace(replace(value::text,'"[','"'),']"','"')::jsonb, is_sample = false where key = 'legal';
update public.site_settings set value = value || '{"isPlaceholder":false,"body":{"mk":"<p>Test policy</p>","en":"<p>Test policy</p>"}}',
  is_sample = false where key = 'privacy';
update public.page_content p set content = (select regexp_replace(p.content::text,string_agg(m.id::text,'|'),
  (select r.id::text from public.media r where not r.is_sample order by r.id limit 1),'g')::jsonb from public.media m where m.is_sample);
update public.seo_pages set share_media_id = null;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}',true);
set local role authenticated;
select count(public.keep_sample_content('site_settings',key)) from public.site_settings;
select count(public.keep_sample_content('page_content',page)) from public.page_content;
select count(public.keep_sample_content(name)) from unnest(array['committees','event_types','event_topics','idea_types','sponsor_tiers','board_roles',
  'teams','badges','social_links','seo_pages']) name;
create temp table purge_result on commit drop as select public.purge_sample_data() as result;
do $$ begin
  if (select result->>'status' from purge_result) <> 'purged' then raise exception 'The purge was refused: %', (select result from purge_result); end if;
end $$;
commit;
