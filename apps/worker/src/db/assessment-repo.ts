import { z } from "zod";
import { normalizeLanguage, summarizeSignals, type SignalVideo } from "../jobs/channel-signals";
import type { Db } from "./client";

export const AUDIO_METADATA_SOURCE = "youtube.videos.snippet.defaultAudioLanguage";
export const ASSESSMENT_FACETS = ["faceless", "language", "niche"] as const;
export const ASSESSMENT_METHODS = ["titles_only", "thumbnails", "video_sample", "audio_metadata", "manual_review", "manual_release", "legacy_import"] as const;
export type AssessmentFacet = typeof ASSESSMENT_FACETS[number];
export type AssessmentMethod = typeof ASSESSMENT_METHODS[number];
export type AssessmentStatus = "unknown" | "inferred" | "verified" | "released";

export const EvidenceSchema = z.object({
  kind: z.enum(["title", "thumbnail", "avatar", "channel_metadata", "video", "video_metadata", "manual_note", "legacy"]),
  source: z.string().trim().min(1).max(300),
  videoId: z.string().regex(/^[\w-]{11}$/).optional(),
  url: z.url().max(2000).refine(url => new URL(url).protocol === "https:").optional(),
  field: z.string().max(100).optional(),
  value: z.union([z.string().max(1500), z.boolean(), z.null()]).optional(),
  at: z.iso.datetime({ offset: true }).optional(),
  startSec: z.number().finite().nonnegative().optional(),
  endSec: z.number().finite().nonnegative().optional(),
}).strict().superRefine((e, ctx) => {
  if (["video", "video_metadata", "title", "thumbnail"].includes(e.kind) && !e.videoId)
    ctx.addIssue({ code: "custom", message: "A evidência precisa de videoId." });
  if (e.kind === "video" && e.startSec === undefined)
    ctx.addIssue({ code: "custom", message: "A amostra de vídeo precisa de startSec." });
  if (e.endSec !== undefined && (e.startSec === undefined || e.endSec <= e.startSec))
    ctx.addIssue({ code: "custom", message: "endSec deve ser maior que startSec." });
});
export type AssessmentEvidence = z.infer<typeof EvidenceSchema>;

const AssessmentInputSchema = z.object({
  facet: z.enum(ASSESSMENT_FACETS),
  value: z.union([z.boolean(), z.string().trim().min(1).max(150), z.null()]),
  status: z.enum(["unknown", "inferred", "verified", "released"]),
  source: z.string().trim().min(1).max(300),
  method: z.enum(ASSESSMENT_METHODS),
  methodVersion: z.string().trim().min(1).max(80).default("1"),
  model: z.string().trim().min(1).max(150).nullable().default(null),
  assessedAt: z.iso.datetime({ offset: true }),
  confidence: z.number().finite().min(0).max(1).nullable(),
  reason: z.string().trim().min(1).max(2500),
  evidence: z.array(EvidenceSchema).max(100),
  reviewedBy: z.string().trim().min(1).max(120).nullable().default(null),
}).superRefine((a, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: "custom", message });
  if (a.value !== null && (a.facet === "faceless" ? typeof a.value !== "boolean" : typeof a.value !== "string")) invalid("Tipo de valor incompatível com o atributo.");
  if ((a.status === "unknown" || a.status === "released") && a.value !== null) invalid("Estado indeterminado/liberado exige value null.");
  if ((a.method === "manual_release") !== (a.status === "released")) invalid("Liberação exige método e estado correspondentes.");
  if (a.method.startsWith("manual_") && !a.reviewedBy) invalid("Revisão precisa de responsável.");
  if (a.facet === "faceless" && a.method === "titles_only" && (a.value !== null || a.status !== "unknown")) invalid("Texto não determina rosto.");
  if (a.status === "verified" && (a.facet === "faceless"
    ? !["video_sample", "manual_review"].includes(a.method) || !a.evidence.some(e => e.kind === "video")
    : a.method !== "manual_review")) invalid("Verificação exige revisão e, para rosto, amostra de vídeo.");
  if (a.facet === "language" && a.value !== null) {
    if (typeof a.value !== "string" || normalizeLanguage(a.value) !== a.value) invalid("Idioma normalizado inválido.");
    if (a.source !== AUDIO_METADATA_SOURCE || !["audio_metadata", "manual_review"].includes(a.method) || a.status !== "inferred"
      || !a.evidence.some(e => e.kind === "video_metadata" && e.source === AUDIO_METADATA_SOURCE && e.field === "default_audio_language")) invalid("Idioma exige fonte explícita dos metadados de áudio; não equivale a áudio analisado.");
  }
});
export type AssessmentInput = z.input<typeof AssessmentInputSchema>;

