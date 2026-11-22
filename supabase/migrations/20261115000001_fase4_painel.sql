-- Fase 4: painel web (pastas, notas).

create table if not exists folders (
  id         serial primary key,
  name       text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists folders_name_uniq on folders (lower(name));

create table if not exists folder_channels (
  folder_id  integer not null references folders (id) on delete cascade,
  channel_id text not null references channels (channel_id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (folder_id, channel_id)
);
create index if not exists folder_channels_channel_idx on folder_channels (channel_id);

create table if not exists channel_notes (
  id         serial primary key,
  channel_id text not null references channels (channel_id) on delete cascade,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists channel_notes_channel_idx on channel_notes (channel_id, created_at desc);

alter table folders         enable row level security;
alter table folder_channels enable row level security;
alter table channel_notes   enable row level security;
