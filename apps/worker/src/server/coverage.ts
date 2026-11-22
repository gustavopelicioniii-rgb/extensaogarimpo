import type { Hono } from "hono";
import { z } from "zod";
import { AssessmentValidationError, ManualAssessmentSchema, currentChannelAssessments, listChannelAssessments,
  saveManualAssessment, summarizeAudioMetadata, AUDIO_METADATA_SOURCE,
  type AudioMetadataVideo, type AudioLanguageSummary, type ChannelAssessment, type AssessmentFacet } from "../db/assessment-repo";
import type { Db } from "../db/client";

const ChannelId = z.string().regex(/^UC[\w-]{22}$/);
const PositiveId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const CoverageQuery = z.object({
  since: z.iso.datetime({ offset: true }).optional(),
  until: z.iso.datetime({ offset: true }).optional(),
  staleDays: z.coerce.number().int().min(1).max(3650).default(30),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  reviewOnly: z.enum(["true", "false"]).default("false"),
}).strict().refine(q => !q.since || !q.until || new Date(q.since) <= new Date(q.until), "Intervalo de datas inválido.");
export type CoverageOptions = z.input<typeof CoverageQuery>;

export interface AssessmentSummary<T extends boolean | string = boolean | string> {
  assessmentId: number | null; value: T | null; status: "unknown" | "inferred" | "verified";
  method: ChannelAssessment["method"] | null; confidence: number | null; source: string | null;
  model: string | null; assessedAt: string | null;
}
export interface CoverageChannel {
  channelId: string; title: string; faceless: AssessmentSummary<boolean>; audioLanguage: AudioLanguageSummary;
  niche: AssessmentSummary<string>; lastRefreshedAt: string | null; lastAssessedAt: string | null;
  needsReview: boolean; gaps: string[];
}
interface ChannelRow {
  channel_id: string; title: string; added_at: Date | string; last_refreshed_at: Date | string | null;
}
interface VideoRow extends AudioMetadataVideo { channel_id: string }
const toIso = (d: Date | string | null) => d === null ? null : new Date(d).toISOString();
function summary<T extends boolean | string>(a?: ChannelAssessment): AssessmentSummary<T> {
  return { assessmentId: a?.id ?? null, value: (a?.value ?? null) as T | null, status: a && a.status !== "released" ? a.status : "unknown",
    method: a?.method ?? null, confidence: a?.confidence ?? null, source: a?.source ?? null,
    model: a?.model ?? null, assessedAt: a?.assessedAt ?? null };
}

