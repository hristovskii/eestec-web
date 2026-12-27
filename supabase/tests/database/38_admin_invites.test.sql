-- Inviting to the admin: only a super admin with 2-step, one role per person, and what goes when access is removed.
begin;
\ir ../helpers/isolate.inc
select plan(22);
insert into auth.users(id,aud,role,email,email_confirmed_at,last_sign_in_at) values
 ('b0000000-0000-0000-0000-000000000001','authenticated','authenticated','super@test.mk',now(),now()),
 ('b0000000-0000-0000-0000-000000000002','authenticated','authenticated','editor@test.mk',now(),now()),
 ('b0000000-0000-0000-0000-000000000003','authenticated','authenticated','new@test.mk',null,null),
 ('b0000000-0000-0000-0000-000000000004','authenticated','authenticated','member@test.mk',now(),now()),
 ('b0000000-0000-0000-0000-000000000005','authenticated','authenticated','leaving@test.mk',now(),now());
insert into public.admin_roles(user_id,role,display_name) values
 ('b0000000-0000-0000-0000-000000000001','super_admin','Super Test'),
 ('b0000000-0000-0000-0000-000000000002','editor','Editor Test');
insert into public.profiles(id,username,full_name,status) values
 ('b0000000-0000-0000-0000-000000000004','member-test','Member Test','active'),
 ('b0000000-0000-0000-0000-000000000005','leaving-test','Leaving Test','active');
insert into public.account_deletion_jobs(user_id, delete_published_memories) values ('b0000000-0000-0000-0000-000000000005', false);
create function pg_temp.act_as(p_user uuid, p_aal text) returns void language plpgsql as $$ begin
 reset role; perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',p_user,'aal',p_aal)::text, true); set local role authenticated;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

set local role anon;
select throws_ok($$select public.admin_add_role('b0000000-0000-0000-0000-000000000003','editor','New Test','{}',now())$$, '42501', null, 'a visitor cannot invite');
select pg_temp.act_as('b0000000-0000-0000-0000-000000000004','aal1');
select throws_ok($$select public.admin_add_role('b0000000-0000-0000-0000-000000000004','super_admin','Me','{}',now())$$, '42501', null, 'a member cannot give themselves a role');
select pg_temp.act_as('b0000000-0000-0000-0000-000000000002','aal2');
select throws_ok($$select public.admin_add_role('b0000000-0000-0000-0000-000000000003','editor','New Test','{}',now())$$, '42501', null, 'an editor cannot invite');
select throws_ok($$select public.admin_mark_invited('b0000000-0000-0000-0000-000000000003',now())$$, '42501', null, 'or send an invite again');
select pg_temp.act_as('b0000000-0000-0000-0000-000000000001','aal1');
select throws_ok($$select public.admin_add_role('b0000000-0000-0000-0000-000000000003','editor','New Test','{}',now())$$, '42501', null, 'nor can a super admin without 2-step');

select pg_temp.act_as('b0000000-0000-0000-0000-000000000001','aal2');
select is(public.admin_add_role('b0000000-0000-0000-0000-000000000003','editor',' New Test ','{}','2026-10-05T08:00:00Z'), true, 'a super admin gives a role');
select is(public.admin_add_role('b0000000-0000-0000-0000-000000000003','super_admin','New Test','{}',now()), false, 'a person has one role');
select is(public.admin_add_role('b0000000-0000-0000-0000-000000000004','event_manager','Other Name','{}',now()), true, 'a member gets it on their own account');
select throws_ok($$select public.admin_add_role('b0000000-0000-0000-0000-000000000005','editor','X','{}',now())$$, '23505', null, 'an account being deleted gets none');
select is((select e ->> 'status' from jsonb_array_elements(public.admin_accounts()) e where e ->> 'user_id' = 'b0000000-0000-0000-0000-000000000003'), 'invited', 'someone who never signed in is invited');
select is((select e ->> 'status' from jsonb_array_elements(public.admin_accounts()) e where e ->> 'user_id' = 'b0000000-0000-0000-0000-000000000004'), 'active', 'a member who signs in already is not');
select is((select e ->> 'name' from jsonb_array_elements(public.admin_accounts()) e where e ->> 'user_id' = 'b0000000-0000-0000-0000-000000000004'), 'Member Test', 'and keeps the name of their profile');
select is(public.admin_mark_invited('b0000000-0000-0000-0000-000000000003','2026-10-07T08:00:00Z'), true, 'an invite can be sent again');
select is(public.admin_mark_invited('b0000000-0000-0000-0000-000000000004',now()), false, 'not to someone who signed in');
select is(public.admin_mark_invited('b0000000-0000-0000-0000-000000000099',now()), false, 'or to nobody');
reset role;
select is((select display_name || '/' || role::text from public.admin_roles where user_id = 'b0000000-0000-0000-0000-000000000003'), 'New Test/editor', 'the name is kept, the role is the first one');
select is((select invited_by from public.admin_roles where user_id = 'b0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000001'::uuid, 'with who invited');
select is((select invited_at from public.admin_roles where user_id = 'b0000000-0000-0000-0000-000000000003'), '2026-10-07T08:00:00Z'::timestamptz, 'and when last');

-- Removing access.
insert into public.mfa_backup_codes(user_id, code_hash) values ('b0000000-0000-0000-0000-000000000003','x');
insert into public.auth_links(user_id, kind, token_hash, expires_at) values ('b0000000-0000-0000-0000-000000000003','reset','invite',now()+interval '7 days');
select pg_temp.act_as('b0000000-0000-0000-0000-000000000001','aal2');
select is(public.admin_remove_role('b0000000-0000-0000-0000-000000000003'), true, 'access is removed');
select is(public.admin_remove_role('b0000000-0000-0000-0000-000000000003'), false, 'once');
reset role;
select is((select count(*)::integer from public.mfa_backup_codes where user_id = 'b0000000-0000-0000-0000-000000000003'), 0, 'with the backup codes');
select is((select count(*)::integer from public.auth_links where user_id = 'b0000000-0000-0000-0000-000000000003'), 0, 'and the invite link');
select * from finish();
rollback;
