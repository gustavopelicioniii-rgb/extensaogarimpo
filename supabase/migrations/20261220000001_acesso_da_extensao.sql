-- Acessos da extensão do Chrome: cada navegador conectado tem o seu e todos podem ser cancelados no painel.
-- Guarda só o resumo (SHA-256); o código em si fica apenas na extensão.
create table if not exists extension_tokens (
  token_hash   text primary key,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
alter table extension_tokens enable row level security;
