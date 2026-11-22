create table if not exists daily_radar (
  id int primary key check (id = 1),
  enabled boolean not null default true,
  channel_limit int not null default 20 check (channel_limit between 2 and 50),
  lease uuid,
  started_at timestamptz,
  completed_at timestamptz,
  completed_day date,
  last_error text,
  scanned int not null default 0,
  channel_ids jsonb not null default '[]',
  video_ids jsonb not null default '[]'
);
alter table daily_radar enable row level security;
insert into daily_radar (id) values (1) on conflict do nothing;
