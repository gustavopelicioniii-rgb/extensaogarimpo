import { estimateCostUsd } from "@minerador/core";
import type { Db } from "./client";
import { audioMetadataAssessment, recordChannelAssessments, saveManualAssessment,
  type AssessmentEvidence, type AudioMetadataVideo } from "./assessment-repo";

const json = (value: unknown) => JSON.stringify(value);

/* ------------------------------------------------------------------ uso e custo */

export const usageDay = (d: Date) => d.toISOString().slice(0, 10);

export async function addAiUsage(db: Db, at: Date, model: string, inputTokens: number, outputTokens: number, costUsd?: number): Promise<void> {
  await db.query(
    `insert into ai_usage (day, model, requests, input_tokens, output_tokens, estimated_cost_usd) values ($1, $2, 1, $3, $4, $5)
     on conflict (day, model) do update set requests = ai_usage.requests + 1,
       input_tokens = ai_usage.input_tokens + excluded.input_tokens,
       output_tokens = ai_usage.output_tokens + excluded.output_tokens,
       estimated_cost_usd = case when ai_usage.estimated_cost_usd is null or excluded.estimated_cost_usd is null then null else ai_usage.estimated_cost_usd+excluded.estimated_cost_usd end`,
    [usageDay(at), model, inputTokens, outputTokens, costUsd ?? estimateCostUsd(model,inputTokens,outputTokens)],
  );
}

export interface UsageRow {
  day: string;
  model: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
}

export async function aiUsageSince(db: Db, since: Date): Promise<UsageRow[]> {
  const { rows } = await db.query<Omit<UsageRow, "cost_usd" | "day"> & { day: string | Date;estimated_cost_usd:number|null }>(
    "select day::text as day, model, requests, input_tokens, output_tokens, estimated_cost_usd from ai_usage where day >= $1 order by day desc, model",
    [usageDay(since)],
  );
  return rows.map((r) => ({
    ...r,
    day: String(r.day),
    input_tokens: Number(r.input_tokens),
    output_tokens: Number(r.output_tokens),
    cost_usd: r.estimated_cost_usd == null ? estimateCostUsd(r.model, Number(r.input_tokens), Number(r.output_tokens)) : Number(r.estimated_cost_usd),
  }));
}

/** Custo estimado do dia (modelos sem preço conhecido contam 0). */
export async function aiCostOn(db: Db, at: Date): Promise<number> {
  const rows = await aiUsageSince(db, at);
  return rows.filter((r) => r.day === usageDay(at)).reduce((sum, r) => sum + (r.cost_usd ?? 0), 0);
}

/* ------------------------------------------------------------------ classificação de canal */

export interface ClassificationInput {
  channel_id: string;
  title: string;
  handle: string | null;
  description: string | null;
  avatar_url: string | null;
  niche_id: number | null;
  faceless_source: string | null;
  niche_review_locked?: boolean;
  videos: (AudioMetadataVideo & { title: string; is_short: boolean; thumb_url: string | null })[];
}

export async function loadClassificationInput(db: Db, channelId: string): Promise<ClassificationInput | null> {
  const ch = await db.query<Omit<ClassificationInput, "videos">>(
    `select channel_id,title,handle,description,avatar_url,niche_id,faceless_source,
      coalesce((select method from channel_assessments a where a.channel_id=channels.channel_id
        and facet='niche' and method in ('manual_review','manual_release') order by id desc limit 1)='manual_review',false) as niche_review_locked
     from channels where channel_id=$1`,
    [channelId],
  );
  const row = ch.rows[0];
  if (!row) return null;
  const vids = await db.query<ClassificationInput["videos"][number]>(
    `select video_id,title,is_short,thumb_url,published_at,default_audio_language,description,live_status,last_refreshed_at
     from videos where channel_id=$1 order by published_at desc,video_id limit 20`,
    [channelId],
  );
  return { ...row, videos: vids.rows };
}

/** Canais ainda não classificados (ou todos, com `force`), mais promissores primeiro. */
export async function channelsToClassify(db: Db, limit: number, force: boolean): Promise<string[]> {
  const { rows } = await db.query<{ channel_id: string }>(
    `select channel_id from channels
     where status = 'active' and ($2::boolean or ai_classified_at is null)
       and exists (select 1 from videos v where v.channel_id = channels.channel_id)
     order by max_outlier_30d desc nulls last, added_at desc
     limit $1`,
    [limit, force],
  );
  return rows.map((r) => r.channel_id);
}

export interface ClassificationRow {
  isFaceless: boolean | null;
  confidence: number | null;
  presenter: string;
  reason: string;
  subniche: string;
  contentFormat: string;
  summary: string;
  /** Compatibilidade com chamadores antigos: a resposta textual da IA é ignorada para idioma. */
  language: string | null;
}

export interface ClassificationEvidence {
  method: "titles_only" | "thumbnails";
  evidence: AssessmentEvidence[];
  videos: readonly AudioMetadataVideo[];
  niche: string;
}

