alter table videos add column if not exists local_title_analyzed_at timestamptz;

create table if not exists production_transcripts (
  video_id text primary key,
  transcript text not null,
  source text not null check (source in ('youtube', 'manual', 'openai')),
  updated_at timestamptz not null default now()
);
