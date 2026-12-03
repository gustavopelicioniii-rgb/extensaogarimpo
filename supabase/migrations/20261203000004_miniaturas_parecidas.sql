-- Miniaturas parecidas (03/12/2026): vetor visual CLIP ViT-B/32 de cada miniatura, calculado no PC (grátis).
-- 512 valores int8 (512 bytes) por vídeo; a busca compara em memória no servidor.
create table if not exists thumb_embeddings (
  video_id   text primary key references videos(video_id) on delete cascade,
  model      text not null default 'clip-vit-b32',
  embedding  bytea check (embedding is null or octet_length(embedding) = 512),
  error      text,
  created_at timestamptz not null default now()
);
alter table thumb_embeddings enable row level security;
