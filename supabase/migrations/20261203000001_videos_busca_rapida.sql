-- Busca de vídeos mais rápida (03/12/2026): a lista lia 40 mil linhas inteiras (com descrição e tags) para mostrar 10.
-- Índice enxuto com as colunas de filtro e ordenação (lista de vídeos e oportunidades): filtrar, contar e ordenar sem abrir a linha do vídeo.
create index if not exists videos_pub_slim_idx on videos (published_at desc)
  include (video_id, channel_id, is_short, views, outlier, vph, vph_lifetime, duration_sec, live_status, last_refreshed_at);

-- Busca por palavra no título com índice de trigramas, quando a extensão existe (Supabase sim; banco de teste pode não ter).
do $$
begin
  begin
    create extension if not exists pg_trgm;
  exception when others then
    raise notice 'pg_trgm indisponível: busca por palavra segue sem índice';
  end;
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    execute 'create index if not exists videos_title_trgm_idx on videos using gin (title gin_trgm_ops)';
    execute 'create index if not exists channels_title_trgm_idx on channels using gin (title gin_trgm_ops)';
  end if;
end $$;
