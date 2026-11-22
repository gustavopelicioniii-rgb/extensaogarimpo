-- Fase C. Apenas o worker autenticado acessa estas tabelas; nenhuma policy pública.
create table if not exists research_watch_searches (
  id text primary key,
  saved_search_id text not null unique references research_saved_searches(id) on delete cascade,
  enabled boolean not null default true,
  mode text not null default 'base' check (mode in ('base','youtube')),
  interval_minutes integer not null default 1440 check (interval_minutes between 15 and 10080),
  max_pages integer not null default 1 check (max_pages between 1 and 5),
  max_results integer not null default 100 check (max_results between 1 and 500),
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  timeout_seconds integer not null default 25 check (timeout_seconds between 1 and 90),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  configuration_error text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists research_jobs (
  id text primary key,
  watch_id text references research_watch_searches(id) on delete set null,
  kind text not null default 'watch-search' check (kind = 'watch-search'),
  state text not null default 'queued' check (state in ('queued','running','done','partial','failed','cancelled')),
  idempotency_key text not null unique,
  search_name text not null,
  criteria jsonb not null,
  mode text not null check (mode in ('base','youtube')),
  max_pages integer not null check (max_pages between 1 and 5),
  max_results integer not null check (max_results between 1 and 500),
  max_attempts integer not null check (max_attempts between 1 and 5),
  timeout_seconds integer not null check (timeout_seconds between 1 and 90),
  attempts integer not null default 0 check (attempts >= 0),
  pages_used integer not null default 0 check (pages_used >= 0),
  search_calls_used integer not null default 0 check (search_calls_used >= 0),
  general_units_used integer not null default 0 check (general_units_used >= 0),
  result_count integer not null default 0 check (result_count >= 0),
  new_result_count integer not null default 0 check (new_result_count >= 0),
  cursor jsonb not null default '{}'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  error_code text,
  error_message text,
  created_at timestamptz not null,
  available_at timestamptz not null,
  started_at timestamptz,
  finished_at timestamptz,
  lease_token text,
  lease_until timestamptz,
  check ((state = 'running') = (lease_token is not null and lease_until is not null))
);
-- No máximo um job ativo por acompanhamento, mesmo entre instâncias Vercel.
create unique index if not exists research_jobs_active_watch_idx on research_jobs(watch_id)
  where state in ('queued','running');
create index if not exists research_jobs_claim_idx on research_jobs(state,available_at,lease_until);
create index if not exists research_jobs_watch_idx on research_jobs(watch_id,created_at desc);

create table if not exists research_watch_results (
  watch_id text not null references research_watch_searches(id) on delete cascade,
  kind text not null check (kind in ('video','channel')),
  entity_id text not null,
  source text not null check (source in ('base','youtube')),
  latest_source text not null check (latest_source in ('base','youtube')),
  published_at timestamptz,
  first_discovered_at timestamptz not null,
  last_discovered_at timestamptz not null,
  first_job_id text not null references research_jobs(id),
  last_job_id text not null references research_jobs(id),
  data jsonb not null,
  seen_at timestamptz,
  primary key(watch_id,kind,entity_id)
);
create index if not exists research_watch_results_unseen_idx on research_watch_results(watch_id,first_discovered_at desc)
  where seen_at is null;

create table if not exists research_job_results (
  job_id text not null references research_jobs(id) on delete cascade,
  kind text not null check (kind in ('video','channel')),
  entity_id text not null,
  primary key(job_id,kind,entity_id)
);
create table if not exists research_watch_notifications (
  id text primary key references research_jobs(id) on delete cascade,
  watch_id text not null references research_watch_searches(id) on delete cascade,
  state text not null,
  new_results integer not null,
  message text not null,
  warnings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null,
  seen_at timestamptz
);

-- Excluir a busca salva também exclui o acompanhamento. O histórico do job permanece
-- cancelado, sem lease, e um worker antigo não pode gravar resultados depois disso.
create or replace function research_watch_cancel_jobs() returns trigger language plpgsql as $$
begin
  if TG_OP = 'DELETE' or (old.enabled and not new.enabled) then
    update research_jobs set state='cancelled', lease_token=null, lease_until=null,
      finished_at=case when TG_OP='DELETE' then clock_timestamp() else new.updated_at end, error_code='watch_cancelled',
      error_message='Acompanhamento pausado ou excluído.'
      where watch_id=old.id and state in ('queued','running');
  end if;
  if TG_OP = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists research_watch_cancel_jobs_trigger on research_watch_searches;
create trigger research_watch_cancel_jobs_trigger before delete or update of enabled on research_watch_searches
  for each row execute function research_watch_cancel_jobs();

alter table research_watch_searches enable row level security;
alter table research_jobs enable row level security;
alter table research_watch_results enable row level security;
alter table research_job_results enable row level security;
alter table research_watch_notifications enable row level security;