interface AssessmentDbRow {
  id: number; channel_id: string; facet: AssessmentFacet; value: boolean | string | null;
  status: AssessmentStatus; source: string; method: AssessmentMethod; method_version: string;
  model: string | null; assessed_at: Date | string; recorded_at: Date | string;
  confidence: number | null; reason: string; evidence: AssessmentEvidence[]; reviewed_by: string | null;
}
export interface ChannelAssessment {
  id: number; channelId: string; facet: AssessmentFacet; value: boolean | string | null;
  status: AssessmentStatus; source: string; method: AssessmentMethod; methodVersion: string;
  model: string | null; assessedAt: string; recordedAt: string; confidence: number | null;
  reason: string; evidence: AssessmentEvidence[]; reviewedBy: string | null;
}
const iso = (d: Date | string) => new Date(d).toISOString();
function assessment(row: AssessmentDbRow): ChannelAssessment {
  return { id: Number(row.id), channelId: row.channel_id, facet: row.facet, value: row.value,
    status: row.status, source: row.source, method: row.method, methodVersion: row.method_version,
    model: row.model, assessedAt: iso(row.assessed_at), recordedAt: iso(row.recorded_at),
    confidence: row.confidence, reason: row.reason, evidence: row.evidence, reviewedBy: row.reviewed_by };
}

/** Um lote é inserido por uma instrução; nenhuma avaliação anterior é reescrita. */
export async function recordChannelAssessments(db: Db, channelId: string, entries: readonly AssessmentInput[]): Promise<ChannelAssessment[]> {
  if (!entries.length) return [];
  const parsed = entries.map(entry => AssessmentInputSchema.parse(entry));
  const videoIds = [...new Set(parsed.flatMap(a => a.evidence.flatMap(e => e.videoId ? [e.videoId] : [])))];
  if (videoIds.length) {
    const { rows } = await db.query("select video_id from videos where channel_id=$1 and video_id=any($2::text[])", [channelId, videoIds]);
    if (rows.length !== videoIds.length) throw new AssessmentValidationError("Evidência de vídeo inexistente ou pertencente a outro canal.");
  }
  const { rows } = await db.query<AssessmentDbRow>(
    `insert into channel_assessments(channel_id,facet,value,status,source,method,method_version,model,assessed_at,confidence,reason,evidence,reviewed_by)
     select $1, x->>'facet', x->'value', x->>'status', x->>'source', x->>'method', x->>'methodVersion', x->>'model',
       (x->>'assessedAt')::timestamptz, (x->>'confidence')::double precision, x->>'reason', x->'evidence', x->>'reviewedBy'
     from jsonb_array_elements($2::jsonb) x returning *`, [channelId, JSON.stringify(parsed)]);
  return rows.map(assessment);
}

/** Ordenação por ID de gravação, não por data declarada. Revisão permanece até liberação explícita. */
export async function currentChannelAssessments(db: Db, channelId?: string): Promise<ChannelAssessment[]> {
  const { rows } = await db.query<AssessmentDbRow>(
    `with manual as (
       select distinct on(channel_id,facet) channel_id,facet,id,method from channel_assessments
       where (method in ('manual_review','manual_release') or (method='legacy_import' and reviewed_by='legacy_manual_flow'))
         and ($1::text is null or channel_id=$1)
       order by channel_id,facet,id desc
     ) select distinct on(a.channel_id,a.facet) a.* from channel_assessments a
       left join manual m on m.channel_id=a.channel_id and m.facet=a.facet
     where ($1::text is null or a.channel_id=$1) and (
       (a.method not in ('manual_release','manual_review') and (m.method is null or m.method='manual_release'))
       or (a.id=m.id and m.method in ('manual_review','legacy_import'))
     )
     order by a.channel_id,a.facet,a.id desc`, [channelId ?? null]);
  return rows.map(assessment);
}

export async function listChannelAssessments(db: Db, channelId: string, limit = 50, beforeId?: number): Promise<ChannelAssessment[]> {
  const { rows } = await db.query<AssessmentDbRow>(
    `select * from channel_assessments where channel_id=$1 and ($2::bigint is null or id<$2)
     order by id desc limit $3`, [channelId, beforeId ?? null, Math.max(1, Math.min(101, limit))]);
  return rows.map(assessment);
}

