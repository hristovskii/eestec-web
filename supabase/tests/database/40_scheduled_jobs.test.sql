-- The hourly clean-up: only what is old, unused or expired goes; everything else stays.
begin;
\ir ../helpers/isolate.inc
select plan(31);
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at) values
 ('d0000000-0000-0000-0000-000000000001','authenticated','authenticated','member@test.mk',now(),now() - interval '90 days'),
 ('d0000000-0000-0000-0000-000000000002','authenticated','authenticated','never@test.mk',null,now() - interval '31 days'),
 ('d0000000-0000-0000-0000-000000000003','authenticated','authenticated','recent@test.mk',null,now() - interval '29 days'),
 ('d0000000-0000-0000-0000-000000000004','authenticated','authenticated','again@test.mk',null,now() - interval '60 days'),
 ('d0000000-0000-0000-0000-000000000005','authenticated','authenticated','invited@test.mk',null,now() - interval '60 days');
insert into public.profiles(id,username,full_name,status) values
 ('d0000000-0000-0000-0000-000000000001','jobs-member','Member','active'),
 ('d0000000-0000-0000-0000-000000000002','jobs-never','Never','pending'),
 ('d0000000-0000-0000-0000-000000000003','jobs-recent','Recent','pending'),
 ('d0000000-0000-0000-0000-000000000004','jobs-again','Again','pending'),
 ('d0000000-0000-0000-0000-000000000005','jobs-invited','Invited','pending');
insert into public.admin_roles(user_id,role) values ('d0000000-0000-0000-0000-000000000005','editor');
insert into public.member_accounts(profile_id,cv_path,cv_opt_in,cv_consent_at,data_consent_at) values
 ('d0000000-0000-0000-0000-000000000001','cv/used.pdf',true,now(),now());
insert into public.auth_links(user_id,kind,token_hash,expires_at,used_at) values
 ('d0000000-0000-0000-0000-000000000001','reset','old-expired',now() - interval '2 days',null),
 ('d0000000-0000-0000-0000-000000000001','reset','old-used',now() + interval '1 day',now() - interval '2 days'),
 ('d0000000-0000-0000-0000-000000000001','reset','just-expired',now() - interval '1 hour',null),
 ('d0000000-0000-0000-0000-000000000004','confirm','still-open',now() + interval '3 hours',null);
insert into public.login_lockouts(email_key,locked_until,updated_at) values
 ('old@test.mk',now() - interval '2 days',now() - interval '2 days'),('new@test.mk',now() + interval '10 minutes',now());
insert into public.submission_log(device_hash,created_at) values
 (repeat('a',64),now() - interval '61 minutes'),(repeat('b',64),now() - interval '59 minutes');
insert into public.site_settings(key,value) values ('retentionMonths','6');
insert into public.contact_messages(reference,name,email,subject,routed_to,message,locale,created_at) values
 ('MSG-1','Old','old@test.mk','S','b@test.mk','Text','en',now() - interval '7 months'),
 ('MSG-2','New','new@test.mk','S','b@test.mk','Text','en',now() - interval '5 months');
insert into public.idea_types(id,name) values ('d1000000-0000-0000-0000-000000000001','{"mk":"Т"}');
insert into public.ideas(reference,type_id,title,description,name,email,locale,created_at) values
 ('IDE-1','d1000000-0000-0000-0000-000000000001','T','D','Old','old@test.mk','en',now() - interval '7 months');
insert into public.feedback(reference,event_title,impression,name,email,locale,created_at) values
 ('FBK-1','E','I','Old','old@test.mk','en',now() - interval '7 months');

insert into public.media(id,bucket,path,kind,file_name,status,created_at) values
 ('d2000000-0000-0000-0000-000000000001','public-media','lib/used.jpg','image','u.jpg','ready',now() - interval '9 days'),
 ('d2000000-0000-0000-0000-000000000002','public-media','lib/abandoned.jpg','image','a.jpg','pending',now() - interval '9 days'),
 ('d2000000-0000-0000-0000-000000000003','public-media','lib/arriving.jpg','image','n.jpg','pending',now()),
 ('d2000000-0000-0000-0000-000000000004','memory-photos','mem/draft.jpg','image','d.jpg','ready',now() - interval '9 days'),
 ('d2000000-0000-0000-0000-000000000005','memory-photos','mem/loose.jpg','image','l.jpg','ready',now() - interval '9 days'),
 ('d2000000-0000-0000-0000-000000000006','memory-photos','mem/writing.jpg','image','w.jpg','ready',now() - interval '3 days'),
 ('d2000000-0000-0000-0000-000000000007','avatars','av/never.jpg','image','n.jpg','ready',now() - interval '31 days');
update public.profiles set photo_media_id = 'd2000000-0000-0000-0000-000000000007' where username = 'jobs-never';
insert into public.memories(id,author_id,status,title,body) values
 ('d3000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','draft','Draft','Body');
insert into public.memory_photos(memory_id,media_id,alt) values
 ('d3000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000004','x');
