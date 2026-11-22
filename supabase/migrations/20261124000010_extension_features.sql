-- Interruptores dos recursos da extensão, compartilhados entre o painel e o menu da extensão.
create table if not exists extension_features (
  id text primary key default 'default' check (id = 'default'),
  features jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table extension_features enable row level security;
