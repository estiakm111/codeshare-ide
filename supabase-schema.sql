-- CodeShare IDE database setup (v2: multi-file projects)
-- Run this whole script in Supabase Dashboard > SQL Editor.
-- It is safe to run again on an existing database: old projects are migrated, nothing is dropped.

-- ---------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------
create table if not exists public.projects (
  share_id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled project',
  files jsonb not null default '[]'::jsonb,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade from v1 (separate html/css/js columns) to v2 (files array).
alter table public.projects add column if not exists files jsonb;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'projects' and column_name = 'html'
  ) then
    update public.projects
    set files = jsonb_build_array(
      jsonb_build_object('name', 'index.html', 'content', coalesce(html, '')),
      jsonb_build_object('name', 'style.css',  'content', coalesce(css, '')),
      jsonb_build_object('name', 'script.js',  'content', coalesce(js, ''))
    )
    where files is null;
  end if;
end $$;

update public.projects set files = '[]'::jsonb where files is null;
alter table public.projects alter column files set default '[]'::jsonb;
alter table public.projects alter column files set not null;

-- Private edit tokens live in a separate table and are never readable by the browser.
create table if not exists public.project_secrets (
  share_id uuid primary key references public.projects(share_id) on delete cascade,
  edit_token text not null
);

-- Tokens are stored as SHA-256 hashes (v1 stored them as plain text; migrate once).
update public.project_secrets
set edit_token = encode(sha256(convert_to(edit_token, 'UTF8')), 'hex')
where length(edit_token) <> 64;

-- ---------------------------------------------------------------
-- Security: the browser can NOT read or write tables directly.
-- Everything goes through the functions below.
-- (v1 allowed "select *" on projects, which let anyone list every project.)
-- ---------------------------------------------------------------
alter table public.projects enable row level security;
alter table public.project_secrets enable row level security;

drop policy if exists "Anyone can view published projects" on public.projects;
revoke all on public.projects from anon, authenticated;
revoke all on public.project_secrets from anon, authenticated;

-- ---------------------------------------------------------------
-- Remove older versions of the functions (any signature / parameter names),
-- because Postgres cannot rename parameters with "create or replace".
-- ---------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('save_project','get_project','list_my_projects','delete_project','set_published','_hash_token','create_file_share','get_shared_files','list_file_shares','delete_file_share')
  loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
end $$;

-- ---------------------------------------------------------------
-- Helper
-- ---------------------------------------------------------------
create or replace function public._hash_token(t text)
returns text
language sql
immutable
as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

revoke all on function public._hash_token(text) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- save_project: create (p_share_id null) or update a project
-- ---------------------------------------------------------------
drop function if exists public.save_project(uuid, text, text, text, text, text);

