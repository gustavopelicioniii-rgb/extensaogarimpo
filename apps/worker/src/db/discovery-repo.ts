import type { Db } from "./client";
import { catalogNiche, NICHE_CATALOG } from "@minerador/core";

const json = (value: unknown) => JSON.stringify(value);

/* ------------------------------------------------------------------ nichos */

export interface NicheRow {
  id: number;
  name: string;
  channels: number;
  queries: number;
}

export async function upsertNiche(db: Db, name: string): Promise<number> {
  const clean = name.trim();
  if (!clean) throw new Error("Nome do nicho vazio.");
  const { rows } = await db.query<{ id: number }>(
    `insert into niches (name) values ($1)
     on conflict (lower(name)) do update set name = niches.name
     returning id`,
    [clean],
  );
  return rows[0]!.id;
}

export async function findNiche(db: Db, name: string): Promise<{ id: number; name: string } | null> {
  const { rows } = await db.query<{ id: number; name: string }>(
    "select id, name from niches where lower(name) = lower($1)",
    [name.trim()],
  );
  return rows[0] ?? null;
}

export async function listNiches(db: Db): Promise<NicheRow[]> {
  const { rows } = await db.query<NicheRow>(
    `select n.id, n.name,
            (select count(*) from channels c where c.niche_id = n.id and c.status = 'active')::int as channels,
            (select count(*) from discovery_queries q where q.niche_id = n.id)::int as queries
     from niches n order by lower(n.name)`,
  );
  return rows;
}

export interface NicheMerge {
  from: string;
  to: string;
  channels: number;
}

/**
 * Junta os nichos que não são do catálogo no nicho-mãe correspondente (`catalogNiche`): os canais passam
 * para o nicho-mãe, o nome antigo vira subnicho quando o canal não tem um, buscas salvas acompanham e o
 * nicho antigo é apagado. Com `dryRun`, só devolve o plano.
 */
export async function consolidateNiches(db: Db, dryRun = false): Promise<NicheMerge[]> {
  const catalog = new Set(NICHE_CATALOG.map((n) => n.toLocaleLowerCase("pt-BR")));
  const plan: NicheMerge[] = [];
  for (const n of await listNiches(db)) {
    if (catalog.has(n.name.trim().toLocaleLowerCase("pt-BR"))) continue;
    plan.push({ from: n.name, to: catalogNiche(n.name), channels: n.channels });
  }
  if (dryRun) return plan;
  // "games" e "True Crime" já existiam com outra grafia: o catálogo dá o nome certo.
  for (const name of NICHE_CATALOG) await db.query("update niches set name = $1 where lower(name) = lower($1) and name <> $1", [name]);
  for (const m of plan) {
    const target = await upsertNiche(db, m.to);
    const { rows } = await db.query<{ id: number }>("select id from niches where name = $1", [m.from]);
    const old = rows[0]?.id;
    if (old === undefined || old === target) continue;
    await db.query(
      `update channels set niche_id = $2, subniche = coalesce(nullif(trim(subniche), ''), $3) where niche_id = $1`,
      [old, target, m.from],
    );
    await db.query("update discovery_queries set niche_id = $2 where niche_id = $1", [old, target]);
    await db.query("update niches set parent_id = null where parent_id = $1", [old]);
    await db.query("delete from niches where id = $1", [old]);
  }
  return plan;
}

export async function setChannelNiche(db: Db, channelId: string, nicheId: number | null): Promise<void> {
  await db.query("update channels set niche_id = $2 where channel_id = $1", [channelId, nicheId]);
}

