-- Quantos canais da base são parecidos com cada um, calculado pela rotina diária (`worker similar-counts`).
-- As listas só leem este número: montar o índice de semelhança a cada abertura levava mais de um minuto.
alter table channels add column if not exists similar_count integer;
alter table channels add column if not exists similar_counted_at timestamptz;