export const ManualAssessmentSchema = z.object({
  channelId: z.string().regex(/^UC[\w-]{22}$/),
  facet: z.enum(ASSESSMENT_FACETS),
  action: z.enum(["set", "release"]).default("set"),
  value: z.union([z.boolean(), z.string().trim().min(1).max(150), z.null()]),
  reason: z.string().trim().min(5).max(2500),
  reviewedBy: z.string().trim().min(1).max(120),
  confidence: z.number().finite().min(0).max(1).nullable().default(null),
  evidence: z.array(EvidenceSchema).max(50).default([]),
}).strict().superRefine((a, ctx) => {
  if (a.action === "release" && a.value !== null) ctx.addIssue({ code: "custom", message: "Liberação exige value null." });
  if (a.value !== null && (a.facet === "faceless" ? typeof a.value !== "boolean" : typeof a.value !== "string"))
    ctx.addIssue({ code: "custom", message: "Tipo de valor incompatível com o atributo." });
  if (a.facet === "language" && a.value !== null && (typeof a.value !== "string" || normalizeLanguage(a.value) !== a.value))
    ctx.addIssue({ code: "custom", message: "Use código de idioma normalizado." });
});
export type ManualAssessmentRequest = z.input<typeof ManualAssessmentSchema>;

export interface AudioMetadataVideo extends SignalVideo {
  live_status?: string | null;
  last_refreshed_at?: Date | string | null;
}
export interface AudioLanguageSummary {
  value: string | null; status: "unknown" | "inferred"; source: typeof AUDIO_METADATA_SOURCE;
  method: "audio_metadata"; confidence: number | null; sampleSize: number; knownSamples: number;
  counts: Record<string, number>; videoIds: string[]; audioVerified: false;
}

/** Só metadados locais. Título, país, idioma do canal e texto de IA nunca viram idioma de áudio. */
export function summarizeAudioMetadata(videos: readonly AudioMetadataVideo[], at: Date): AudioLanguageSummary {
  const eligible = videos.filter(v => (!v.live_status || v.live_status === "none") && new Date(v.published_at).getTime() <= at.getTime())
    .sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime() || a.video_id.localeCompare(b.video_id)).slice(0, 10);
  const summary = summarizeSignals(eligible, "");
  const known = eligible.filter(v => normalizeLanguage(v.default_audio_language ?? "") !== null);
  return { value: summary.language, status: summary.language ? "inferred" : "unknown", source: AUDIO_METADATA_SOURCE,
    method: "audio_metadata", confidence: summary.language ? known.length / eligible.length : null,
    sampleSize: eligible.length, knownSamples: known.length, counts: summary.audioCounts,
    videoIds: known.map(v => v.video_id), audioVerified: false };
}

export function audioMetadataAssessment(videos: readonly AudioMetadataVideo[], at: Date): AssessmentInput {
  const summary = summarizeAudioMetadata(videos, at);
  const byId = new Map(videos.map(v => [v.video_id, v]));
  return { facet: "language", value: summary.value, status: summary.status, source: AUDIO_METADATA_SOURCE,
    method: "audio_metadata", model: null, assessedAt: at.toISOString(), confidence: summary.confidence,
    reason: summary.value ? `Consenso dos metadados de áudio em ${summary.knownSamples}/${summary.sampleSize} vídeos recentes; áudio não analisado.`
      : `Metadados insuficientes ou idiomas divergentes em ${summary.sampleSize} vídeos recentes; áudio não analisado.`,
    evidence: summary.videoIds.map(videoId => {
      const v = byId.get(videoId)!;
      return { kind: "video_metadata", videoId, source: AUDIO_METADATA_SOURCE, field: "default_audio_language",
        value: v.default_audio_language, ...(v.last_refreshed_at ? { at: iso(v.last_refreshed_at) } : {}) };
    }) };
}

export class AssessmentValidationError extends Error {}

