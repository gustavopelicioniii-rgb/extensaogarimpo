-- Diário de avaliações: append-only pelo backend. Nunca promove legado a prova por vídeo.
create table if not exists channel_assessments (
  id bigserial primary key,
  channel_id text not null references channels(channel_id) on delete cascade,
  facet text not null check (facet in ('faceless', 'language', 'niche')),
  value jsonb not null,
  status text not null check (status in ('unknown', 'inferred', 'verified', 'released')),
  source text not null check (length(trim(source)) > 0),
  method text not null check (method in (
    'titles_only', 'thumbnails', 'video_sample', 'audio_metadata',
    'manual_review', 'manual_release', 'legacy_import'
  )),
  model text,
  method_version text not null default '1',
  assessed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence double precision check (confidence >= 0 and confidence <= 1),
  reason text not null check (length(trim(reason)) > 0),
  evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence) = 'array'),
  reviewed_by text,
  check ((facet = 'faceless' and jsonb_typeof(value) in ('boolean', 'null'))
    or (facet in ('language', 'niche') and jsonb_typeof(value) in ('string', 'null'))),
  check (status not in ('unknown','released') or value = 'null'::jsonb),
  check (status <> 'verified' or (method in ('video_sample', 'manual_review') and jsonb_array_length(evidence) > 0)),
  check (facet <> 'faceless' or method <> 'titles_only' or (value = 'null'::jsonb and status = 'unknown')),
  check ((method = 'manual_release') = (status = 'released')),
  check (method not in ('manual_review', 'manual_release') or (reviewed_by is not null and length(trim(reviewed_by)) > 0)),
  check (facet <> 'faceless' or status <> 'verified' or jsonb_path_exists(evidence, '$[*] ? (@.kind == "video")')),
  check (facet <> 'language' or value='null'::jsonb or
    (method in ('audio_metadata','manual_review') and source='youtube.videos.snippet.defaultAudioLanguage' and status='inferred'))
);
create index if not exists channel_assessments_history_idx on channel_assessments(channel_id, id desc);
create index if not exists channel_assessments_current_idx on channel_assessments(channel_id, facet, id desc);
create unique index if not exists channel_assessments_legacy_idx on channel_assessments(channel_id,facet) where method='legacy_import';
alter table channel_assessments enable row level security;

-- Preserve o valor original nos canais. O diário o identifica como legado sem evidência verificável.
insert into channel_assessments(channel_id, facet, value, status, source, method, model,
  assessed_at, confidence, reason, evidence, reviewed_by)
select channel_id, 'faceless', to_jsonb(is_faceless), 'inferred', 'channels.legacy_classification',
  'legacy_import', ai_model, coalesce(ai_classified_at, now()),
  case when faceless_confidence between 0 and 1 then faceless_confidence else null end,
  'Classificação anterior sem amostra verificável; não confirma presença ou ausência de apresentador.',
  jsonb_build_array(jsonb_build_object('kind', 'legacy', 'source', 'channels',
    'field', 'is_faceless', 'value', is_faceless, 'previousSource', faceless_source,
    'previousReason', faceless_reason, 'previousClassifiedAt', ai_classified_at)),
  case when faceless_source='manual' then 'legacy_manual_flow' else null end
from channels where is_faceless is not null on conflict do nothing;

insert into channel_assessments(channel_id, facet, value, status, source, method, model,
  assessed_at, confidence, reason, evidence)
select c.channel_id, 'niche', to_jsonb(n.name), 'inferred', 'channels.niche_id', 'legacy_import',
  c.ai_model, coalesce(c.ai_classified_at, now()), null,
  'Nicho anteriormente atribuído; método e referências originais não disponíveis.',
  jsonb_build_array(jsonb_build_object('kind', 'legacy', 'source', 'channels.niche_id', 'value', n.name))
from channels c join niches n on n.id = c.niche_id on conflict do nothing;

-- Idioma sugerido por IA/texto não equivale ao idioma do áudio.
insert into channel_assessments(channel_id, facet, value, status, source, method, model,
  assessed_at, confidence, reason, evidence)
select channel_id, 'language', 'null'::jsonb, 'unknown', 'channels.ai_language', 'legacy_import',
  ai_model, coalesce(ai_classified_at, now()), null,
  'Idioma legado da IA não verificado por metadados de áudio.',
  jsonb_build_array(jsonb_build_object('kind', 'legacy', 'source', 'channels.ai_language', 'value', ai_language))
from channels where nullif(trim(ai_language), '') is not null on conflict do nothing;
