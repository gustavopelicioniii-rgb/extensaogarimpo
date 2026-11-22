-- Fase 1: coletor de canais/vídeos do YouTube e métricas (outlier, VPH, crescimento).
-- Compatível com Supabase (Postgres 15+) e com o Postgres embutido (PGlite).

create table if not exists channels (
  channel_id            text primary key,
  title                 text not null,
  handle                text,
  description           text,
  avatar_url            text,
  banner_url            text,
  country               text,
  default_language      text,
  created_at_yt         timestamptz,          -- data de criação do canal no YouTube
  uploads_playlist_id   text,
  subs                  bigint,
  subs_hidden           boolean not null default false,
  total_views           bigint,
  video_count           integer,
  status                text not null default 'active',  -- active | gone
  discovered_via        text,                 -- manual | import | search | related | extension
  added_at              timestamptz not null default now(),
  last_refreshed_at     timestamptz,
  videos_listed_at      timestamptz,          -- última leitura da playlist de uploads
  -- métricas derivadas (recalculadas pelo worker)
  median_views_long     double precision,
  median_views_short    double precision,
  baseline_sample_long  integer not null default 0,
  baseline_sample_short integer not null default 0,
  first_video_at        timestamptz,          -- só quando o histórico coletado está completo
  last_video_at         timestamptz,
  age_days              double precision,
  age_source            text,                 -- first_video | channel_created
  upload_interval_days  double precision,     -- mediana do intervalo entre uploads recentes
  uploads_last_30d      integer,
  max_outlier_30d       double precision,
  subs_growth_7d        bigint,
  subs_growth_30d       bigint,
  views_growth_7d       bigint,
  views_growth_30d      bigint,
  metrics_updated_at    timestamptz
);

create index if not exists channels_due_idx on channels (status, last_refreshed_at nulls first);
create index if not exists channels_handle_idx on channels (lower(handle));

create table if not exists channel_snapshots (
  channel_id  text not null references channels (channel_id) on delete cascade,
  taken_at    timestamptz not null,
  subs        bigint,
  total_views bigint,
  video_count integer,
  primary key (channel_id, taken_at)
);

create table if not exists videos (
  video_id               text primary key,
  channel_id             text not null references channels (channel_id) on delete cascade,
  title                  text not null,
  description            text,
  published_at           timestamptz not null,
  duration_sec           integer,
  is_short               boolean not null default false,
  live_status            text,                -- none | live | upcoming
  thumb_url              text,
  tags                   jsonb not null default '[]'::jsonb,
  category_id            text,
  default_audio_language text,
  views                  bigint,
  likes                  bigint,
  comments               bigint,
  last_refreshed_at      timestamptz,
  -- métricas derivadas
  outlier                double precision,    -- views / mediana do canal (long ou short)
  vph                    double precision,    -- views/hora medidas entre dois snapshots
  vph_lifetime           double precision,    -- views / horas desde a publicação (estimativa)
  metrics_updated_at     timestamptz
);

create index if not exists videos_channel_pub_idx on videos (channel_id, published_at desc);
create index if not exists videos_outlier_idx on videos (published_at desc, outlier desc);

create table if not exists video_snapshots (
  video_id  text not null references videos (video_id) on delete cascade,
  taken_at  timestamptz not null,
  views     bigint,
  likes     bigint,
  comments  bigint,
  primary key (video_id, taken_at)
);

-- Unidades gastas da YouTube Data API por dia (o dia da cota vira à meia-noite do Pacífico).
create table if not exists quota_ledger (
  day        date primary key,
  units_used integer not null default 0,
  exhausted  boolean not null default false
);

-- Parâmetros ajustáveis (sobrescrevem DEFAULT_RULES em packages/core/src/rules.ts).
create table if not exists rules (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- No Supabase, bloqueia acesso via API pública (anon/authenticated) até existirem policies.
-- O worker conecta direto no Postgres e não é afetado.
alter table channels          enable row level security;
alter table channel_snapshots enable row level security;
alter table videos            enable row level security;
alter table video_snapshots   enable row level security;
alter table quota_ledger      enable row level security;
alter table rules             enable row level security;