insert into storage.objects(bucket_id,name,created_at) values
 ('public-media','lib/used.jpg',now() - interval '9 days'),('public-media','lib/abandoned.jpg',now() - interval '9 days'),
 ('memory-photos','mem/draft.jpg',now() - interval '9 days'),('memory-photos','mem/loose.jpg',now() - interval '9 days'),
 ('memory-photos','mem/writing.jpg',now() - interval '3 days'),('avatars','av/never.jpg',now() - interval '31 days'),
 ('cvs','cv/used.pdf',now() - interval '9 days'),('cvs','cv/loose.pdf',now() - interval '9 days'),
 ('submissions','sub/loose.pdf',now() - interval '9 days'),('application-files','app/open-form.pdf',now() - interval '2 hours');

select lives_ok($$select public.cleanup_rows()$$,'the clean-up runs');
select results_eq($$select token_hash from public.auth_links order by 1$$,array['just-expired','still-open'],'links stay a day after their use or end');
select results_eq($$select email_key from public.login_lockouts$$,array['new@test.mk'],'a finished pause is forgotten, a running one is not');
select results_eq($$select left(device_hash,1) from public.submission_log$$,array['b'],'device keys live one hour (D28)');
select is((select email from public.contact_messages where reference = 'MSG-1'),null,'an address older than the chosen months goes');
select is((select name from public.contact_messages where reference = 'MSG-1'),'Old','the message itself stays');
select is((select email from public.contact_messages where reference = 'MSG-2'),'new@test.mk','a newer one stays');
select is((select email from public.ideas where reference = 'IDE-1'),null,'ideas too');
select is((select email from public.feedback where reference = 'FBK-1'),null,'and feedback');
select results_eq($$select email::text from auth.users where id::text like 'd0000000%' order by 1$$,
 array['again@test.mk','invited@test.mk','member@test.mk','recent@test.mk'],
 'an unconfirmed registration goes after 30 days, not while its link is open, and never a board invite');
select is((select count(*)::integer from public.profiles where username = 'jobs-never'),0,'with its profile');
select results_eq($$select path from public.media where status = 'pending'$$,array['lib/arriving.jpg'],'an abandoned upload is forgotten');
select results_eq($$select path from public.storage_cleanup_queue order by 1$$,
 array['av/never.jpg','cv/loose.pdf','lib/abandoned.jpg','mem/loose.jpg','sub/loose.pdf'],'only files nothing uses are queued');
select lives_ok($$select public.cleanup_rows()$$,'running it again');
select is((select count(*)::integer from public.storage_cleanup_queue),5,'queues nothing twice');
select is(public.storage_file_used('some-new-bucket','x'),true,'a bucket the job does not know is left alone');

-- The queue, as the site empties it.
insert into public.storage_cleanup_queue(bucket,path,reason) values ('cvs','cv/used.pdf','queued by mistake');
set local role service_role;
select results_eq($$select path from public.cleanup_files_take(100) order by 1$$,
 array['av/never.jpg','cv/loose.pdf','lib/abandoned.jpg','sub/loose.pdf'],'a Memory photo waits a day');
reset role;
select is((select count(*)::integer from public.storage_cleanup_queue where path = 'cv/used.pdf'),0,'a file that is used leaves the queue');
select is((select count(*)::integer from public.media where path = 'av/never.jpg'),0,'the row of a photo goes before its file');
update public.storage_cleanup_queue set created_at = now() - interval '2 days';
update public.memories set cover_media_id = 'd2000000-0000-0000-0000-000000000005' where id = 'd3000000-0000-0000-0000-000000000001';
set local role service_role;
select is((select count(*)::integer from public.cleanup_files_take(100) where path like 'mem/%'),0,'a photo that was put back is not taken');
select is((select count(*)::integer from public.cleanup_files_take(1)),1,'the limit holds');
select is(public.cleanup_files_done('cvs',array['cv/loose.pdf']),0,'a file that is still there is not done');
reset role;
set local storage.allow_delete_query = 'true';
delete from storage.objects where name = 'cv/loose.pdf';
set local role service_role;
select is(public.cleanup_files_done('cvs',array['cv/loose.pdf','cv/other.pdf']),1,'a removed one is');
reset role;
select is((select count(*)::integer from public.storage_cleanup_queue where path = 'cv/loose.pdf'),0,'and leaves the queue');

-- Nobody but the server.
select is((select count(*)::integer from pg_proc p, lateral aclexplode(p.proacl) a
  where p.pronamespace = 'public'::regnamespace and a.grantee in ('anon'::regrole,'authenticated'::regrole)
    and p.proname in ('cleanup_rows','cleanup_files_take','cleanup_files_done','call_site_jobs','storage_file_used','member_photo_used')),
 0,'the public roles cannot run any of it');

-- The timer.
select results_eq($$select jobname::text from cron.job where active order by 1$$,array['clean rows','site jobs','trim job history'],'three jobs are planned');
delete from vault.secrets where name in ('site_url','jobs_secret');
select lives_ok($$select public.call_site_jobs()$$,'without the secrets');
select is((select count(*)::integer from net.http_request_queue),0,'the site is not called');
select vault.create_secret('https://site.test/','site_url');
select vault.create_secret('a-test-secret','jobs_secret');
select lives_ok($$select public.call_site_jobs()$$,'with them');
select is((select url from net.http_request_queue),'https://site.test/api/jobs','it is called at its one address');
select is((select headers->>'Authorization' from net.http_request_queue),'Bearer a-test-secret','with the secret');
select * from finish();
rollback;
