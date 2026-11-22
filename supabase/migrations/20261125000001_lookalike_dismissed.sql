-- "Achar parecidos": canais que o usuário descartou não voltam nas sugestões.
create table if not exists lookalike_dismissed (
  channel_id text primary key references channels(channel_id) on delete cascade,
  dismissed_at timestamptz not null default now()
);
alter table lookalike_dismissed enable row level security;
