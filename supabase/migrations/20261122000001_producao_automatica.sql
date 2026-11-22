-- Checkpoint da producao local; as cenas e os arquivos continuam no projeto.
alter table studio_projects add column if not exists production jsonb;