/** Grava a classificação. Rosto não sobrescreve correção manual; nicho só preenche vazio. */
export async function saveClassification(
  db: Db,
  channelId: string,
  c: ClassificationRow,
  nicheId: number | null,
  model: string,
  at: Date,
  context?: ClassificationEvidence,
): Promise<void> {
  // A ausência de contexto significa texto, nunca uma observação real de apresentador.
  const visual = context?.method === "thumbnails" && context.evidence.some(e => e.kind === "thumbnail" || e.kind === "avatar");
  const isFaceless = visual && c.presenter !== "incerto" ? c.isFaceless : null;
  const confidence = isFaceless === null ? null : c.confidence;
  const reason = visual ? c.reason : "Somente texto disponível; presença ou ausência de apresentador indeterminada.";
  const language = audioMetadataAssessment(context?.videos ?? [], at);
  await recordChannelAssessments(db, channelId, [
    { facet: "faceless", value: isFaceless, status: isFaceless === null ? "unknown" : "inferred",
      source: "channel_classifier", method: visual ? "thumbnails" : "titles_only", model,
      methodVersion: "2", assessedAt: at.toISOString(), confidence, reason, evidence: context?.evidence ?? [] },
    { facet: "niche", value: context?.niche.trim() || null, status: context?.niche.trim() ? "inferred" : "unknown",
      source: "channel_classifier", method: visual ? "thumbnails" : "titles_only", model,
      methodVersion: "2", assessedAt: at.toISOString(), confidence: null,
      reason: "Tema inferido a partir da amostra de títulos e, quando disponíveis, capas; não mede demanda de mercado.",
      evidence: context?.evidence ?? [] },
    language,
  ]);
  await db.query(
    `update channels set
       is_faceless         = case when faceless_source = 'manual' then is_faceless else $2 end,
       faceless_confidence = case when faceless_source = 'manual' then faceless_confidence else $3 end,
       faceless_source     = case when faceless_source = 'manual' then 'manual' else 'ai' end,
       presenter = case when faceless_source='manual' then presenter else $4 end,
       faceless_reason = case when faceless_source='manual' then faceless_reason else $5 end,
       subniche = $6, content_format = $7, ai_summary = $8,
       ai_language = case when (select method from channel_assessments a where a.channel_id=channels.channel_id
         and facet='language' and method in ('manual_review','manual_release') order by id desc limit 1)='manual_review'
         then ai_language else $9 end,
       niche_id = case when (select method from channel_assessments a where a.channel_id=channels.channel_id
         and facet='niche' and method in ('manual_review','manual_release') order by id desc limit 1)='manual_review'
         then niche_id else coalesce(niche_id, $10) end, ai_model = $11,
       ai_classified_at = $12::timestamptz, ai_error = null
     where channel_id = $1`,
    [channelId, isFaceless, confidence, isFaceless === null ? "incerto" : c.presenter, reason, c.subniche,
      c.contentFormat, c.summary, language.value, nicheId, model, at.toISOString()],
  );
}

export async function saveClassificationError(db: Db, channelId: string, error: string, at: Date): Promise<void> {
  await db.query("update channels set ai_error = $2, ai_classified_at = $3::timestamptz where channel_id = $1", [
    channelId,
    error.slice(0, 500),
    at.toISOString(),
  ]);
}

/** Correção manual: true/false trava o valor; null devolve a decisão para a IA. */
export async function setFacelessManual(db: Db, channelId: string, value: boolean | null): Promise<void> {
  await saveManualAssessment(db, { channelId, facet: "faceless", value,
    action: value === null ? "release" : "set", reviewedBy: "legacy_manual_flow",
    reason: "Correção pelo fluxo legado; motivo original e amostra de vídeo não informados." }, new Date());
}

export interface ReviewRow {
  channel_id: string;
  title: string;
  handle: string | null;
  is_faceless: boolean | null;
  faceless_confidence: number | null;
  presenter: string | null;
  faceless_reason: string | null;
  subs: number | null;
  max_outlier_30d: number | null;
}

export async function channelsForReview(db: Db, maxConfidence: number, limit: number): Promise<ReviewRow[]> {
  const { rows } = await db.query<ReviewRow>(
    `select channel_id, title, handle, is_faceless, faceless_confidence, presenter, faceless_reason, subs, max_outlier_30d
     from channels
     where status = 'active' and faceless_source = 'ai' and (faceless_confidence is null or faceless_confidence < $1)
     order by max_outlier_30d desc nulls last limit $2`,
    [maxConfidence, limit],
  );
  return rows;
}

/* ------------------------------------------------------------------ moldes de título */

export interface TitleRow {
  video_id: string;
  title: string;
  outlier: number | null;
}

