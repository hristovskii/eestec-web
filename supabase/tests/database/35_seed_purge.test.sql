-- Runs against the actual generated seed; all mutations are rolled back.
begin;
select plan(17);
select is((select count(*)::integer from public.events),23,'seed contains the 23 fixture events');
select is((select count(*)::integer from public.committees),35,'seed contains the 35 fixture committees');
select is((select count(*)::integer from public.sponsors),20,'seed contains the 20 fixture sponsors');
select is((select count(*)::integer from public.contact_messages),7,'seed contains the 7 fixture messages');
select is((select count(*)::integer from public.applications),193,'seed contains the base application batches');
select is((select count(*)::integer from auth.users where raw_app_meta_data->>'is_sample' = 'true' and email not like 'sample+%@example.invalid'),0,'no sample account has a real-looking e-mail address');
create function pg_temp.sample_count() returns integer language plpgsql security definer set search_path = '' as $$
declare r record; total integer := 0; n integer;
begin
  for r in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'is_sample' loop
    execute format('select count(*) from public.%I where is_sample',r.table_name) into n;
    total := total + n;
  end loop;
  return total;
end $$;
grant execute on all functions in schema pg_temp to authenticated;
select set_config('request.jwt.claims', json_build_object('sub',(select user_id from public.admin_roles where role = 'super_admin' limit 1),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select is(public.purge_sample_data()->'blocked'->0,'{"from":"site_settings","to":"unconfirmed","items":["branding","contact","events","footerTagline","legal","notifications","privacy","retentionMonths","siteName","weeklyMeeting"]}'::jsonb,'the untouched seed cannot be purged: the site needs its settings');
select is(public.keep_sample_content('site_settings',key),case when key in ('legal','privacy') then 'placeholder' else 'kept' end,'setting: ' || key)
  from public.site_settings where key in ('legal','privacy','siteName') order by key;
select public.keep_sample_content('site_settings',key) from public.site_settings;
reset role;
-- The board fills in what cannot be kept and replaces the sample photos; here that is done by hand.
update public.site_settings set value = replace(replace(value::text,'"[','"'),']"','"')::jsonb, is_sample = false where key = 'legal';
update public.site_settings set value = value || '{"isPlaceholder":false}', is_sample = false where key = 'privacy';
set local role authenticated;
select public.keep_sample_content('page_content',page) from public.page_content;
select public.keep_sample_content(name) from unnest(array['committees','event_types','event_topics','idea_types','sponsor_tiers','board_roles','teams','badges','social_links','seo_pages']) name;
select ok(public.purge_sample_data()->'blocked' @> '[{"from":"page_content","to":"media","items":["home"]}]','a kept page still shows a sample photo: named, and nothing is deleted');
select is((select count(*)::integer from public.events),23,'a refused purge deletes nothing');
reset role;
update public.page_content p set content = coalesce((select regexp_replace(p.content::text,string_agg(m.id::text,'|'),'00000000-0000-4000-8000-000000000000','g')::jsonb
  from public.media m where m.is_sample),p.content);
update public.seo_pages set share_media_id = null;
set local role authenticated;
select is(public.purge_sample_data(),'{"status":"purged"}'::jsonb,'the seed can be purged once everything is confirmed');
reset role;
-- As the owner: the admin of this test was a sample account, so its rights went with the purge.
select is((select count(*)::integer from public.page_content) * 100 + (select count(*)::integer from public.site_settings) + (select count(*)::integer from public.committees),645,'the pages, settings and kept lists survive');
reset role;
select is(pg_temp.sample_count(),0,'purge leaves no flagged sample rows');
select is((select count(*)::integer from public.media where not is_sample and public_path like '/brand/%'),3,'shipped brand media survive');
select is((select count(*)::integer from auth.users where raw_app_meta_data->>'is_sample' = 'true'),0,'sample Auth users are purged');
select * from finish(); rollback;
