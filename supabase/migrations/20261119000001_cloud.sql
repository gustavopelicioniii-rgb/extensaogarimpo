create table if not exists cloud_tasks (
  id serial primary key,
  snapshot jsonb,
  created_at timestamptz not null default now()
);

-- All Garimpo tables are accessed through the server database connection.
do $$
declare t text;
begin
  foreach t in array array['app_migrations','channels','videos','channel_snapshots','video_snapshots','quota_ledger','rules','niches','discovery_queries','discovery_runs','discovery_candidates','ai_usage','folders','folder_channels','channel_notes','production_transcripts','cloud_tasks']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
