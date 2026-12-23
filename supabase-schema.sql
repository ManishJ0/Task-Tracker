-- Run this once in your Supabase Dashboard -> SQL Editor
-- Creates the workspace sync table used by ReleaseTrack

create table if not exists public.releasetrack_workspaces (
  workspace_id text primary key check (char_length(workspace_id) between 4 and 64),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on table public.releasetrack_workspaces to anon, authenticated;

alter table public.releasetrack_workspaces enable row level security;

-- Starter policy allowing sync by workspace_id.
-- Tip: pick a long, hard-to-guess Workspace ID, or add Supabase Auth if storing
-- confidential company release data.
drop policy if exists "releasetrack_anon_rw" on public.releasetrack_workspaces;
create policy "releasetrack_anon_rw"
  on public.releasetrack_workspaces
  for all
  to anon, authenticated
  using (true)
  with check (true);
