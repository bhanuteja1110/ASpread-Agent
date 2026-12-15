-- ASpread AI — Private Storage Bucket, Storage RLS, and Realtime Subscriptions

-- Create private storage bucket for project briefs, wireframes, and operational attachments
-- Note: Text and image/document MIME types only (no audio/voice recordings).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-assets',
  'project-assets',
  false,
  10485760,
  array[
    'application/pdf',
    'text/plain',
    'text/markdown',
    'application/json',
    'image/png',
    'image/jpeg',
    'image/webp'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Storage object policies: path prefix must be "<organization_id>/..."
-- Upsert requires SELECT + INSERT + UPDATE.

create policy "project_assets_select_org_member"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'project-assets'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and (select private.is_org_member(((storage.foldername(name))[1])::uuid))
  );

create policy "project_assets_insert_org_member"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'project-assets'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and (select private.has_org_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin', 'manager', 'member']))
  );

create policy "project_assets_update_org_member"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'project-assets'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and (select private.has_org_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin', 'manager']))
  )
  with check (
    bucket_id = 'project-assets'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and (select private.has_org_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin', 'manager']))
  );

-- Enable Supabase Realtime safely for interactive operational tables
do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'projects',
    'tasks',
    'approvals',
    'messages',
    'action_logs',
    'automation_runs'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array realtime_tables
    loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;
