-- The sample content on the live site (M23b): what is left of it, what the board keeps, and what stops the purge.
-- Two groups. Texts and lists the site needs (settings, pages, committees, event types…) may be right as they are: the
-- board edits them or confirms them. Made-up people, events, sponsors and messages can only be replaced or deleted.

-- What a row is called on the admin screen. Pages and settings give their key; the app has the names.
create function public.sample_row_label(r jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(r->'title'->>'mk', r->'name'->>'mk', r->>'title', r->>'name', r->>'full_name', r->>'display_name', r->>'label',
    r->>'page', r->>'key', r->>'file_name', r->>'reference', '')
$$;

-- Bracketed legal numbers and the placeholder privacy policy are never right as they are.
create function public.sample_is_placeholder(p_key text, p_value jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case p_key when 'privacy' then coalesce(p_value->>'isPlaceholder' = 'true', false)
    when 'legal' then p_value::text ~ '"\[[^"]*\]"' else false end
$$;

-- The lists that can be confirmed as a whole. Contact subjects and partner packages follow their page (M19b triggers).
create function public.sample_lists() returns text[]
language sql immutable set search_path = '' as $$
  select array['committees','event_types','event_topics','idea_types','sponsor_tiers','board_roles','teams','badges','social_links','seo_pages']
$$;

create function public.has_sample_data() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare r record; found_one boolean;
begin
  for r in select c.table_name from information_schema.columns c where c.table_schema = 'public' and c.column_name = 'is_sample' loop
    execute format('select exists(select 1 from public.%I where is_sample)',r.table_name) into found_one;
    if found_one then return true; end if;
  end loop;
  return false;
end $$;
grant execute on function public.has_sample_data() to anon, authenticated;

-- Everything real that still points at something made up, as [{from, to, items}]: table names, and up to five row names.
-- The checks are those of the first purge (migration 0012); only their answer is new.
create function public.sample_conflicts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; result jsonb := '[]'::jsonb; items jsonb; ids text[]; media_ids text[]; other_ids text[] := array[]::text[];
begin
  select coalesce(jsonb_agg(s.key order by s.key),'[]') into items from public.site_settings s where s.is_sample;
  if items <> '[]' then result := result || jsonb_build_object('from','site_settings','to','unconfirmed','items',items); end if;
  select coalesce(jsonb_agg(p.page order by p.page),'[]') into items from public.page_content p where p.is_sample;
  if items <> '[]' then result := result || jsonb_build_object('from','page_content','to','unconfirmed','items',items); end if;

  for r in
    select child.relname as child_table, ca.attname as child_column, parent.relname as parent_table, pa.attname as parent_column
    from pg_constraint fk
    join pg_class child on child.oid = fk.conrelid join pg_namespace cn on cn.oid = child.relnamespace
    join pg_class parent on parent.oid = fk.confrelid join pg_namespace pn on pn.oid = parent.relnamespace
    join pg_attribute ca on ca.attrelid = child.oid and ca.attnum = fk.conkey[1]
    join pg_attribute pa on pa.attrelid = parent.oid and pa.attnum = fk.confkey[1]
    where fk.contype = 'f' and cn.nspname = 'public' and pn.nspname = 'public'
      and cardinality(fk.conkey) = 1 and cardinality(fk.confkey) = 1
      and exists(select 1 from pg_attribute a where a.attrelid = child.oid and a.attname = 'is_sample' and not a.attisdropped)
      and exists(select 1 from pg_attribute a where a.attrelid = parent.oid and a.attname = 'is_sample' and not a.attisdropped)
    order by 1, 2
  loop
    execute format('select coalesce(jsonb_agg(x.label),''[]'') from (select public.sample_row_label(to_jsonb(c)) as label
      from public.%I c join public.%I p on c.%I = p.%I where not c.is_sample and p.is_sample order by 1 limit 5) x',
      r.child_table,r.parent_table,r.child_column,r.parent_column) into items;
    if items <> '[]' then result := result || jsonb_build_object('from',r.child_table,'to',r.parent_table,'items',items); end if;
  end loop;

  for r in
    select child.relname as child_table, ca.attname as child_column
    from pg_constraint fk join pg_class child on child.oid = fk.conrelid join pg_namespace cn on cn.oid = child.relnamespace
      join pg_attribute ca on ca.attrelid = child.oid and ca.attnum = fk.conkey[1]
    where fk.contype = 'f' and cn.nspname = 'public' and fk.confrelid = 'auth.users'::regclass
      and cardinality(fk.conkey) = 1 and cardinality(fk.confkey) = 1
      and exists(select 1 from pg_attribute a where a.attrelid = child.oid and a.attname = 'is_sample' and not a.attisdropped)
    order by 1, 2
  loop
    execute format('select coalesce(jsonb_agg(x.label),''[]'') from (select public.sample_row_label(to_jsonb(c)) as label
      from public.%I c join auth.users u on c.%I = u.id where not c.is_sample and u.raw_app_meta_data->>''is_sample'' = ''true'' order by 1 limit 5) x',
      r.child_table,r.child_column) into items;
    if items <> '[]' then result := result || jsonb_build_object('from',r.child_table,'to','accounts','items',items); end if;
  end loop;

  if exists(select 1 from public.cv_export_log x left join public.profiles p on p.id=x.profile_id left join public.sponsors s on s.id=x.sponsor_id
    left join auth.users u on u.id=x.exported_by where p.is_sample or s.is_sample or u.raw_app_meta_data->>'is_sample' = 'true') then
    result := result || '{"from":"cv_export_log","to":"profiles","items":[]}'::jsonb;
  end if;
  if exists(select 1 from public.internal_notes n where not n.is_sample and (
    (n.entity_type='contact_message' and exists(select 1 from public.contact_messages x where x.id=n.entity_id and x.is_sample)) or
    (n.entity_type='partner_inquiry' and exists(select 1 from public.partner_inquiries x where x.id=n.entity_id and x.is_sample)) or
    (n.entity_type='membership_application' and exists(select 1 from public.membership_applications x where x.id=n.entity_id and x.is_sample)) or
    (n.entity_type='idea' and exists(select 1 from public.ideas x where x.id=n.entity_id and x.is_sample)) or
    (n.entity_type='feedback' and exists(select 1 from public.feedback x where x.id=n.entity_id and x.is_sample))
  )) then result := result || '{"from":"internal_notes","to":"submissions","items":[]}'::jsonb; end if;
  if exists(select 1 from public.board_mandates where is_current and is_sample) and
     exists(select 1 from public.board_mandates where not is_sample) then
    result := result || '{"from":"board_mandates","to":"current_board","items":[]}'::jsonb;
  end if;

  -- Join tables have no flag of their own.
  for r in select * from (values
    ('member_teams','profiles','profile_id','teams','team_id'),
    ('member_badges','profiles','profile_id','badges','badge_id'),
    ('event_topic_links','events','event_id','event_topics','topic_id'),
    ('event_partners','events','event_id','sponsors','sponsor_id')) as j(link, owner_table, owner_column, target_table, target_column)
  loop
    execute format('select coalesce(jsonb_agg(x.label),''[]'') from (select distinct public.sample_row_label(to_jsonb(o)) as label
      from public.%I l join public.%I o on o.id = l.%I join public.%I t on t.id = l.%I where not o.is_sample and t.is_sample order by 1 limit 5) x',
      r.link,r.owner_table,r.owner_column,r.target_table,r.target_column) into items;
    if items <> '[]' then result := result || jsonb_build_object('from',r.owner_table,'to',r.target_table,'items',items); end if;
  end loop;
  select coalesce(jsonb_agg(x.label),'[]') into items from (
    select distinct public.sample_row_label(to_jsonb(e)) as label from public.event_managers l join public.events e on e.id=l.event_id join auth.users u on u.id=l.user_id
    where e.is_sample <> coalesce(u.raw_app_meta_data->>'is_sample' = 'true',false) order by 1 limit 5) x;
  if items <> '[]' then result := result || jsonb_build_object('from','events','to','event_managers','items',items); end if;
  select coalesce(jsonb_agg(x.label),'[]') into items from (
    select public.sample_row_label(to_jsonb(p)) as label from public.profiles p join auth.users u on u.id=p.id
    where not p.is_sample and u.raw_app_meta_data->>'is_sample' = 'true' order by 1 limit 5) x;
  if items <> '[]' and not result @> '[{"from":"profiles","to":"accounts"}]' then
    result := result || jsonb_build_object('from','profiles','to','accounts','items',items);
  end if;
  if exists(select 1 from storage.objects o join auth.users u on o.owner_id=u.id::text or o.owner=u.id where u.raw_app_meta_data->>'is_sample' = 'true') then
    result := result || '{"from":"files","to":"accounts","items":[]}'::jsonb;
  end if;

  -- JSON content can name rows without a foreign key (page sections, branding, revision covers).
  select coalesce(array_agg(m.id::text),array[]::text[]) into media_ids from public.media m where m.is_sample;
  for r in select c.table_name from information_schema.columns c
    join information_schema.columns i on i.table_schema=c.table_schema and i.table_name=c.table_name and i.column_name='id' and i.data_type='uuid'
    where c.table_schema='public' and c.column_name='is_sample' and c.table_name <> 'media'
  loop
    execute format('select coalesce(array_agg(id::text),array[]::text[]) from public.%I where is_sample',r.table_name) into ids;
    other_ids := other_ids || ids;
  end loop;
  for r in select j.table_name,j.column_name from information_schema.columns j
    join information_schema.columns marker on marker.table_schema=j.table_schema and marker.table_name=j.table_name and marker.column_name='is_sample'
    where j.table_schema='public' and j.data_type='jsonb' order by 1, 2
  loop
    execute format('select coalesce(jsonb_agg(jsonb_build_object(''from'',%L,''to'',g.target,''items'',g.labels)),''[]'') from (
        select t.target, (jsonb_agg(distinct t.label)) as labels from (
          select case when (x.value #>> ''{}'') = any($1) then ''media'' else ''other'' end as target, public.sample_row_label(to_jsonb(c)) as label
          from public.%I c cross join lateral jsonb_path_query(c.%I,''strict $.**'') x(value)
          where not c.is_sample and jsonb_typeof(x.value) = ''string'' and (x.value #>> ''{}'') = any($1 || $2)) t group by t.target) g',
      r.table_name,r.table_name,r.column_name) into items using media_ids, other_ids;
    result := result || items;
  end loop;
  return result;
end $$;

-- The screen's list. "check" is edited or confirmed by the board, "remove" goes with the purge, "blocked" stops it.
create function public.sample_content_report() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; n integer; to_check jsonb; to_remove jsonb := '[]'::jsonb;
begin
  if not public.is_super_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x.item order by x.area desc, x.key),'[]') into to_check from (
    select 'site_settings' as area, s.key, jsonb_build_object('area','site_settings','key',s.key,'count',1,'placeholder',public.sample_is_placeholder(s.key,s.value)) as item
      from public.site_settings s where s.is_sample
    union all
    select 'page_content', p.page, jsonb_build_object('area','page_content','key',p.page,'count',1,'placeholder',false)
      from public.page_content p where p.is_sample) x;
  for r in select l.table_name from unnest(public.sample_lists()) as l(table_name) loop
    execute format('select count(*) from public.%I where is_sample',r.table_name) into n;
    if n > 0 then to_check := to_check || jsonb_build_object('area',r.table_name,'key',null,'count',n,'placeholder',false); end if;
  end loop;
  for r in select l.table_name from unnest(array['events','applications','sponsors','profiles','board_mandates','admin_roles','memories','ideas',
    'feedback','contact_messages','partner_inquiries','membership_applications','media']) as l(table_name) loop
    execute format('select count(*) from public.%I where is_sample',r.table_name) into n;
    if n > 0 then to_remove := to_remove || jsonb_build_object('area',r.table_name,'count',n); end if;
  end loop;
  return jsonb_build_object('left',public.has_sample_data(),'check',to_check,'remove',to_remove,'blocked',public.sample_conflicts());
end $$;
grant execute on function public.sample_content_report() to authenticated;

-- "Keep as it is": one setting, one page, or a whole list becomes real content.
create function public.keep_sample_content(p_area text, p_key text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_super_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_area = 'site_settings' then
    if exists(select 1 from public.site_settings s where s.key = p_key and s.is_sample and public.sample_is_placeholder(s.key,s.value)) then
      return 'placeholder';
    end if;
    update public.site_settings set is_sample = false where key = p_key and is_sample;
  elsif p_area = 'page_content' then
    update public.page_content set is_sample = false where page = p_key and is_sample;
  elsif p_area = any(public.sample_lists()) then
    execute format('update public.%I set is_sample = false where is_sample',p_area);
  else
    raise exception 'This kind of sample content cannot be kept' using errcode = '22023';
  end if;
  get diagnostics n = row_count;
  return case when n > 0 then 'kept' else 'nothing' end;
end $$;
grant execute on function public.keep_sample_content(text, text) to authenticated;

-- The purge of migration 0012, asking sample_conflicts() for what stops it.
create or replace function public.purge_sample_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; blocked jsonb;
  actor_id uuid := (select auth.uid()); actor_label text;
begin
  -- Destructive and one-way: a super admin with a 2-step session only (D12, D18).
  if not public.is_super_admin() then
    raise exception 'Only a super admin with 2-step login can purge sample data' using errcode = '42501';
  end if;
  -- Freeze references for the preflight and deletion so a concurrent edit cannot create a new dangling link.
  for r in select tablename from pg_catalog.pg_tables where schemaname = 'public' order by tablename loop
    execute format('lock table public.%I in share row exclusive mode',r.tablename);
  end loop;
  lock table auth.users,storage.objects in share row exclusive mode;
  -- The site cannot be shown without its settings and page texts: each must be edited or confirmed first (M23b).
  blocked := public.sample_conflicts();
  if blocked <> '[]'::jsonb then return jsonb_build_object('status','blocked','blocked',blocked); end if;

  select coalesce(nullif(r2.display_name,''),nullif(p.full_name,''),u.email) into actor_label
    from auth.users u left join public.admin_roles r2 on r2.user_id = u.id left join public.profiles p on p.id = u.id where u.id = actor_id;
  perform set_config('eestec.purging','true',true);
  insert into public.storage_cleanup_queue(bucket,path,reason)
    select m.bucket,m.path,'sample data purge' from public.media m where m.is_sample and m.bucket is not null and m.path is not null
      and not exists(select 1 from public.storage_cleanup_queue q where q.bucket = m.bucket and q.path = m.path);
  -- Delete leaf entities before parents; cascades remove sample-only join rows.
  delete from public.internal_notes where is_sample;
  delete from public.submission_files where is_sample;
  delete from public.feedback where is_sample;
  delete from public.ideas where is_sample;
  delete from public.memory_revision_photos where is_sample;
  delete from public.memory_revisions where is_sample;
  delete from public.memory_photos where is_sample;
  delete from public.memories where is_sample;
  delete from public.application_files where is_sample;
  delete from public.applications where is_sample;
  delete from public.application_forms where is_sample;
  delete from public.contact_messages where is_sample;
  delete from public.partner_inquiries where is_sample;
  delete from public.membership_applications where is_sample;
  delete from public.contact_subject_routes where is_sample;
  delete from public.contact_subjects where is_sample;
  delete from public.event_gallery where is_sample;
  delete from public.board_members where is_sample;
  delete from public.member_accounts where is_sample;
  delete from public.admin_roles where is_sample;
  delete from public.profiles where is_sample;
  delete from public.board_mandates where is_sample;
  delete from public.board_roles where is_sample;
  delete from public.events where is_sample;
  delete from public.sponsors where is_sample;
  delete from public.sponsor_tiers where is_sample;
  delete from public.event_topics where is_sample;
  delete from public.event_types where is_sample;
  delete from public.idea_types where is_sample;
  delete from public.partner_packages where is_sample;
  delete from public.seo_pages where is_sample;
  delete from public.social_links where is_sample;
  delete from public.committees where is_sample;
  delete from public.page_content where is_sample;
  delete from public.site_settings where is_sample;
  delete from public.teams where is_sample;
  delete from public.badges where is_sample;
  delete from public.media where is_sample;
  delete from public.activity_log where is_sample;
  delete from auth.users where coalesce(raw_app_meta_data->>'is_sample' = 'true',false);
  perform set_config('eestec.purging','false',true);
  -- The actor's own admin role may have been a sample row, so the entry is written from what was read before the purge.
  insert into public.activity_log(actor,actor_name,actor_initials,action,area,target)
    values ((select u.id from auth.users u where u.id = actor_id),actor_label,public.activity_initials(actor_label),'deleted','system','Sample data purged');
  return jsonb_build_object('status','purged');
end $$;
