-- Fase 3: classificação com IA (sem rosto, nicho, formato) e moldes de título.

alter table channels add column if not exists is_faceless          boolean;
alter table channels add column if not exists faceless_confidence  double precision;
alter table channels add column if not exists faceless_source      text;      -- ai | manual
alter table channels add column if not exists presenter            text;      -- sem_apresentador | narracao_voz | avatar_animado | rosto_aparece | incerto
alter table channels add column if not exists faceless_reason      text;
alter table channels add column if not exists subniche             text;
alter table channels add column if not exists content_format       text;
alter table channels add column if not exists ai_summary           text;
alter table channels add column if not exists ai_language          text;
alter table channels add column if not exists ai_classified_at     timestamptz;
alter table channels add column if not exists ai_model             text;
alter table channels add column if not exists ai_error             text;
create index if not exists channels_faceless_idx on channels (is_faceless);

alter table videos add column if not exists title_template    text;
alter table videos add column if not exists title_trigger     text;
alter table videos add column if not exists title_theme       text;
alter table videos add column if not exists title_analyzed_at timestamptz;
create index if not exists videos_template_idx on videos (lower(title_template));

-- Consumo da API do Claude por dia e modelo (para estimar custo e respeitar o orçamento diário).
create table if not exists ai_usage (
  day            date not null,
  model          text not null,
  requests       integer not null default 0,
  input_tokens   bigint not null default 0,
  output_tokens  bigint not null default 0,
  primary key (day, model)
);

alter table ai_usage enable row level security;
