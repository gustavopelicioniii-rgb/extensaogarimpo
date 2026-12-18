-- Idioma de cada canal, calculado pela rotina diária (`worker channel-languages`): o rótulo, ou o idioma de
-- áudio mais comum entre os vídeos. Os filtros de idioma leem esta coluna; calcular na hora levava quase 1 minuto.
alter table channels add column if not exists language text;