/** Também usado pelo fluxo legado, que deve identificar explicitamente a ausência de motivo original. */
export async function saveManualAssessment(db: Db, request: ManualAssessmentRequest, at: Date): Promise<ChannelAssessment | null> {
  const input = ManualAssessmentSchema.parse(request);
  if (!(await db.query("select channel_id from channels where channel_id=$1", [input.channelId])).rows.length) return null;
  const ids = [...new Set(input.evidence.flatMap(e => e.videoId ? [e.videoId] : []))];
  if (ids.length) {
    const { rows } = await db.query<{ video_id: string; default_audio_language: string | null; duration_sec: number | null }>(
      "select video_id,default_audio_language,duration_sec from videos where channel_id=$1 and video_id=any($2::text[])", [input.channelId, ids]);
    if (rows.length !== ids.length) throw new AssessmentValidationError("A evidência precisa pertencer a um vídeo deste canal já salvo no banco.");
    for (const e of input.evidence.filter(e => e.kind === "video")) {
      const duration = rows.find(v => v.video_id === e.videoId)?.duration_sec;
      if (duration !== null && duration !== undefined && ((e.startSec ?? 0) >= duration || (e.endSec ?? 0) > duration))
        throw new AssessmentValidationError("A amostra está fora da duração conhecida do vídeo.");
    }
    if (input.facet === "language" && input.value !== null && !input.evidence.some(e => e.kind === "video_metadata"
      && e.source === AUDIO_METADATA_SOURCE && e.field === "default_audio_language"
      && rows.some(v => v.video_id === e.videoId && normalizeLanguage(v.default_audio_language ?? "") === input.value)))
      throw new AssessmentValidationError("Idioma sem metadado de áudio correspondente no banco.");
  } else if (input.facet === "language" && input.value !== null) {
    throw new AssessmentValidationError("Idioma exige referência aos metadados de áudio de um vídeo salvo.");
  }
  const release = input.action === "release";
  const evidence: AssessmentEvidence[] = [...input.evidence, { kind: "manual_note", source: "manual.review", value: input.reason }];
  const status: AssessmentStatus = release ? "released" : input.value === null ? "unknown"
    : input.facet === "niche" || (input.facet === "faceless" && evidence.some(e => e.kind === "video")) ? "verified" : "inferred";
  const entry = AssessmentInputSchema.parse({ facet: input.facet, value: input.value, status,
    source: input.facet === "language" && input.value !== null ? AUDIO_METADATA_SOURCE : "manual.review",
    method: release ? "manual_release" : "manual_review", model: null, assessedAt: at.toISOString(),
    confidence: input.value === null ? null : input.confidence, reason: input.reason, evidence, reviewedBy: input.reviewedBy });
  // Na liberação, restaura a hipótese automática/legada disponível, sem apagar a revisão.
  const fallback = release ? (await db.query<AssessmentDbRow>(
    "select * from channel_assessments where channel_id=$1 and facet=$2 and method not in ('manual_review','manual_release') order by id desc limit 1",
    [input.channelId, input.facet])).rows[0] : undefined;
  const projection = { value: release ? fallback?.value ?? null : input.value,
    confidence: release ? fallback?.confidence ?? null : entry.confidence,
    source: release ? fallback?.method === "legacy_import" ? null : fallback ? "ai" : null : "manual" };
  const { rows } = await db.query<AssessmentDbRow>(
    `with inserted as (
      insert into channel_assessments(channel_id,facet,value,status,source,method,method_version,model,assessed_at,confidence,reason,evidence,reviewed_by)
      values($1,$2,$3::jsonb,$4,$5,$6,'1',null,$7::timestamptz,$8,$9,$10::jsonb,$11) returning *
    ), niche as (
      insert into niches(name) select $12::jsonb->>'value' where $2='niche' and jsonb_typeof($12::jsonb->'value')='string'
      on conflict(lower(name)) do update set name=niches.name returning id
    ), updated as (
      update channels set
        is_faceless=case when $2='faceless' then ($12::jsonb->>'value')::boolean else is_faceless end,
        faceless_confidence=case when $2='faceless' then ($12::jsonb->>'confidence')::double precision else faceless_confidence end,
        faceless_source=case when $2='faceless' then $12::jsonb->>'source' else faceless_source end,
        faceless_reason=case when $2='faceless' then $9 else faceless_reason end,
        presenter=case when $2='faceless' then 'incerto' else presenter end,
        ai_classified_at=case when $2='faceless' and $6='manual_release' then null else ai_classified_at end,
        ai_language=case when $2='language' then $12::jsonb->>'value' else ai_language end,
        niche_id=case when $2='niche' then (select id from niche) else niche_id end
      from inserted where channels.channel_id=inserted.channel_id returning channels.channel_id
    ) select inserted.* from inserted join updated using(channel_id)`,
    [input.channelId, entry.facet, JSON.stringify(entry.value), entry.status, entry.source, entry.method, entry.assessedAt,
      entry.confidence, entry.reason, JSON.stringify(entry.evidence), entry.reviewedBy, JSON.stringify(projection)]);
  return rows[0] ? assessment(rows[0]) : null;
}
