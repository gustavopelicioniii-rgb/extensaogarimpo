-- "Seus canais acharam": qual canal da base levou a cada canal descoberto.
alter table channels add column if not exists found_by_channel_id text references channels (channel_id) on delete set null;
create index if not exists channels_found_by_idx on channels (found_by_channel_id);
create index if not exists channels_added_idx on channels (added_at desc);
