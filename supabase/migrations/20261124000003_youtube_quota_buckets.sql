-- Ledger separado do histórico misto. O código considera o histórico legado
-- como limite superior conservador: unidades gerais antigas + floor(total/100) buscas.
-- Não apagar nem reinterpretar retroativamente quota_ledger.
create table if not exists youtube_quota_buckets (
 day date not null,
 bucket text not null check(bucket in ('general','search')),
 units_used integer not null default 0 check(units_used>=0),
 exhausted boolean not null default false,
 primary key(day,bucket)
);
alter table youtube_quota_buckets enable row level security;

-- NULL identifica execuções antigas com contabilidade mista.
alter table discovery_runs add column if not exists search_calls_used integer;
