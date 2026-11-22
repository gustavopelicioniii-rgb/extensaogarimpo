-- Estimativa de ganhos: RPM próprio por nicho (vídeos longos, US$ por mil views) e
-- conferência de anúncios feita pela extensão nos vídeos recentes de cada canal.
alter table niches add column if not exists rpm_min numeric;
alter table niches add column if not exists rpm_max numeric;

create table if not exists channel_monetization (
  channel_id      text primary key references channels(channel_id) on delete cascade,
  videos_checked  integer not null check (videos_checked >= 0),
  videos_with_ads integer not null check (videos_with_ads >= 0 and videos_with_ads <= videos_checked),
  membership      boolean not null default false,
  checked_at      timestamptz not null default now()
);
alter table channel_monetization enable row level security;
