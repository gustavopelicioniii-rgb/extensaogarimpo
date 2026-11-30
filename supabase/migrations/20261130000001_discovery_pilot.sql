create table if not exists discovery_pilot (
  id integer primary key check (id = 1),
  started_day date not null
);
create table if not exists discovery_pilot_rounds (
  day date primary key,
  started_at timestamptz not null,
  finished_at timestamptz,
  classified integer not null default 0,
  classification_note text,
  error text
);
alter table discovery_runs add column if not exists pilot_day date references discovery_pilot_rounds(day);
alter table discovery_runs add column if not exists pilot_language text;
alter table discovery_runs add column if not exists pilot_topic text;
create index if not exists discovery_runs_pilot_day_idx on discovery_runs(pilot_day) where pilot_day is not null;
alter table discovery_pilot enable row level security;
alter table discovery_pilot_rounds enable row level security;
