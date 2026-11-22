create table if not exists discovery_bookmarks (
  kind text not null check (kind in ('video','channel')),
  id text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (kind,id)
);
alter table discovery_bookmarks enable row level security;
