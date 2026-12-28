-- Apply once to the configured project, after supabase-schema.sql.
-- Automatic results are isolated from app_state to prevent concurrent overwrites.
begin;
create table if not exists public.monitor_data (
  workspace_id text primary key references public.app_workspaces(id) on delete cascade,
  payload jsonb not null default '{"tenders":[],"runs":[]}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.monitor_data enable row level security;
revoke all on public.monitor_data from anon, authenticated;
grant select on public.monitor_data to authenticated;
grant all on public.monitor_data to service_role;
drop policy if exists "workspace can read monitor" on public.monitor_data;
create policy "workspace can read monitor" on public.monitor_data for select to authenticated
  using (public.has_workspace_role(workspace_id, array['viewer','editor','admin']::public.app_role[]));
insert into storage.buckets(id,name,public,file_size_limit)
values ('monitor-documents','monitor-documents',false,10485760)
on conflict(id) do update set public=false,file_size_limit=10485760;
drop policy if exists "workspace can read monitor documents" on storage.objects;
create policy "workspace can read monitor documents" on storage.objects for select to authenticated
  using (bucket_id='monitor-documents' and
    public.has_workspace_role((storage.foldername(name))[1], array['viewer','editor','admin']::public.app_role[]));
commit;
