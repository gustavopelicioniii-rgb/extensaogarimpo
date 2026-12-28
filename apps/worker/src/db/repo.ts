import {
  mergeRules,
  parseRuleValue,
  type ChannelMetrics,
  type ChannelSnapshot,
  type RuleKey,
  type Rules,
  type VideoForMetrics,
  type ViewSnapshot,
} from "@minerador/core";
import type { Db } from "./client";

// Escritas em lote usam um único parâmetro JSON + jsonb_to_recordset: 1 comando por lote,
// atômico, e sem depender de como cada driver serializa arrays.
import { json } from "./json";

/* ------------------------------------------------------------------ regras */

export async function getRules(db: Db): Promise<Rules> {
  const { rows } = await db.query<{ key: string; value: unknown }>("select key, value from rules");
  return mergeRules(Object.fromEntries(rows.map((r) => [r.key, r.value])));
}

export async function getRuleOverrides(db: Db): Promise<Record<string, unknown>> {
  const { rows } = await db.query<{ key: string; value: unknown }>("select key, value from rules");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setRule(db: Db, key: RuleKey, raw: unknown): Promise<number> {
  const value = parseRuleValue(key, raw);
  await db.query(
    `insert into rules (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, json(value)],
  );
  return value;
}

export async function resetRule(db: Db, key: RuleKey): Promise<void> {
  await db.query("delete from rules where key = $1", [key]);
}

/* ------------------------------------------------------------------ canais */

export interface ChannelRow {
  channel_id: string;
  title: string;
  handle: string | null;
  description: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  country: string | null;
  default_language: string | null;
  created_at_yt: string | null;
  uploads_playlist_id: string | null;
  subs: number | null;
  subs_hidden: boolean;
  total_views: number | null;
  video_count: number | null;
}

export async function upsertChannels(db: Db, rows: ChannelRow[], refreshedAt: Date, discoveredVia: string): Promise<void> {
  if (!rows.length) return;
  await db.query(
    `insert into channels (channel_id, title, handle, description, avatar_url, banner_url, country,
                           default_language, created_at_yt, uploads_playlist_id, subs, subs_hidden,
                           total_views, video_count, discovered_via, status)
     select x.channel_id, x.title, x.handle, x.description, x.avatar_url, x.banner_url, x.country,
            x.default_language, x.created_at_yt, x.uploads_playlist_id, x.subs, x.subs_hidden,
            x.total_views, x.video_count, $2, 'active'
     from jsonb_to_recordset($1::jsonb) as x(
       channel_id text, title text, handle text, description text, avatar_url text, banner_url text,
       country text, default_language text, created_at_yt timestamptz, uploads_playlist_id text,
       subs bigint, subs_hidden boolean, total_views bigint, video_count integer)
     on conflict (channel_id) do update set
       title = excluded.title, handle = excluded.handle, description = excluded.description,
       avatar_url = excluded.avatar_url, banner_url = excluded.banner_url, country = excluded.country,
       default_language = excluded.default_language, created_at_yt = excluded.created_at_yt,
       uploads_playlist_id = excluded.uploads_playlist_id, subs = excluded.subs,
       subs_hidden = excluded.subs_hidden, total_views = excluded.total_views,
       video_count = excluded.video_count, status = 'active'`,
    [json(rows), discoveredVia],
  );
  await db.query(
    `insert into channel_snapshots (channel_id, taken_at, subs, total_views, video_count)
     select x.channel_id, $2::timestamptz, x.subs, x.total_views, x.video_count
     from jsonb_to_recordset($1::jsonb) as x(channel_id text, subs bigint, total_views bigint, video_count integer)
     on conflict do nothing`,
    [json(rows.map((r) => ({ channel_id: r.channel_id, subs: r.subs, total_views: r.total_views, video_count: r.video_count }))), refreshedAt.toISOString()],
  );
}

export async function markChannelsGone(db: Db, channelIds: string[], at: Date): Promise<void> {
  if (!channelIds.length) return;
  await db.query(
    `update channels set status = 'gone', last_refreshed_at = $2::timestamptz
     where channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [json(channelIds), at.toISOString()],
  );
}

/** Marca o fim do refresh de um lote (só depois que vídeos e métricas foram gravados). */
export async function markRefreshed(db: Db, channelIds: string[], at: Date): Promise<void> {
  if (!channelIds.length) return;
  await db.query(
    `update channels set last_refreshed_at = $2::timestamptz
     where channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [json(channelIds), at.toISOString()],
  );
}

export async function markVideosListed(db: Db, channelIds: string[], at: Date): Promise<void> {
  if (!channelIds.length) return;
  await db.query(
    `update channels set videos_listed_at = $2::timestamptz
     where channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [json(channelIds), at.toISOString()],
  );
}

export interface StoredChannelState {
  channel_id: string;
  video_count: number | null;
  videos_listed_at: Date | null;
  stored_videos: number;
}

export async function getChannelStates(db: Db, channelIds: string[]): Promise<Map<string, StoredChannelState>> {
  if (!channelIds.length) return new Map();
  const { rows } = await db.query<StoredChannelState>(
    `select c.channel_id, c.video_count, c.videos_listed_at,
            (select count(*) from videos v where v.channel_id = c.channel_id)::int as stored_videos
     from channels c where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [json(channelIds)],
  );
  return new Map(rows.map((r) => [r.channel_id, r]));
}

export async function getRecentVideoIds(db: Db, channelId: string, limit: number): Promise<string[]> {
  const { rows } = await db.query<{ video_id: string }>(
    "select video_id from videos where channel_id = $1 order by published_at desc limit $2",
    [channelId, limit],
  );
  return rows.map((r) => r.video_id);
}

/**
 * Canais vencidos: nunca atualizados, ou cujo último refresh + intervalo próprio
 * (fila de prioridade, ver refreshIntervalFor) já passou. Vem primeiro quem mais estourou o próprio intervalo
 * (atraso relativo): com a fila maior que a cota, quem se destaca continua sendo lido com mais frequência.
 */
export async function listDueChannels(db: Db, now: Date, defaultIntervalHours: number, limit: number): Promise<string[]> {
  const { rows } = await db.query<{ channel_id: string }>(
    `select channel_id from (
       select channel_id, max_outlier_30d,
              extract(epoch from $1::timestamptz - last_refreshed_at) / (greatest(coalesce(refresh_interval_hours, $2), 1) * 3600) as lateness
       from channels where status = 'active'
     ) c
     where lateness is null or lateness >= 1
     order by lateness desc nulls first, max_outlier_30d desc nulls last
     limit $3`,
    [now.toISOString(), defaultIntervalHours, limit],
  );
  return rows.map((r) => r.channel_id);
}

export async function listActiveChannelIds(db: Db, limit?: number): Promise<string[]> {
  const { rows } = await db.query<{ channel_id: string }>(
    `select channel_id from channels where status = 'active' order by last_refreshed_at asc nulls first limit $1`,
    [limit ?? 1_000_000],
  );
  return rows.map((r) => r.channel_id);
}

/* ------------------------------------------------------------------ vídeos */

export interface VideoRow {
  video_id: string;
  channel_id: string;
  title: string;
  description: string | null;
  published_at: string;
  duration_sec: number | null;
  is_short: boolean;
  live_status: string | null;
  thumb_url: string | null;
  tags: string[];
  category_id: string | null;
  default_audio_language: string | null;
  paid_product_placement?: boolean | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
}

/** O vídeo ganha uma medição nesta coleta? (só os recentes e com views visíveis) */
export function takesSnapshot(row: VideoRow, at: Date, maxVideoAgeDays: number): boolean {
  return row.views !== null && new Date(row.published_at).getTime() >= at.getTime() - maxVideoAgeDays * 86_400_000;
}

export async function upsertVideos(
  db: Db,
  rows: VideoRow[],
  refreshedAt: Date,
  snapshotMaxVideoAgeDays: number,
  /** Métricas já calculadas destes vídeos: vão na mesma gravação, para não regravar cada linha (e seus índices) depois. */
  metrics?: ReadonlyMap<string, VideoMetricsRow>,
): Promise<void> {
  if (!rows.length) return;
  const withMetrics = metrics !== undefined && rows.every((r) => metrics.has(r.video_id));
  await db.query(
    `insert into videos (video_id, channel_id, title, description, published_at, duration_sec, is_short,
                         live_status, thumb_url, tags, category_id, default_audio_language, paid_product_placement,
                         views, likes, comments, last_refreshed_at${withMetrics ? ", outlier, vph, vph_lifetime, metrics_updated_at" : ""})
     select x.video_id, x.channel_id, x.title, x.description, x.published_at, x.duration_sec, x.is_short,
            x.live_status, x.thumb_url, coalesce(x.tags, '[]'::jsonb), x.category_id, x.default_audio_language, x.paid_product_placement,
            x.views, x.likes, x.comments, $2::timestamptz${withMetrics ? ", x.outlier, x.vph, x.vph_lifetime, $2::timestamptz" : ""}
     from jsonb_to_recordset($1::jsonb) as x(
       outlier double precision, vph double precision, vph_lifetime double precision,
       video_id text, channel_id text, title text, description text, published_at timestamptz,
       duration_sec integer, is_short boolean, live_status text, thumb_url text, tags jsonb,
       category_id text, default_audio_language text, paid_product_placement boolean, views bigint, likes bigint, comments bigint)
     on conflict (video_id) do update set
       title = excluded.title, description = excluded.description, published_at = excluded.published_at,
       duration_sec = excluded.duration_sec, is_short = excluded.is_short, live_status = excluded.live_status,
       thumb_url = excluded.thumb_url, tags = excluded.tags, category_id = excluded.category_id,
       default_audio_language = excluded.default_audio_language,
       paid_product_placement = coalesce(excluded.paid_product_placement, videos.paid_product_placement),
       views = excluded.views,
       likes = excluded.likes, comments = excluded.comments, last_refreshed_at = excluded.last_refreshed_at${withMetrics
         ? ", outlier = excluded.outlier, vph = excluded.vph, vph_lifetime = excluded.vph_lifetime, metrics_updated_at = excluded.metrics_updated_at" : ""}`,
    [json(withMetrics ? rows.map((r) => ({ ...r, ...metrics.get(r.video_id)! })) : rows), refreshedAt.toISOString()],
  );

  const snaps = rows
    .filter((r) => takesSnapshot(r, refreshedAt, snapshotMaxVideoAgeDays))
    .map((r) => ({ video_id: r.video_id, views: r.views, likes: r.likes, comments: r.comments }));
  if (!snaps.length) return;
  await db.query(
    `insert into video_snapshots (video_id, taken_at, views, likes, comments)
     select x.video_id, $2::timestamptz, x.views, x.likes, x.comments
     from jsonb_to_recordset($1::jsonb) as x(video_id text, views bigint, likes bigint, comments bigint)
     on conflict do nothing`,
    [json(snaps), refreshedAt.toISOString()],
  );
}

export async function pruneVideoSnapshots(db: Db, olderThan: Date): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `with d as (delete from video_snapshots where taken_at < $1::timestamptz returning 1)
     select count(*)::int as n from d`,
    [olderThan.toISOString()],
  );
  return Number(rows[0]?.n ?? 0);
}

/* ------------------------------------------------------------------ métricas */

export interface ChannelMetricsSource {
  videoCount: number | null;
  createdAt: Date | null;
  videos: VideoForMetrics[];
  videoSnapshots: Map<string, ViewSnapshot[]>;
  channelSnapshots: ChannelSnapshot[];
}

/** Dados para as métricas de vários canais, lidos em conjunto. Canal fora da base não aparece no resultado. */
export async function loadChannelMetricsSources(
  db: Db,
  channelIds: readonly string[],
  now: Date,
  vphLookbackHours: number,
): Promise<Map<string, ChannelMetricsSource>> {
  const sources = new Map<string, ChannelMetricsSource>();
  if (!channelIds.length) return sources;
  const ids = json(channelIds);
  const ch = await db.query<{ channel_id: string; video_count: number | null; created_at_yt: Date | null }>(
    "select channel_id, video_count, created_at_yt from channels where channel_id in (select jsonb_array_elements_text($1::jsonb))",
    [ids],
  );
  for (const c of ch.rows) {
    sources.set(c.channel_id, {
      videoCount: c.video_count === null ? null : Number(c.video_count),
      createdAt: c.created_at_yt ? new Date(c.created_at_yt) : null,
      videos: [], videoSnapshots: new Map(), channelSnapshots: [],
    });
  }

  const vids = await db.query<{
    channel_id: string;
    video_id: string;
    published_at: Date;
    views: number | null;
    duration_sec: number | null;
    live_status: string | null;
  }>(`select v.channel_id, v.video_id, v.published_at, v.views, v.duration_sec, v.live_status
        from jsonb_array_elements_text($1::jsonb) as i(id) join videos v on v.channel_id = i.id`, [ids]);
  for (const v of vids.rows) {
    sources.get(v.channel_id)?.videos.push({
      videoId: v.video_id,
      publishedAt: new Date(v.published_at),
      views: v.views === null ? null : Number(v.views),
      durationSec: v.duration_sec,
      liveStatus: v.live_status,
    });
  }

  const snapSince = new Date(now.getTime() - (vphLookbackHours + 1) * 3_600_000);
  const vs = await db.query<{ channel_id: string; video_id: string; taken_at: Date; views: number | null }>(
    `select v.channel_id, s.video_id, s.taken_at, s.views
     from jsonb_array_elements_text($1::jsonb) as i(id)
     join videos v on v.channel_id = i.id
     join video_snapshots s on s.video_id = v.video_id
     where s.taken_at >= $2::timestamptz and s.views is not null`,
    [ids, snapSince.toISOString()],
  );
  for (const s of vs.rows) {
    const source = sources.get(s.channel_id);
    if (source) addSnapshot(source, s.video_id, { takenAt: new Date(s.taken_at), views: Number(s.views) });
  }

  const cs = await db.query<{ channel_id: string; taken_at: Date; subs: number | null; total_views: number | null }>(
    `select channel_id, taken_at, subs, total_views from channel_snapshots
     where channel_id in (select jsonb_array_elements_text($1::jsonb)) and taken_at >= $2::timestamptz order by taken_at`,
    [ids, new Date(now.getTime() - 32 * 86_400_000).toISOString()],
  );

  for (const s of cs.rows) {
    sources.get(s.channel_id)?.channelSnapshots.push({
      takenAt: new Date(s.taken_at),
      subs: s.subs === null ? null : Number(s.subs),
      totalViews: s.total_views === null ? null : Number(s.total_views),
    });
  }
  return sources;
}

export function addSnapshot(source: ChannelMetricsSource, videoId: string, snapshot: ViewSnapshot): void {
  const list = source.videoSnapshots.get(videoId);
  if (list) list.push(snapshot);
  else source.videoSnapshots.set(videoId, [snapshot]);
}

export interface VideoMetricsRow {
  video_id: string;
  is_short: boolean;
  outlier: number | null;
  vph: number | null;
  vph_lifetime: number | null;
}

export async function saveMetrics(
  db: Db,
  channelId: string,
  channel: ChannelMetrics,
  videos: VideoMetricsRow[],
  at: Date,
  refreshIntervalHours: number | null = null,
): Promise<void> {
  if (videos.length) {
    await db.query(
      `update videos v set is_short = x.is_short, outlier = x.outlier, vph = x.vph,
              vph_lifetime = x.vph_lifetime, metrics_updated_at = $2::timestamptz
       from jsonb_to_recordset($1::jsonb) as x(video_id text, is_short boolean, outlier double precision,
                                               vph double precision, vph_lifetime double precision)
       where v.video_id = x.video_id
         -- Regravar uma linha mexe em todos os índices: só entra quem mudou (a média desde a publicação, a partir de 1%).
         and (v.metrics_updated_at is null or v.is_short is distinct from x.is_short
              or v.outlier is distinct from x.outlier or v.vph is distinct from x.vph
              or (v.vph_lifetime is null) <> (x.vph_lifetime is null)
              or abs(v.vph_lifetime - x.vph_lifetime) > 0.01 * abs(v.vph_lifetime))`,
      [json(videos), at.toISOString()],
    );
  }
  await db.query(
    `update channels set
       median_views_long = $2, median_views_short = $3, baseline_sample_long = $4, baseline_sample_short = $5,
       first_video_at = $6::timestamptz, last_video_at = $7::timestamptz, age_days = $8, age_source = $9,
       upload_interval_days = $10, uploads_last_30d = $11, max_outlier_30d = $12,
       subs_growth_7d = $13, subs_growth_30d = $14, views_growth_7d = $15, views_growth_30d = $16,
       metrics_updated_at = $17::timestamptz, refresh_interval_hours = $18
     where channel_id = $1`,
    [
      channelId,
      channel.medianViewsLong,
      channel.medianViewsShort,
      channel.baselineSampleLong,
      channel.baselineSampleShort,
      channel.firstVideoAt?.toISOString() ?? null,
      channel.lastVideoAt?.toISOString() ?? null,
      channel.ageDays,
      channel.ageSource,
      channel.uploadIntervalDays,
      channel.uploadsLast30d,
      channel.maxOutlier30d,
      channel.subsGrowth7d,
      channel.subsGrowth30d,
      channel.viewsGrowth7d,
      channel.viewsGrowth30d,
      at.toISOString(),
      refreshIntervalHours,
    ],
  );
}

/* ------------------------------------------------------------------ consultas da CLI */

export interface ChannelView {
  channel_id: string;
  title: string;
  handle: string | null;
  status: string;
  country: string | null;
  subs: number | null;
  subs_hidden: boolean;
  total_views: number | null;
  video_count: number | null;
  median_views_long: number | null;
  median_views_short: number | null;
  baseline_sample_long: number;
  age_days: number | null;
  age_source: string | null;
  upload_interval_days: number | null;
  uploads_last_30d: number | null;
  max_outlier_30d: number | null;
  subs_growth_7d: number | null;
  subs_growth_30d: number | null;
  views_growth_7d: number | null;
  views_growth_30d: number | null;
  last_refreshed_at: Date | null;
  refresh_interval_hours: number | null;
  discovered_via: string | null;
  niche_id: number | null;
  niche_name: string | null;
  is_faceless: boolean | null;
  faceless_confidence: number | null;
  faceless_source: string | null;
  presenter: string | null;
  faceless_reason: string | null;
  subniche: string | null;
  content_format: string | null;
  ai_summary: string | null;
  ai_error: string | null;
}

/** Procura por ID, @handle ou parte do título. */
export async function findChannels(db: Db, query: string, limit = 5): Promise<ChannelView[]> {
  const q = query.trim();
  const handle = q.startsWith("@") ? q.toLowerCase() : `@${q.toLowerCase()}`;
  const { rows } = await db.query<ChannelView>(
    `select c.*, n.name as niche_name from channels c left join niches n on n.id = c.niche_id
     where c.channel_id = $1 or lower(c.handle) = $2 or c.title ilike '%' || $3 || '%'
     order by (c.channel_id = $1) desc, (lower(c.handle) = $2) desc, c.subs desc nulls last
     limit $4`,
    [q, handle, q.replace(/[%_]/g, "\\$&"), limit],
  );
  return rows;
}

export interface ListChannelsFilter {
  nicheId?: number | null;
  /** true = só canais sem nicho. */
  noNiche?: boolean;
  via?: string;
  maxAgeDays?: number;
  maxSubs?: number;
  facelessOnly?: boolean;
  sort: "outlier" | "subs" | "age" | "added";
  limit: number;
}

export async function listChannels(db: Db, f: ListChannelsFilter): Promise<ChannelView[]> {
  const order = {
    outlier: "c.max_outlier_30d desc nulls last",
    subs: "c.subs desc nulls last",
    age: "c.age_days asc nulls last",
    added: "c.added_at desc",
  }[f.sort];
  const { rows } = await db.query<ChannelView>(
    `select c.*, n.name as niche_name from channels c left join niches n on n.id = c.niche_id
     where c.status = 'active'
       and ($1::int is null or c.niche_id = $1::int)
       and (not $2::boolean or c.niche_id is null)
       and ($3::text is null or c.discovered_via = $3::text)
       and ($4::double precision is null or c.age_days <= $4::double precision)
       and ($5::bigint is null or c.subs <= $5::bigint)
       and (not $7::boolean or c.is_faceless is true)
     order by ${order} limit $6`,
    [f.nicheId ?? null, Boolean(f.noNiche), f.via ?? null, f.maxAgeDays ?? null, f.maxSubs ?? null, f.limit, Boolean(f.facelessOnly)],
  );
  return rows;
}

export interface VideoView {
  video_id: string;
  channel_id: string;
  channel_title: string;
  title: string;
  published_at: Date;
  duration_sec: number | null;
  is_short: boolean;
  views: number | null;
  outlier: number | null;
  vph: number | null;
  vph_lifetime: number | null;
  subs: number | null;
}

export async function channelVideos(db: Db, channelId: string, order: "outlier" | "recent", limit: number): Promise<VideoView[]> {
  const orderBy = order === "outlier" ? "v.outlier desc nulls last" : "v.published_at desc";
  const { rows } = await db.query<VideoView>(
    `select v.*, c.title as channel_title, c.subs from videos v join channels c using (channel_id)
     where v.channel_id = $1 order by ${orderBy} limit $2`,
    [channelId, limit],
  );
  return rows;
}

export interface TopVideosFilter {
  since: Date;
  limit: number;
  minOutlier: number;
  shorts: "exclude" | "only" | "include";
  maxSubs?: number;
  nicheId?: number | null;
  facelessOnly?: boolean;
}

export async function topVideos(db: Db, f: TopVideosFilter): Promise<VideoView[]> {
  const shortsClause = f.shorts === "exclude" ? "and not v.is_short" : f.shorts === "only" ? "and v.is_short" : "";
  const { rows } = await db.query<VideoView>(
    `select v.*, c.title as channel_title, c.subs from videos v join channels c using (channel_id)
     where c.status = 'active' and v.published_at >= $1::timestamptz and v.outlier >= $2
       and ($4::bigint is null or c.subs <= $4::bigint)
       and ($5::int is null or c.niche_id = $5::int)
       and (not $6::boolean or c.is_faceless is true) ${shortsClause}
     order by v.outlier desc limit $3`,
    [f.since.toISOString(), f.minOutlier, f.limit, f.maxSubs ?? null, f.nicheId ?? null, Boolean(f.facelessOnly)],
  );
  return rows;
}

export async function countChannels(db: Db): Promise<{ active: number; gone: number; videos: number }> {
  const { rows } = await db.query<{ active: number; gone: number; videos: number }>(
    `select (select count(*) from channels where status = 'active')::int as active,
            (select count(*) from channels where status = 'gone')::int as gone,
            (select count(*) from videos)::int as videos`,
  );
  return rows[0] ?? { active: 0, gone: 0, videos: 0 };
}
