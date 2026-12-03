-- Canais removidos da base a pedido do usuário (emissoras, grandes mídias, notícias).
-- Ficam aqui para nenhuma descoberta trazê-los de volta.
create table if not exists blocked_channels (
  channel_id text primary key,
  title      text,
  reason     text not null,
  blocked_at timestamptz not null default now()
);
