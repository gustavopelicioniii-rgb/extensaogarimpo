create table if not exists research_saved_searches (
 id text primary key,
 name text not null check(length(name) between 1 and 80),
 criteria jsonb not null,
 created_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now()
);
alter table research_saved_searches enable row level security;
