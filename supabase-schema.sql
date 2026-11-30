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
