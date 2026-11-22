-- Alertas: vídeo muito acima do normal em canal acompanhado e resumo semanal da base.
-- A entrega (Telegram ou webhook) é opcional; sem configuração os alertas ficam só no painel.
create table if not exists alerts (
  id         bigserial primary key,
  kind       text not null check (kind in ('outlier', 'weekly')),
  key        text not null unique,
  title      text not null,
  body       text not null,
  url        text,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  seen_at    timestamptz,
  sent_at    timestamptz,
  send_error text
);
create index if not exists alerts_created_idx on alerts (created_at desc);
alter table alerts enable row level security;
