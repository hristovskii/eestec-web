-- Backup codes: for the server only, once each, and they open one session of one super admin.
begin;
\ir ../helpers/isolate.inc
select plan(25);
insert into auth.users(id,aud,role,email,email_confirmed_at) values
 ('c0000000-0000-0000-0000-000000000001','authenticated','authenticated','super@test.mk',now()),
 ('c0000000-0000-0000-0000-000000000002','authenticated','authenticated','other@test.mk',now()),
 ('c0000000-0000-0000-0000-000000000003','authenticated','authenticated','member@test.mk',now());
insert into public.admin_roles(user_id,role,display_name) values
 ('c0000000-0000-0000-0000-000000000001','super_admin','Super Test'),
 ('c0000000-0000-0000-0000-000000000002','super_admin','Other Test');
create function pg_temp.act_as(p_user uuid, p_session text) returns void language plpgsql as $$ begin
 reset role; perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',p_user,'aal','aal1','session_id',p_session)::text, true); set local role authenticated;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

select pg_temp.act_as('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001');
select throws_ok($$select public.mfa_state('c0000000-0000-0000-0000-000000000001',null)$$, '42501', null, 'a person cannot read their codes'' state');
select throws_ok($$select public.mfa_codes_replace('c0000000-0000-0000-0000-000000000001',array['mine'])$$, '42501', null, 'or give themselves codes');
select throws_ok($$select public.mfa_code_use('c0000000-0000-0000-0000-000000000001','a','d0000000-0000-0000-0000-000000000001',now())$$, '42501', null, 'or use one without the server');
select throws_ok($$select * from public.mfa_backup_codes$$, '42501', null, 'and the table stays closed');
select is(public.current_admin_role(), null, 'a super admin without 2-step has no role');

reset role; set local role service_role;
select is(public.mfa_state('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001'), '{"codes":0,"left":0,"opened_here":false}'::jsonb, 'no codes yet');
select lives_ok($$select public.mfa_codes_replace('c0000000-0000-0000-0000-000000000001',array['a','b','c'])$$, 'the server stores codes');
select lives_ok($$select public.mfa_codes_replace('c0000000-0000-0000-0000-000000000002',array['z'])$$, 'for each person');
select is(public.mfa_code_use('c0000000-0000-0000-0000-000000000001','z','d0000000-0000-0000-0000-000000000001',now()), false, 'somebody else''s code does not work');
select is(public.mfa_code_use('c0000000-0000-0000-0000-000000000001','wrong','d0000000-0000-0000-0000-000000000001',now()), false, 'nor a wrong one');
select throws_ok($$select public.mfa_code_use('c0000000-0000-0000-0000-000000000001','a',null,now())$$, '22023', null, 'a code needs a session');
select is(public.mfa_code_use('c0000000-0000-0000-0000-000000000001','a','d0000000-0000-0000-0000-000000000001',now()), true, 'a right one works');
select is(public.mfa_code_use('c0000000-0000-0000-0000-000000000001','a','d0000000-0000-0000-0000-000000000002',now()), false, 'once');
select is(public.mfa_state('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001'), '{"codes":3,"left":2,"opened_here":true}'::jsonb, 'two are left');

select pg_temp.act_as('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001');
select is(public.current_admin_role()::text, 'super_admin', 'the session it was typed in has the role');
select is(public.is_super_admin(), true, 'and its powers');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000002');
select is(public.current_admin_role(), null, 'another session of the same person does not');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000001',null);
select is(public.current_admin_role(), null, 'nor a token without a session');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000002','d0000000-0000-0000-0000-000000000001');
select is(public.current_admin_role(), null, 'nor another person');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000003','d0000000-0000-0000-0000-000000000001');
select is(public.current_admin_role(), null, 'nor a member');

reset role; set local role service_role;
select lives_ok($$select public.mfa_codes_replace('c0000000-0000-0000-0000-000000000001',array['d'])$$, 'new codes');
select is(public.mfa_state('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001'), '{"codes":1,"left":1,"opened_here":false}'::jsonb, 'replace the old ones');

-- A token whose session was ended (a new password on another device) is nobody.
reset role;
insert into auth.sessions(id,user_id) values ('d0000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000003');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000003','d0000000-0000-0000-0000-000000000009');
select is(public.my_session() ->> 'email', 'member@test.mk', 'a session that exists is signed in');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000003','d0000000-0000-0000-0000-000000000008');
select is(public.my_session(), null, 'one that was ended is not');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000009');
select is(public.my_session(), null, 'nor somebody else''s');
select * from finish();
rollback;
