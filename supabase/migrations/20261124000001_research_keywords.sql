create table if not exists research_saved_keywords (
  term text primary key check(length(term) between 1 and 200),
  created_at timestamptz not null default now()
);
alter table research_saved_keywords enable row level security;
