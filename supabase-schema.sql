-- CodeShare IDE database setup
-- Run this whole script in Supabase Dashboard > SQL Editor.
create extension if not exists pgcrypto;

-- Public project content: readable by anyone with the share URL.
create table if not exists public.projects (
  share_id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled project',
  html text not null default '',
  css text not null default '',
  js text not null default '',
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Private edit tokens are stored separately and are never publicly readable.
create table if not exists public.project_secrets (
  share_id uuid primary key references public.projects(share_id) on delete cascade,
  edit_token text not null
);

alter table public.projects enable row level security;
alter table public.project_secrets enable row level security;

drop policy if exists "Anyone can view published projects" on public.projects;
create policy "Anyone can view published projects"
on public.projects for select
to anon, authenticated
using (published = true);

-- No direct browser writes; all writes go through the RPC.
revoke insert, update, delete on public.projects from anon, authenticated;
grant select on public.projects to anon, authenticated;
revoke all on public.project_secrets from anon, authenticated;

create or replace function public.save_project(
  p_share_id uuid,
  p_edit_token text,
  p_title text,
  p_html text,
  p_css text,
  p_js text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_existing_token text;
begin
  if p_edit_token is null or length(p_edit_token) < 20 then
    raise exception 'Invalid edit token';
  end if;

  if p_share_id is null then
    v_id := gen_random_uuid();
    insert into public.projects(share_id, title, html, css, js, published, updated_at)
    values (v_id, left(coalesce(p_title, 'Untitled project'), 80),
            coalesce(p_html, ''), coalesce(p_css, ''), coalesce(p_js, ''), true, now());
    insert into public.project_secrets(share_id, edit_token)
    values (v_id, p_edit_token);
    return v_id;
  end if;

  select edit_token into v_existing_token
  from public.project_secrets where share_id = p_share_id;

  if v_existing_token is null or v_existing_token <> p_edit_token then
    raise exception 'Project not found or edit permission denied';
  end if;

  update public.projects
  set title = left(coalesce(p_title, 'Untitled project'), 80),
      html = coalesce(p_html, ''),
      css = coalesce(p_css, ''),
      js = coalesce(p_js, ''),
      published = true,
      updated_at = now()
  where share_id = p_share_id;

  return p_share_id;
end;
$$;

revoke all on function public.save_project(uuid, text, text, text, text, text) from public;
grant execute on function public.save_project(uuid, text, text, text, text, text) to anon, authenticated;

-- =====================================================================
-- v2: "My Projects" manager (list / open / rename / unpublish / delete)
-- Safe to run again. Ownership = the secret "workspace key" kept in the
-- author's browser (it is used as the project's edit token).
-- =====================================================================

-- List every project owned by a workspace key (published AND unpublished).
create or replace function public.list_my_projects(p_key text)
returns table(share_id uuid, title text, published boolean, created_at timestamptz, updated_at timestamptz, size_chars integer)
language sql
stable
security definer
set search_path = public
as $$
  select p.share_id, p.title, p.published, p.created_at, p.updated_at,
         (length(p.html) + length(p.css) + length(p.js))::integer
  from public.projects p
  join public.project_secrets s on s.share_id = p.share_id
  where p_key is not null and length(p_key) >= 20 and s.edit_token = p_key
  order by p.updated_at desc;
$$;

-- Load a project for editing (works even when it is unpublished).
create or replace function public.get_project_for_edit(p_share_id uuid, p_key text)
returns table(title text, html text, css text, js text, published boolean)
language sql
stable
security definer
set search_path = public
as $$
  select p.title, p.html, p.css, p.js, p.published
  from public.projects p
  join public.project_secrets s on s.share_id = p.share_id
  where p.share_id = p_share_id and p_key is not null and length(p_key) >= 20 and s.edit_token = p_key;
$$;

-- Move older projects (saved with a per-project token) under one workspace key,
-- or merge projects from another device's key.  p_items = [{"id": "...", "token": "..."}]
create or replace function public.claim_projects(p_key text, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_count integer := 0;
begin
  if p_key is null or length(p_key) < 20 then
    raise exception 'Invalid workspace key';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin
      update public.project_secrets
      set edit_token = p_key
      where share_id = (v_item->>'id')::uuid
        and edit_token = (v_item->>'token')
        and edit_token <> p_key;
      if found then v_count := v_count + 1; end if;
    exception when others then
      null; -- ignore malformed ids
    end;
  end loop;
  return v_count;
end;
$$;

create or replace function public.rename_project(p_share_id uuid, p_key text, p_title text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.projects p
  set title = left(coalesce(nullif(trim(p_title), ''), 'Untitled project'), 80), updated_at = now()
  where p.share_id = p_share_id
    and exists (select 1 from public.project_secrets s where s.share_id = p_share_id and s.edit_token = p_key);
  return found;
end;
$$;

-- Unpublish = mentor link stops working, but the code is kept. Publish = link works again.
create or replace function public.set_project_published(p_share_id uuid, p_key text, p_published boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.projects p
  set published = coalesce(p_published, false), updated_at = now()
  where p.share_id = p_share_id
    and exists (select 1 from public.project_secrets s where s.share_id = p_share_id and s.edit_token = p_key);
  return found;
end;
$$;

-- Permanently delete a project (its secret row is removed by ON DELETE CASCADE).
create or replace function public.delete_project(p_share_id uuid, p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.projects p
  where p.share_id = p_share_id
    and exists (select 1 from public.project_secrets s where s.share_id = p_share_id and s.edit_token = p_key);
  return found;
end;
$$;

revoke all on function public.list_my_projects(text) from public;
revoke all on function public.get_project_for_edit(uuid, text) from public;
revoke all on function public.claim_projects(text, jsonb) from public;
revoke all on function public.rename_project(uuid, text, text) from public;
revoke all on function public.set_project_published(uuid, text, boolean) from public;
revoke all on function public.delete_project(uuid, text) from public;
grant execute on function public.list_my_projects(text) to anon, authenticated;
grant execute on function public.get_project_for_edit(uuid, text) to anon, authenticated;
grant execute on function public.claim_projects(text, jsonb) to anon, authenticated;
grant execute on function public.rename_project(uuid, text, text) to anon, authenticated;
grant execute on function public.set_project_published(uuid, text, boolean) to anon, authenticated;
grant execute on function public.delete_project(uuid, text) to anon, authenticated;
