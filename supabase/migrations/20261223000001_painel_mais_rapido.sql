-- Painel mais rápido com a base grande (300 mil vídeos).
-- Limpeza automática com 2% de linhas mudadas (o padrão, 20%, deixava as leituras só pelo índice abrindo a tabela).
alter table videos set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.05);
-- Outliers do dia: só os vídeos longos que estouraram, já em ordem.
create index if not exists videos_top_idx on videos (outlier desc) include (video_id, channel_id, published_at)
  where not is_short and outlier >= 2;
-- Moldes: só os vídeos com molde de título (uma fração mínima da tabela).
create index if not exists videos_molds_idx on videos (published_at desc) where title_template is not null;
