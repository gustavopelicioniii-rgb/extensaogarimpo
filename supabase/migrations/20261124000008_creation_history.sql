-- Histórico de referências, sem binários, credenciais ou execução de provedores.
create table if not exists thumbnail_versions (
  id uuid primary key,
  project_id integer references studio_projects(id) on delete restrict,
  video_id text,
  parent_id uuid references thumbnail_versions(id) on delete restrict,
  variant text not null,
  url text not null check (url like 'https://%' and length(url) <= 2000),
  prompt text,
  brief text,
  provider text not null,
  model text not null,
  status text not null check (status in ('draft','ready','failed','archived')),
  created_at timestamptz not null,
  check (project_id is not null or video_id is not null),
  check (prompt is not null or brief is not null),
  check (id is distinct from parent_id)
);
create index if not exists thumbnail_versions_project on thumbnail_versions(project_id,created_at desc);
create index if not exists thumbnail_versions_video on thumbnail_versions(video_id,created_at desc);
create index if not exists thumbnail_versions_parent on thumbnail_versions(parent_id);

-- Fila própria. Não compartilha nem executa research_jobs/cloud_tasks.
create table if not exists render_jobs (
  id uuid primary key,
  project_id integer not null references studio_projects(id) on delete restrict,
  project_revision text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and (payload - 'projectId' - 'refs') = '{}'::jsonb),
  max_cost_microusd bigint not null check (max_cost_microusd >= 0),
  estimated_cost_microusd bigint not null check (estimated_cost_microusd >= 0 and estimated_cost_microusd <= max_cost_microusd),
  actual_cost_microusd bigint check (actual_cost_microusd >= 0 and actual_cost_microusd <= max_cost_microusd),
  status text not null default 'queued' check (status in ('queued','leased','succeeded','failed','cancelled')),
  idempotency_key text not null unique,
  request_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null check (max_attempts between 1 and 5),
  worker_id text,
  lease_token_hash text,
  lease_expires_at timestamptz,
  attempt_deadline_at timestamptz,
  completion_hash text,
  media_url text,
  media_bytes bigint,
  error_code text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  completed_at timestamptz,
  check (status <> 'leased' or (lease_token_hash is not null and lease_expires_at is not null and attempt_deadline_at is not null))
);
create index if not exists render_jobs_queue on render_jobs(status,created_at);
create index if not exists render_jobs_project on render_jobs(project_id,created_at desc);

-- FKs impedem apagar uma referência durante um enqueue concorrente.
create table if not exists render_job_thumbnail_refs (
  job_id uuid not null references render_jobs(id) on delete cascade,
  version_id uuid not null references thumbnail_versions(id) on delete restrict,
  primary key(job_id,version_id)
);
create index if not exists render_job_thumbnail_refs_version on render_job_thumbnail_refs(version_id);

alter table thumbnail_versions enable row level security;
alter table render_jobs enable row level security;
alter table render_job_thumbnail_refs enable row level security;