/** Relatório sobre toda a população ativa no período de descoberta; paginação limita apenas os cards. */
export async function getCoverageReport(db: Db, clock: () => Date, options: CoverageOptions = {}) {
  const q = CoverageQuery.parse(options);
  const now = clock();
  const staleBefore = new Date(now.getTime() - q.staleDays * 86_400_000).toISOString();
  const [channelRows, videoRows, current] = await Promise.all([
    db.query<ChannelRow>(`select channel_id,title,added_at,last_refreshed_at from channels where status='active'
      and ($1::timestamptz is null or added_at >= $1) and ($2::timestamptz is null or added_at <= $2)
      order by added_at desc,channel_id`, [q.since ?? null, q.until ?? null]),
    db.query<VideoRow>(`select video_id,channel_id,published_at,default_audio_language,null::text as description,live_status,last_refreshed_at
      from videos where published_at <= $1::timestamptz`, [now.toISOString()]),
    currentChannelAssessments(db),
  ]);
  const byChannel = new Map<string, Partial<Record<AssessmentFacet, ChannelAssessment>>>();
  for (const a of current) {
    const facets = byChannel.get(a.channelId) ?? {};
    facets[a.facet] = a;
    byChannel.set(a.channelId, facets);
  }
  const videosByChannel = new Map<string, VideoRow[]>();
  for (const v of videoRows.rows) {
    const list = videosByChannel.get(v.channel_id) ?? [];
    list.push(v); videosByChannel.set(v.channel_id, list);
  }
  const cards: CoverageChannel[] = channelRows.rows.map(c => {
    const a = byChannel.get(c.channel_id) ?? {};
    const faceless = summary<boolean>(a.faceless), niche = summary<string>(a.niche);
    const audioLanguage = summarizeAudioMetadata(videosByChannel.get(c.channel_id) ?? [], now);
    const gaps: string[] = [];
    if (!a.faceless) gaps.push("missing_faceless_assessment");
    else if (a.faceless.value === null) gaps.push("faceless_unknown");
    else if (a.faceless.status !== "verified") gaps.push("faceless_inferred");
    if (a.faceless?.method === "legacy_import") gaps.push("legacy_faceless");
    if (!a.faceless?.evidence.some(e => e.kind === "video")) gaps.push("missing_video_evidence");
    if (!audioLanguage.knownSamples) gaps.push("missing_audio_metadata");
    else if (audioLanguage.value === null) gaps.push("audio_language_inconclusive");
    if (!a.language || a.language.method === "legacy_import") gaps.push("missing_language_assessment");
    if (!a.niche || a.niche.value === null) gaps.push("missing_niche_assessment");
    if (a.niche?.method === "legacy_import") gaps.push("legacy_niche");
    if (Object.values(a).some(x => x.value !== null && x.confidence !== null && x.confidence < 0.7)) gaps.push("low_confidence");
    if (Object.values(a).some(x => x.assessedAt < staleBefore)) gaps.push("stale_assessment");
    if (!c.last_refreshed_at || toIso(c.last_refreshed_at)! < staleBefore) gaps.push("stale_collection");
    const dates = Object.values(a).map(x => x.assessedAt).sort();
    return { channelId: c.channel_id, title: c.title, faceless, audioLanguage, niche,
      lastRefreshedAt: toIso(c.last_refreshed_at), lastAssessedAt: dates.at(-1) ?? null, needsReview: gaps.length > 0, gaps };
  });
  const population = q.reviewOnly === "true" ? cards.filter(c => c.needsReview) : cards;
  const selectedIds = new Set(population.map(c => c.channelId));
  const selectedVideos = videoRows.rows.filter(v => selectedIds.has(v.channel_id));
  const languages = new Map<string, { language: string; channels: number; videos: number; source: string }>();
  for (const c of population) {
    const language = c.audioLanguage.value ?? "unknown";
    const group = languages.get(language) ?? { language, channels: 0, videos: 0, source: AUDIO_METADATA_SOURCE };
    group.channels++; languages.set(language, group);
  }
  // Vídeos contam seus próprios metadados, não o consenso do canal. Não somar canais e vídeos como mesma unidade.
  for (const v of selectedVideos) {
    const s = summarizeAudioMetadata([v], now);
    const language = Object.keys(s.counts)[0] ?? "unknown";
    const group = languages.get(language) ?? { language, channels: 0, videos: 0, source: AUDIO_METADATA_SOURCE };
    group.videos++; languages.set(language, group);
  }
  const faceless = { verifiedFaceless: 0, verifiedWithPresenter: 0, inferredFaceless: 0, inferredWithPresenter: 0, unknown: 0 };
  const niches = new Map<string, { niche: string | null; channels: number; inferred: number; verified: number; legacy: number }>();
  const gaps = new Map<string, { code: string; channels: number; channelIds: string[] }>();
  for (const c of population) {
    const f = c.faceless;
    if (f.value === null) faceless.unknown++;
    else if (f.status === "verified" && f.value === true) faceless.verifiedFaceless++;
    else if (f.status === "verified") faceless.verifiedWithPresenter++;
    else if (f.value === true) faceless.inferredFaceless++;
    else faceless.inferredWithPresenter++;
    const name = typeof c.niche.value === "string" ? c.niche.value : null;
    const group = niches.get(name ?? "") ?? { niche: name, channels: 0, inferred: 0, verified: 0, legacy: 0 };
    group.channels++; if (c.niche.status === "verified") group.verified++; else if (name) group.inferred++;
    if (c.niche.method === "legacy_import") group.legacy++;
    niches.set(name ?? "", group);
    for (const code of c.gaps) {
      const gap = gaps.get(code) ?? { code, channels: 0, channelIds: [] };
      gap.channels++; if (gap.channelIds.length < 20) gap.channelIds.push(c.channelId); gaps.set(code, gap);
    }
  }
  const assessedDates = current.filter(a => selectedIds.has(a.channelId)).map(a => a.assessedAt).sort();
  const collectedDates = population.flatMap(c => c.lastRefreshedAt ? [c.lastRefreshedAt] : []).sort();
  const discoveredDates = channelRows.rows.filter(c => selectedIds.has(c.channel_id)).map(c => toIso(c.added_at)!).sort();
  return { generatedAt: now.toISOString(), filters: { since: q.since ?? null, until: q.until ?? null, staleDays: q.staleDays, reviewOnly: q.reviewOnly === "true" },
    totals: { channels: population.length, videos: selectedVideos.length,
      channelsWithAssessments: population.filter(c => c.faceless.assessmentId || c.niche.assessmentId || byChannel.get(c.channelId)?.language).length,
      channelsNeedingReview: population.filter(c => c.needsReview).length,
      channelsWithKnownAudioMetadata: population.filter(c => c.audioLanguage.value !== null).length,
      videosWithAudioMetadata: selectedVideos.filter(v => summarizeAudioMetadata([v], now).knownSamples > 0).length,
      channelsWithVideoEvidence: population.filter(c => byChannel.get(c.channelId)?.faceless?.evidence.some(e => e.kind === "video")).length,
      audioAnalyzed: 0 },
    byLanguage: [...languages.values()].sort((a, b) => a.language.localeCompare(b.language)), byFaceless: faceless,
    byNiche: [...niches.values()].sort((a, b) => b.channels - a.channels || (a.niche ?? "").localeCompare(b.niche ?? "")),
    dates: { oldestDiscoveredAt: discoveredDates[0] ?? null, newestDiscoveredAt: discoveredDates.at(-1) ?? null,
      oldestCollectedAt: collectedDates[0] ?? null, newestCollectedAt: collectedDates.at(-1) ?? null,
      oldestAssessmentAt: assessedDates[0] ?? null, newestAssessmentAt: assessedDates.at(-1) ?? null, staleBefore },
    gaps: [...gaps.values()].sort((a, b) => b.channels - a.channels || a.code.localeCompare(b.code)),
    channels: population.slice(q.offset, q.offset + q.limit),
    pagination: { offset: q.offset, limit: q.limit, total: population.length,
      nextOffset: q.offset + q.limit < population.length ? q.offset + q.limit : null },
  };
}
export type CoverageReport = Awaited<ReturnType<typeof getCoverageReport>>;
export interface AssessmentHistoryResponse {
  channelId: string;
  current: Record<AssessmentFacet, ChannelAssessment | null>;
  items: ChannelAssessment[];
  nextBeforeId: number | null;
}
export interface ManualAssessmentResponse {
  item: ChannelAssessment;
  current: ChannelAssessment | null;
}

