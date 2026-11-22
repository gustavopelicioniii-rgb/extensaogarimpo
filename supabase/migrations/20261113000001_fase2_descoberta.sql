-- Fase 2: descoberta de canais (buscas por nicho, similares, relacionados) e fila de prioridade.

create table if not exists niches (
  id         serial primary key,
  name       text not null,
  parent_id  integer references niches (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists niches_name_uniq on niches (lower(name));

alter table channels add column if not exists niche_id integer references niches (id) on delete set null;
alter table channels add column if not exists refresh_interval_hours double precision;
alter table channels add column if not exists sections_checked_at timestamptz;
create index if not exists channels_niche_idx on channels (niche_id);

alter table videos add column if not exists similar_searched_at timestamptz;

create table if not exists discovery_queries (
  id                     serial primary key,
  niche_id               integer references niches (id) on delete set null,
  query                  text not null,
  region_code            text,                 -- ISO 3166-1 alfa-2 (BR, US…)
  language               text,                 -- ISO 639-1 (pt, en…)
  video_duration         text not null default 'any',  -- any | short (<4 min) | medium (4–20) | long (>20)
  published_within_days  integer,              -- null = regra discoverWindowDays
  enabled                boolean not null default true,
  last_run_at            timestamptz,
  runs                   integer not null default 0,
  channels_added         integer not null default 0,
  created_at             timestamptz not null default now()
);
create unique index if not exists discovery_queries_uniq
  on discovery_queries (lower(query), coalesce(region_code, ''), coalesce(language, ''), video_duration);

create table if not exists discovery_runs (
  id              serial primary key,
  kind            text not null,               -- search | similar | related
  query_id        integer references discovery_queries (id) on delete set null,
  source          text,                        -- termo buscado, vídeo de origem ou canal de origem
  dry_run         boolean not null default false,
  started_at      timestamptz not null,
  finished_at     timestamptz,
  units_used      integer not null default 0,
  videos_seen     integer not null default 0,
  channels_seen   integer not null default 0,
  channels_added  integer not null default 0,
  error           text
);

create table if not exists discovery_candidates (
  run_id             integer not null references discovery_runs (id) on delete cascade,
  channel_id         text not null,
  channel_title      text,
  channel_subs       bigint,
  channel_created_at timestamptz,
  video_id           text,
  video_title        text,
  video_views        bigint,
  video_published_at timestamptz,
  decision           text not null,            -- added | known | rejected | skipped
  reason             text,
  score              double precision,
  primary key (run_id, channel_id)
);
create index if not exists discovery_candidates_channel_idx on discovery_candidates (channel_id);

alter table niches               enable row level security;
alter table discovery_queries    enable row level security;
alter table discovery_runs       enable row level security;
alter table discovery_candidates enable row level security;
