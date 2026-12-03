-- Varredura de monetização (03/12/2026): por canal, requisitos do Programa de Parcerias e RPM estimados.
-- Tudo é estimativa (o YouTube não publica horas assistidas nem receita de canais alheios).
create table if not exists channel_ypp (
  channel_id        text primary key references channels(channel_id) on delete cascade,
  status            text not null check (status in ('monetized', 'eligible', 'likely', 'near', 'far', 'unknown')),
  subs              bigint,
  watch_hours_low   integer not null,
  watch_hours_mid   integer not null,
  watch_hours_high  integer not null,
  hours_source      text not null,
  shorts_views_90d  bigint not null,
  uploads_90d       integer not null,
  long_uploads_12m  integer not null,
  median_views_long numeric,
  entry_tier        boolean not null,
  partial           boolean not null,
  rpm_min           numeric not null,
  rpm_max           numeric not null,
  rpm_source        text not null,
  monthly_views     bigint,
  earnings_min      numeric,
  earnings_max      numeric,
  reasons           jsonb not null default '[]',
  computed_at       timestamptz not null default now()
);
alter table channel_ypp enable row level security;
create index if not exists channel_ypp_status_idx on channel_ypp (status, earnings_max desc nulls last);