create or replace function public.save_project(
  p_share_id uuid,
  p_edit_token text,
  p_title text,
  p_files jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_hash text;
  v_existing text;
  v_item jsonb;
  v_name text;
begin
  if p_edit_token is null or length(p_edit_token) < 20 then
    raise exception 'Invalid edit token';
  end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' then
    raise exception 'Invalid files';
  end if;
  if jsonb_array_length(p_files) < 1 or jsonb_array_length(p_files) > 50 then
    raise exception 'A project needs between 1 and 50 files';
  end if;
  if octet_length(p_files::text) > 12000000 then
    raise exception 'Project is too large (maximum 12 MB)';
  end if;

  for v_item in select * from jsonb_array_elements(p_files) loop
    v_name := v_item->>'name';
    if v_name is null
       or v_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$'
       or coalesce(jsonb_typeof(v_item->'content'), '') <> 'string' then
      raise exception 'Invalid file entry';
    end if;
  end loop;

  if (select count(distinct lower(e->>'name')) from jsonb_array_elements(p_files) e)
     <> jsonb_array_length(p_files) then
    raise exception 'Duplicate file names';
  end if;

  v_hash := public._hash_token(p_edit_token);

  if p_share_id is null then
    v_id := gen_random_uuid();
    insert into public.projects(share_id, title, files, published, updated_at)
    values (v_id, left(coalesce(nullif(trim(p_title), ''), 'Untitled project'), 80), p_files, true, now());
    insert into public.project_secrets(share_id, edit_token) values (v_id, v_hash);
    return v_id;
  end if;

  select edit_token into v_existing from public.project_secrets where share_id = p_share_id;
  if v_existing is null or v_existing <> v_hash then
    raise exception 'Project not found or edit permission denied';
  end if;

  update public.projects
  set title = left(coalesce(nullif(trim(p_title), ''), 'Untitled project'), 80),
      files = p_files,
      published = true,
      updated_at = now()
  where share_id = p_share_id;

  return p_share_id;
end;
$$;

-- ---------------------------------------------------------------
-- get_project: read one project (published, or unpublished if you own it)
-- ---------------------------------------------------------------
create or replace function public.get_project(
  p_share_id uuid,
  p_edit_token text default null
)
returns table (title text, files jsonb, published boolean, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select p.title, p.files, p.published, p.updated_at
  from public.projects p
  where p.share_id = p_share_id
    and (
      p.published = true
      or (
        p_edit_token is not null
        and exists (
          select 1 from public.project_secrets s
          where s.share_id = p.share_id
            and s.edit_token = public._hash_token(p_edit_token)
        )
      )
    );
end;
$$;

-- ---------------------------------------------------------------
-- list_my_projects: "My Projects" list. Input: [{"id": "...", "token": "..."}]
-- Only projects whose token matches are returned.
-- ---------------------------------------------------------------
create or replace function public.list_my_projects(p_items jsonb)
returns table (share_id uuid, title text, published boolean, updated_at timestamptz, file_count int)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return;
  end if;

  return query
  with req as (
    select
      case
        when (i->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (i->>'id')::uuid
      end as rid,
      i->>'token' as rtoken
    from jsonb_array_elements(p_items) i
    limit 200
  )
  select p.share_id, p.title, p.published, p.updated_at, jsonb_array_length(p.files)
  from req
  join public.project_secrets s
    on s.share_id = req.rid and s.edit_token = public._hash_token(req.rtoken)
  join public.projects p on p.share_id = s.share_id
  order by p.updated_at desc;
end;
$$;

-- ---------------------------------------------------------------
-- delete_project / set_published
-- ---------------------------------------------------------------
create or replace function public.delete_project(p_share_id uuid, p_edit_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  delete from public.projects p
  where p.share_id = p_share_id
    and p_edit_token is not null
    and exists (
      select 1 from public.project_secrets s
      where s.share_id = p.share_id
        and s.edit_token = public._hash_token(p_edit_token)
    );
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

create or replace function public.set_published(p_share_id uuid, p_edit_token text, p_published boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  update public.projects p
  set published = coalesce(p_published, true), updated_at = now()
  where p.share_id = p_share_id
    and p_edit_token is not null
    and exists (
      select 1 from public.project_secrets s
      where s.share_id = p.share_id
        and s.edit_token = public._hash_token(p_edit_token)
    );
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- ---------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------
revoke all on function public.save_project(uuid, text, text, jsonb) from public;
revoke all on function public.get_project(uuid, text) from public;
revoke all on function public.list_my_projects(jsonb) from public;
revoke all on function public.delete_project(uuid, text) from public;
revoke all on function public.set_published(uuid, text, boolean) from public;

grant execute on function public.save_project(uuid, text, text, jsonb) to anon, authenticated;
grant execute on function public.get_project(uuid, text) to anon, authenticated;
grant execute on function public.list_my_projects(jsonb) to anon, authenticated;
grant execute on function public.delete_project(uuid, text) to anon, authenticated;
grant execute on function public.set_published(uuid, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------
-- File links: share ONLY chosen files of a project.
-- Each link has its own random id. The server returns just the chosen
-- files, so the other files of the project cannot be read through it.
-- ---------------------------------------------------------------
create table if not exists public.project_shares (
  share_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(share_id) on delete cascade,
  file_names jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.project_shares enable row level security;
revoke all on public.project_shares from anon, authenticated;

create or replace function public.create_file_share(
  p_project_id uuid,
  p_edit_token text,
  p_file_names jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_names jsonb;
begin
  if p_edit_token is null or not exists (
    select 1 from public.project_secrets s
    where s.share_id = p_project_id and s.edit_token = public._hash_token(p_edit_token)
  ) then
    raise exception 'Project not found or edit permission denied';
  end if;

  if p_file_names is null or jsonb_typeof(p_file_names) <> 'array'
     or jsonb_array_length(p_file_names) < 1 or jsonb_array_length(p_file_names) > 50 then
    raise exception 'Choose at least one file';
  end if;

  -- keep only names that really exist in the project
  select coalesce(jsonb_agg(distinct n), '[]'::jsonb) into v_names
  from jsonb_array_elements_text(p_file_names) n
  where n in (
    select e->>'name' from public.projects p, jsonb_array_elements(p.files) e
    where p.share_id = p_project_id
  );

  if jsonb_array_length(v_names) < 1 then
    raise exception 'Chosen files were not found. Publish the project first.';
  end if;

  if (select count(*) from public.project_shares where project_id = p_project_id) >= 100 then
    raise exception 'Too many file links for this project. Delete some first.';
  end if;

  insert into public.project_shares(project_id, file_names)
  values (p_project_id, v_names)
  returning share_id into v_id;
  return v_id;
end;
$$;

create or replace function public.get_shared_files(p_share_id uuid)
returns table (title text, files jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select p.title,
         coalesce((
           select jsonb_agg(e)
           from jsonb_array_elements(p.files) e
           where (e->>'name') in (select jsonb_array_elements_text(s.file_names))
         ), '[]'::jsonb),
         p.updated_at
  from public.project_shares s
  join public.projects p on p.share_id = s.project_id
  where s.share_id = p_share_id and p.published = true;
end;
$$;

create or replace function public.list_file_shares(p_project_id uuid, p_edit_token text)
returns table (share_id uuid, file_names jsonb, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select s.share_id, s.file_names, s.created_at
  from public.project_shares s
  where s.project_id = p_project_id
    and p_edit_token is not null
    and exists (
      select 1 from public.project_secrets k
      where k.share_id = p_project_id and k.edit_token = public._hash_token(p_edit_token)
    )
  order by s.created_at desc;
end;
$$;

create or replace function public.delete_file_share(p_share_id uuid, p_edit_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  delete from public.project_shares s
  where s.share_id = p_share_id
    and p_edit_token is not null
    and exists (
      select 1 from public.project_secrets k
      where k.share_id = s.project_id and k.edit_token = public._hash_token(p_edit_token)
    );
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.create_file_share(uuid, text, jsonb) from public;
revoke all on function public.get_shared_files(uuid) from public;
revoke all on function public.list_file_shares(uuid, text) from public;
revoke all on function public.delete_file_share(uuid, text) from public;
grant execute on function public.create_file_share(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.get_shared_files(uuid) to anon, authenticated;
grant execute on function public.list_file_shares(uuid, text) to anon, authenticated;
grant execute on function public.delete_file_share(uuid, text) to anon, authenticated;
