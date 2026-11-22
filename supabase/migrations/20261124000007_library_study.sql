-- Estudo privado de referências já salvas. Não altera favoritos ou coleções.
-- Sem FK polimórfica: a referência pode vir de um bookmark externo ou de uma pasta.
-- Os dados ficam preservados se a referência for removida e salva novamente.
create table if not exists library_study_items (
  kind text not null check (kind in ('video', 'channel')),
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (kind, id),
  check (jsonb_typeof(data) = 'object'),
  check (not (data ? 'note') or (jsonb_typeof(data->'note') = 'string' and length(data->>'note') <= 10000)),
  check (not (data ? 'tags') or (jsonb_typeof(data->'tags') = 'array' and jsonb_array_length(data->'tags') <= 50)),
  check (not (data ? 'excerpts') or (jsonb_typeof(data->'excerpts') = 'array' and jsonb_array_length(data->'excerpts') <= 100))
);
alter table library_study_items enable row level security;
