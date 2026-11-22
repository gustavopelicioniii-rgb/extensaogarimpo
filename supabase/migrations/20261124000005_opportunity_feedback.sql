-- Preferências pessoais por tema/idioma/origem, não por posição ou referência temporária.
-- Sem votos acumulados: reenviar uma ação atualiza a mesma linha.
create table if not exists opportunity_feedback (
  opportunity_key text primary key check (char_length(opportunity_key) between 1 and 1000),
  action text not null check (action in ('saved','dismissed','interested')),
  reason text check (reason is null or char_length(reason) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table opportunity_feedback enable row level security;
