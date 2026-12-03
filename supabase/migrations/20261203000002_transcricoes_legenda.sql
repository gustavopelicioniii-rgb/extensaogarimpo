-- Transcrição automática pela legenda do YouTube (03/12/2026): grátis, sem baixar o vídeo.
-- O texto fica em production_transcripts (source 'youtube'); aqui só o idioma e o controle de tentativas,
-- para não insistir em vídeo sem legenda e repetir só o que falhou por erro passageiro.
alter table production_transcripts add column if not exists language text;
alter table production_transcripts add column if not exists caption_kind text check (caption_kind in ('manual', 'auto'));

create table if not exists transcript_attempts (
  video_id     text primary key references videos(video_id) on delete cascade,
  status       text not null check (status in ('ok', 'no_captions', 'error')),
  tries        integer not null default 1 check (tries >= 1),
  error        text,
  attempted_at timestamptz not null default now()
);
alter table transcript_attempts enable row level security;
create index if not exists transcript_attempts_retry_idx on transcript_attempts (status, attempted_at);
