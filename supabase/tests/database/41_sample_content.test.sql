-- The sample content screen: who may use it, what can be kept, and what is named as a blocker.
begin;
\ir ../helpers/isolate.inc
select plan(20);
insert into auth.users(id,aud,role,email,raw_app_meta_data) values
 ('e0000000-0000-0000-0000-000000000001','authenticated','authenticated','editor@test.mk','{}'),
 ('e0000000-0000-0000-0000-000000000002','authenticated','authenticated','super@test.mk','{}');
insert into public.admin_roles(user_id,role) values ('e0000000-0000-0000-0000-000000000001','editor'),('e0000000-0000-0000-0000-000000000002','super_admin');
create function pg_temp.act_as(p_uid uuid,p_aal text default 'aal1') returns void language plpgsql as $$ begin
 reset role; perform set_config('request.jwt.claims',json_build_object('sub',p_uid,'role','authenticated','aal',p_aal)::text,true); set local role authenticated;
end $$;
grant execute on all functions in schema pg_temp to anon,authenticated,service_role;

set local role anon;
select is(public.has_sample_data(),false,'a visitor''s page can ask whether anything is sample: no');
reset role;
insert into public.site_settings(key,value,is_sample) values ('siteName','"EESTEC"',true),('legal','{"bankName":"[Bank name]"}',true),('privacy','{"isPlaceholder":true}',true);
insert into public.page_content(page,content,is_sample) values ('contact','{"title":"Sample"}',true);
insert into public.contact_subjects(id,name,team_label,route_note,shortcut_label,is_sample) values ('e1000000-0000-0000-0000-000000000001','{"mk":"Subject"}','{"mk":"Team"}','{"mk":""}','{"mk":""}',true);
insert into public.event_types(id,name,is_sample) values ('e2000000-0000-0000-0000-000000000001','{"mk":"Type A"}',true),('e2000000-0000-0000-0000-000000000002','{"mk":"Type B"}',true);
insert into public.media(id,bucket,kind,file_name,sample_caption,is_sample) values ('e3000000-0000-0000-0000-000000000001','public-media','image','sample.jpg','Photo',true);
insert into public.events(id,slug,title,short_description,scope,type_id,starts_at,ends_at,location,city,country,description,requirements,seo_title,seo_description,status,cover_media_id,is_sample)
values ('e4000000-0000-0000-0000-000000000001','real-event','{"mk":"Real event"}','{"mk":"Short"}','local','e2000000-0000-0000-0000-000000000001',now(),now()+interval '1 day','{"mk":"Here"}','{"mk":"City"}','{"mk":"MK"}','{"mk":""}','{"mk":""}','{"mk":""}','{"mk":""}','draft','e3000000-0000-0000-0000-000000000001',false);

set local role anon;
select is(public.has_sample_data(),true,'and yes while anything is');
select throws_ok($$select public.sample_content_report()$$,'42501',null,'a visitor cannot read the report');
select throws_ok($$select public.keep_sample_content('event_types')$$,'42501',null,'a visitor cannot keep anything');
select throws_ok($$select public.sample_conflicts()$$,'42501',null,'the list of blockers is not public');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
select throws_ok($$select public.sample_content_report()$$,'42501',null,'an editor cannot read the report');
select throws_ok($$select public.keep_sample_content('event_types')$$,'42501',null,'an editor cannot keep anything');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select throws_ok($$select public.sample_content_report()$$,'42501',null,'a super admin without 2-step cannot read the report');

select pg_temp.act_as('e0000000-0000-0000-0000-000000000002','aal2');
select is(public.sample_content_report()->'check','[
 {"area":"site_settings","key":"legal","count":1,"placeholder":true},{"area":"site_settings","key":"privacy","count":1,"placeholder":true},
 {"area":"site_settings","key":"siteName","count":1,"placeholder":false},{"area":"page_content","key":"contact","count":1,"placeholder":false},
 {"area":"event_types","key":null,"count":2,"placeholder":false}]'::jsonb,'what the board has to check');
select is(public.sample_content_report()->'remove','[{"area":"media","count":1}]'::jsonb,'what the purge deletes');
select ok(public.sample_content_report()->'blocked' @> '[{"from":"events","to":"media","items":["Real event"]},{"from":"events","to":"event_types","items":["Real event"]}]','the real event that needs sample rows is named');
select is(public.keep_sample_content('site_settings','legal'),'placeholder','bracketed legal numbers cannot be kept');
select is(public.keep_sample_content('site_settings','privacy'),'placeholder','nor the placeholder privacy policy');
select throws_ok($$select public.keep_sample_content('media')$$,'22023',null,'made-up photos cannot be kept');
select throws_ok($$select public.keep_sample_content('profiles')$$,'22023',null,'nor made-up people');
select is(public.keep_sample_content('event_types'),'kept','a list is kept as a whole');
select is(public.keep_sample_content('event_types'),'nothing','the second time there is nothing left');
select is((select count(*)::integer from public.event_types where is_sample),0,'its rows are real now');
select public.keep_sample_content('page_content','contact');
select is((select is_sample from public.contact_subjects),false,'the contact subjects follow their page');
reset role;
update public.events set cover_media_id = null;
update public.site_settings set value = '{"bankName":"Bank"}', is_sample = false where key = 'legal';
update public.site_settings set value = '{"isPlaceholder":false}', is_sample = false where key = 'privacy';
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002','aal2');
select public.keep_sample_content('site_settings','siteName');
select is(public.purge_sample_data()->>'status','purged','and then the purge goes through');
select * from finish(); rollback;
