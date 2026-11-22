-- Estúdio de vídeo: projetos (roteiro, ajustes e cenas em JSON) e cache das buscas nos bancos de mídia.
create table if not exists studio_projects (
  id serial primary key,
  title text not null,
  script text not null default '',
  settings jsonb not null,
  scenes jsonb not null default '[]',
  render jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- O Pixabay exige guardar as respostas por 24 h; o Pexels limita 200 pedidos por hora.
create table if not exists studio_search_cache (
  key text primary key,
  response jsonb not null,
  fetched_at timestamptz not null default now()
);
create index if not exists studio_search_cache_fetched on studio_search_cache (fetched_at);

alter table studio_projects enable row level security;
alter table studio_search_cache enable row level security;