/** Atribui o nicho só a canais que ainda não têm. */
export async function fillChannelNiche(db: Db, channelIds: string[], nicheId: number): Promise<void> {
  if (!channelIds.length) return;
  await db.query(
    `update channels set niche_id = $2
     where niche_id is null and channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [json(channelIds), nicheId],
  );
}

/* ------------------------------------------------------------------ buscas salvas */

export type VideoDuration = "any" | "short" | "medium" | "long";

export interface QueryRow {
  id: number;
  niche_id: number | null;
  niche_name: string | null;
  query: string;
  region_code: string | null;
  language: string | null;
  video_duration: VideoDuration;
  published_within_days: number | null;
  enabled: boolean;
  last_run_at: Date | null;
  runs: number;
  channels_added: number;
}

export interface NewQuery {
  query: string;
  nicheId?: number | null;
  regionCode?: string | null;
  language?: string | null;
  videoDuration?: VideoDuration;
  publishedWithinDays?: number | null;
}

export async function addQuery(db: Db, q: NewQuery): Promise<number> {
  const text = q.query.trim();
  if (!text) throw new Error("Termo de busca vazio.");
  const { rows } = await db.query<{ id: number }>(
    `insert into discovery_queries (query, niche_id, region_code, language, video_duration, published_within_days)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (lower(query), coalesce(region_code, ''), coalesce(language, ''), video_duration)
     do update set enabled = true, niche_id = coalesce(excluded.niche_id, discovery_queries.niche_id),
                   published_within_days = coalesce(excluded.published_within_days, discovery_queries.published_within_days)
     returning id`,
    [
      text,
      q.nicheId ?? null,
      q.regionCode?.toUpperCase() ?? null,
      q.language?.toLowerCase() ?? null,
      q.videoDuration ?? "any",
      q.publishedWithinDays ?? null,
    ],
  );
  return rows[0]!.id;
}

const QUERY_SELECT = `select q.*, n.name as niche_name from discovery_queries q left join niches n on n.id = q.niche_id`;

export async function listQueries(db: Db): Promise<QueryRow[]> {
  const { rows } = await db.query<QueryRow>(`${QUERY_SELECT} order by q.id`);
  return rows;
}

export async function getQuery(db: Db, id: number): Promise<QueryRow | null> {
  const { rows } = await db.query<QueryRow>(`${QUERY_SELECT} where q.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function dueQueries(db: Db, olderThan: Date, limit: number): Promise<QueryRow[]> {
  const { rows } = await db.query<QueryRow>(
    `${QUERY_SELECT}
     where q.enabled and (q.last_run_at is null or q.last_run_at < $1::timestamptz)
     order by q.last_run_at asc nulls first, q.id
     limit $2`,
    [olderThan.toISOString(), limit],
  );
  return rows;
}

export async function setQueryEnabled(db: Db, id: number, enabled: boolean): Promise<boolean> {
  const { rows } = await db.query<{ id: number }>(
    "update discovery_queries set enabled = $2 where id = $1 returning id",
    [id, enabled],
  );
  return rows.length > 0;
}

export async function removeQuery(db: Db, id: number): Promise<boolean> {
  const { rows } = await db.query<{ id: number }>("delete from discovery_queries where id = $1 returning id", [id]);
  return rows.length > 0;
}

export async function markQueryRun(db: Db, id: number, at: Date, added: number): Promise<void> {
  await db.query(
    `update discovery_queries set last_run_at = $2::timestamptz, runs = runs + 1, channels_added = channels_added + $3
     where id = $1`,
    [id, at.toISOString(), added],
  );
}

/* ------------------------------------------------------------------ execuções e candidatos */

export async function createRun(
  db: Db,
  run: { kind: "search" | "similar" | "related"; queryId?: number | null; source: string; dryRun: boolean; startedAt: Date; pilot?: { day: string; language: string; topic: string } },
): Promise<number> {
  const { rows } = await db.query<{ id: number }>(
    `insert into discovery_runs (kind, query_id, source, dry_run, started_at, pilot_day, pilot_language, pilot_topic)
     values ($1, $2, $3, $4, $5::timestamptz, $6::date, $7, $8) returning id`,
    [run.kind, run.queryId ?? null, run.source, run.dryRun, run.startedAt.toISOString(), run.pilot?.day ?? null, run.pilot?.language ?? null, run.pilot?.topic ?? null],
  );
  return rows[0]!.id;
}

export interface RunStats {
  unitsUsed: number;
  searchCallsUsed?: number;
  videosSeen: number;
  channelsSeen: number;
  channelsAdded: number;
  error?: string | null;
}

export async function finishRun(db: Db, id: number, at: Date, s: RunStats): Promise<void> {
  await db.query(
    `update discovery_runs set finished_at = $2::timestamptz, units_used = $3, videos_seen = $4,
            channels_seen = $5, channels_added = $6, error = $7, search_calls_used = $8
     where id = $1`,
    [id, at.toISOString(), s.unitsUsed, s.videosSeen, s.channelsSeen, s.channelsAdded, s.error ?? null, s.searchCallsUsed ?? null],
  );
}

export type Decision = "added" | "known" | "rejected" | "skipped";

export interface CandidateRow {
  channel_id: string;
  channel_title: string | null;
  channel_subs: number | null;
  channel_created_at: string | null;
  video_id: string | null;
  video_title: string | null;
  video_views: number | null;
  video_published_at: string | null;
  decision: Decision;
  reason: string | null;
  score: number | null;
}

export async function insertCandidates(db: Db, runId: number, rows: CandidateRow[]): Promise<void> {
  if (!rows.length) return;
  await db.query(
    `insert into discovery_candidates (run_id, channel_id, channel_title, channel_subs, channel_created_at,
                                       video_id, video_title, video_views, video_published_at, decision, reason, score)
     select $2, x.channel_id, x.channel_title, x.channel_subs, x.channel_created_at, x.video_id, x.video_title,
            x.video_views, x.video_published_at, x.decision, x.reason, x.score
     from jsonb_to_recordset($1::jsonb) as x(
       channel_id text, channel_title text, channel_subs bigint, channel_created_at timestamptz, video_id text,
       video_title text, video_views bigint, video_published_at timestamptz, decision text, reason text,
       score double precision)
     on conflict (run_id, channel_id) do nothing`,
    [json(rows), runId],
  );
}

export interface RunView {
  id: number;
  kind: string;
  source: string | null;
  dry_run: boolean;
  started_at: Date;
  units_used: number;
  search_calls_used: number|null;
  videos_seen: number;
  channels_seen: number;
  channels_added: number;
  error: string | null;
}

export async function listRuns(db: Db, limit: number): Promise<RunView[]> {
  const { rows } = await db.query<RunView>("select * from discovery_runs order by id desc limit $1", [limit]);
  return rows;
}

export async function runCandidates(db: Db, runId: number): Promise<(CandidateRow & { run_id: number })[]> {
  const { rows } = await db.query<CandidateRow & { run_id: number }>(
    `select * from discovery_candidates where run_id = $1
     order by case decision when 'added' then 0 when 'skipped' then 1 when 'known' then 2 else 3 end, score desc nulls last`,
    [runId],
  );
  return rows;
}

/* ------------------------------------------------------------------ apoio */

/** Canais que já estão na base (qualquer status) entre os informados. */
export async function knownChannelIds(db: Db, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { rows } = await db.query<{ channel_id: string }>(
    "select channel_id from channels where channel_id in (select jsonb_array_elements_text($1::jsonb))",
    [json(ids)],
  );
  return new Set(rows.map((r) => r.channel_id));
}

export interface RejectionMemory {
  /** Por quantos dias a recusa vale. */
  days: number;
  /** Início da origem de todas as execuções da mesma rotina (filtros iguais), ex.: "Caça documentários · ". */
  family: string;
  /** Início da origem das execuções com o mesmo idioma, ex.: "Caça documentários · pt · ". */
  scope: string;
}

/**
 * Canais recusados há pouco pela mesma rotina. A recusa por idioma ou views só vale para o mesmo idioma;
 * a recusa por nicho (react, música, filmes, dramas, emissoras) vale para qualquer um.
 */
export async function recentlyRejectedIds(db: Db, ids: string[], memory: RejectionMemory, now: Date): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { rows } = await db.query<{ channel_id: string }>(
    `select distinct dc.channel_id
     from discovery_candidates dc join discovery_runs r on r.id = dc.run_id
     where dc.channel_id in (select jsonb_array_elements_text($1::jsonb))
       and dc.decision = 'rejected' and not r.dry_run
       and r.started_at >= $2::timestamptz and starts_with(r.source, $3)
       and (starts_with(r.source, $4) or dc.reason ~ '^(canal de |emissora |veículo )')`,
    [json(ids), new Date(now.getTime() - memory.days * 86_400_000).toISOString(), memory.family, memory.scope],
  );
  return new Set(rows.map((r) => r.channel_id));
}

/** Canais da base cujas seções de destaque ainda não foram lidas (ou foram há muito tempo). */
export async function channelsForRelated(db: Db, olderThan: Date, limit: number): Promise<{ channel_id: string; title: string; niche_id: number | null }[]> {
  const { rows } = await db.query<{ channel_id: string; title: string; niche_id: number | null }>(
    `select channel_id, title, niche_id from channels
     where status = 'active' and (sections_checked_at is null or sections_checked_at < $1::timestamptz)
     order by sections_checked_at asc nulls first, max_outlier_30d desc nulls last
     limit $2`,
    [olderThan.toISOString(), limit],
  );
  return rows;
}

export async function markSectionsChecked(db: Db, channelId: string, at: Date): Promise<void> {
  await db.query("update channels set sections_checked_at = $2::timestamptz where channel_id = $1", [channelId, at.toISOString()]);
}

export interface SimilarSource {
  video_id: string;
  channel_id: string;
  title: string;
  outlier: number | null;
  default_audio_language: string | null;
  niche_id: number | null;
}

/** Vídeos outlier recentes ainda não usados como base de busca. */
export async function videosForSimilar(db: Db, since: Date, minOutlier: number, limit: number): Promise<SimilarSource[]> {
  const { rows } = await db.query<SimilarSource>(
    `select v.video_id, v.channel_id, v.title, v.outlier, v.default_audio_language, c.niche_id
     from videos v join channels c using (channel_id)
     where c.status = 'active' and v.similar_searched_at is null and not v.is_short
       and v.published_at >= $1::timestamptz and v.outlier >= $2
     order by v.outlier desc limit $3`,
    [since.toISOString(), minOutlier, limit],
  );
  return rows;
}

export async function getVideoForSimilar(db: Db, videoId: string): Promise<SimilarSource | null> {
  const { rows } = await db.query<SimilarSource>(
    `select v.video_id, v.channel_id, v.title, v.outlier, v.default_audio_language, c.niche_id
     from videos v join channels c using (channel_id) where v.video_id = $1`,
    [videoId],
  );
  return rows[0] ?? null;
}

export async function markSimilarSearched(db: Db, videoId: string, at: Date): Promise<void> {
  await db.query("update videos set similar_searched_at = $2::timestamptz where video_id = $1", [videoId, at.toISOString()]);
}

/** Registra o canal da base que levou aos canais novos (só preenche quem ainda não tem). */
export async function setFoundBy(db: Db, channelIds: string[], finderId: string): Promise<void> {
  if (!channelIds.length) return;
  await db.query(
    `update channels set found_by_channel_id = $2
     where found_by_channel_id is null and channel_id <> $2
       and channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [json(channelIds), finderId],
  );
}