export async function titlesToAnalyze(db: Db, minOutlier: number, limit: number, nicheId?: number | null): Promise<TitleRow[]> {
  const { rows } = await db.query<TitleRow>(
    `select v.video_id, v.title, v.outlier from videos v join channels c using (channel_id)
     where c.status = 'active' and v.title_analyzed_at is null and v.outlier >= $1
       and ($3::int is null or c.niche_id = $3::int)
     order by v.outlier desc limit $2`,
    [minOutlier, limit, nicheId ?? null],
  );
  return rows;
}

export interface TitleAnalysis {
  video_id: string;
  template: string | null;
  trigger: string | null;
  theme: string | null;
}

export async function saveTitleAnalyses(db: Db, rows: TitleAnalysis[], at: Date): Promise<void> {
  if (!rows.length) return;
  await db.query(
    `update videos v set title_template = x.template, title_trigger = x.trigger, title_theme = x.theme,
            title_analyzed_at = $2::timestamptz
     from jsonb_to_recordset($1::jsonb) as x(video_id text, template text, trigger text, theme text)
     where v.video_id = x.video_id`,
    [json(rows), at.toISOString()],
  );
}

export interface MoldRow {
  template: string;
  videos: number;
  channels: number;
  avg_outlier: number;
  max_outlier: number;
  trigger: string | null;
  examples: { t: string; o: number | null; id: string }[];
}

export async function listMolds(
  db: Db,
  f: { since: Date; minCount: number; limit: number; nicheId?: number | null },
): Promise<MoldRow[]> {
  const { rows } = await db.query<MoldRow>(
    `select min(v.title_template) as template, count(*)::int as videos, count(distinct v.channel_id)::int as channels,
            avg(v.outlier) as avg_outlier, max(v.outlier) as max_outlier,
            mode() within group (order by v.title_trigger) as trigger,
            json_agg(json_build_object('t', v.title, 'o', v.outlier, 'id', v.video_id) order by v.outlier desc) as examples
     from videos v join channels c using (channel_id)
     where v.title_template is not null and v.published_at >= $1::timestamptz
       and ($4::int is null or c.niche_id = $4::int)
     group by lower(v.title_template)
     having count(*) >= $2
     order by avg(v.outlier) desc
     limit $3`,
    [f.since.toISOString(), f.minCount, f.limit, f.nicheId ?? null],
  );
  return rows.map((r) => ({ ...r, avg_outlier: Number(r.avg_outlier), max_outlier: Number(r.max_outlier), examples: r.examples.slice(0, 3) }));
}

/* ------------------------------------------------------------------ similaridade */

export interface ChannelDocRow {
  channel_id: string;
  title: string;
  subniche: string | null;
  content_format: string | null;
  niche_id: number | null;
  is_faceless: boolean | null;
  text: string | null;
}

/** Canais por consulta: a base inteira de uma vez passa do limite de 2 minutos do banco. */
const DOCUMENTS_BATCH = 500;

/** Texto de cada canal ativo: nome, subnicho, formato, títulos e tags dos 30 vídeos mais recentes. */
export async function channelDocuments(db: Db): Promise<ChannelDocRow[]> {
  const ids = (await db.query<{ channel_id: string }>("select channel_id from channels where status = 'active' order by channel_id")).rows.map((r) => r.channel_id);
  const docs: ChannelDocRow[] = [];
  for (let i = 0; i < ids.length; i += DOCUMENTS_BATCH) {
    const { rows } = await db.query<ChannelDocRow>(
      `select c.channel_id, c.title, c.subniche, c.content_format, c.niche_id, c.is_faceless,
              (select string_agg(r.title || ' ' || coalesce(r.tags::text, ''), ' ')
               from (select v.title, v.tags from videos v where v.channel_id = c.channel_id
                     order by v.published_at desc limit 30) r) as text
       from channels c where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`,
      [JSON.stringify(ids.slice(i, i + DOCUMENTS_BATCH))],
    );
    docs.push(...rows);
  }
  return docs;
}

/* ------------------------------------------------------------------ auditoria de rótulos */

export interface LabelAuditRow {
  channel_id: string;
  title: string;
  niche: string | null;
  subniche: string | null;
  content_format: string | null;
  video_titles: string[];
}

/** Canais ativos com os rótulos e os 4 títulos mais recentes, para `ai audit` conferir se batem. */
export async function channelsForLabelAudit(db: Db, nicheName?: string | null): Promise<LabelAuditRow[]> {
  const { rows } = await db.query<Omit<LabelAuditRow, "video_titles"> & { vt: string | null }>(
    `select c.channel_id, c.title, n.name as niche, c.subniche, c.content_format,
            (select string_agg(t.title, E'\n') from (
               select v.title from videos v where v.channel_id = c.channel_id and not v.is_short order by v.published_at desc limit 4) t) as vt
     from channels c left join niches n on n.id = c.niche_id
     where c.status = 'active' and ($1::text is null or lower(n.name) = lower($1))
     order by c.title`,
    [nicheName ?? null],
  );
  return rows.map(({ vt, ...r }) => ({ ...r, video_titles: vt ? vt.split("\n") : [] }));
}
