create table if not exists free_ai_settings (
 id integer primary key check(id=1),
 model text not null default 'openrouter/free' check(model='openrouter/free' or model ~ '^[A-Za-z0-9._/-]+:free$'),
 daily_limit integer not null default 40 check(daily_limit between 1 and 50),
 batch_limit integer not null default 3 check(batch_limit between 1 and 5),
 updated_at timestamptz not null default now()
);
insert into free_ai_settings(id) values(1) on conflict do nothing;
alter table free_ai_settings enable row level security;
create table if not exists free_ai_requests (
 day date primary key,
 requests_used integer not null default 0 check(requests_used>=0),
 last_request_at timestamptz,
 blocked boolean not null default false
);
alter table free_ai_requests enable row level security;
-- Custo estimado por tarifa vigente/limite do provedor, não um comprovante de faturamento.
alter table ai_usage add column if not exists estimated_cost_usd double precision;