export function registerCoverageRoutes(app: Hono, db: Db, clock: () => Date) {
  app.get("/api/coverage", async c => {
    const q = CoverageQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "Filtros de cobertura inválidos.", issues: q.error.issues }, 400);
    return c.json(await getCoverageReport(db, clock, q.data));
  });
  app.get("/api/assessments", async c => {
    const q = z.object({ channelId: ChannelId, limit: PositiveId.max(100).default(50), beforeId: PositiveId.optional() }).strict().safeParse(c.req.query());
    if (!q.success) return c.json({ error: "Consulta de avaliações inválida.", issues: q.error.issues }, 400);
    if (!(await db.query("select channel_id from channels where channel_id=$1", [q.data.channelId])).rows.length) return c.json({ error: "Canal não encontrado." }, 404);
    const [current, items] = await Promise.all([currentChannelAssessments(db, q.data.channelId), listChannelAssessments(db, q.data.channelId, q.data.limit + 1, q.data.beforeId)]);
    const hasMore = items.length > q.data.limit;
    const page = items.slice(0, q.data.limit);
    return c.json({ channelId: q.data.channelId, current: { faceless: current.find(a => a.facet === "faceless") ?? null,
      language: current.find(a => a.facet === "language") ?? null, niche: current.find(a => a.facet === "niche") ?? null },
      items: page, nextBeforeId: hasMore ? page.at(-1)!.id : null });
  });
  app.post("/api/assessments/manual", async c => {
    const parsed = ManualAssessmentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Revisão inválida.", issues: parsed.error.issues }, 400);
    try {
      const item = await saveManualAssessment(db, parsed.data, clock());
      if (!item) return c.json({ error: "Canal não encontrado." }, 404);
      const current = (await currentChannelAssessments(db, item.channelId)).find(a => a.facet === item.facet) ?? null;
      return c.json({ item, current }, 201);
    } catch (error) {
      if (error instanceof AssessmentValidationError || error instanceof z.ZodError) return c.json({ error: error.message }, 400);
      throw error;
    }
  });
}
