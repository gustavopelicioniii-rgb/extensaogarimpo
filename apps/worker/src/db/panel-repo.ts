import {
  monetizationVerdict,
  nichePhase,
  rarityOf,
  topScore,
  type ChannelCard,
  type ChannelRowApi,
  type FolderApi,
  type NicheRowApi,
  type NoteItem,
  type Rules,
  type SeriesPoint,
  type VideoCard,
} from "@minerador/core";
import type { Db } from "./client";
import { normalizeLanguage } from "../jobs/channel-signals";

type Row = Record<string, unknown>;

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

/** Views por dia de vida do canal: mostra canal novo que já junta muitas views. */
export function channelPace(totalViews: number | null, ageDays: number | null): number | null {
  if (totalViews === null || ageDays === null) return null;
  return Math.round(totalViews / Math.max(1, ageDays));
}

/** Idioma do canal: o revisado, senão o idioma de áudio mais declarado nos vídeos salvos. */
export const CHANNEL_LANGUAGE_SQL = `coalesce(nullif(c.ai_language, ''), (
  select split_part(replace(lower(v.default_audio_language), '_', '-'), '-', 1) from videos v
  where v.channel_id = c.channel_id and v.default_audio_language is not null and v.default_audio_language !~* '^(und|zxx|mul)'
  group by 1 order by count(*) desc, 1 limit 1))`;

/**
 * Filtro de idioma do canal pelo parâmetro `$n`: null (qualquer), "nao-pt" (tudo menos português, inclusive
 * desconhecido) ou um código (en, es…). Lê só a coluna `language`, gravada pela rotina diária: calcular na hora
 * levava quase 1 minuto, e uma expressão sobre duas colunas fazia o banco estimar mal quantos canais passam.
 */
export function languageFilterSql(param: string): string {
  return `(${param}::text is null or (${param}::text = 'nao-pt' and coalesce(c.language, '') <> 'pt') or c.language = ${param}::text)`;
}

/** Valor de idioma aceito nos filtros: "nao-pt" ou um código de 2 ou 3 letras. */
export const parseLanguageFilter = (raw: string | undefined | null): string | null =>
  raw && /^(nao-pt|[a-z]{2,3})$/.test(raw) ? raw : null;

export const CHANNEL_SELECT = `select c.*, n.name as niche_name, ${CHANNEL_LANGUAGE_SQL} as channel_language, mon.videos_checked as mon_checked, mon.videos_with_ads as mon_ads, mon.membership as mon_membership, mon.checked_at as mon_checked_at from channels c left join niches n on n.id = c.niche_id left join channel_monetization mon on mon.channel_id = c.channel_id`;

/** Mesmo veredito do core em SQL (para filtrar listas grandes). Exige o alias `mon` do CHANNEL_SELECT. */
export const MONETIZATION_SQL = `case
  when mon.membership then 'likely'
  when not coalesce(c.subs_hidden, false) and c.subs < 1000 then 'unlikely'
  when mon.videos_with_ads > 0 then 'likely'
  when mon.videos_checked >= 2 and mon.videos_with_ads = 0 then 'unlikely'
  else 'unknown' end`;

export function toChannelCard(r: Row, rules: Rules): ChannelCard {
  const subs = r.subs_hidden ? null : num(r.subs);
  return {
    channelId: String(r.channel_id),
    title: String(r.title),
    handle: str(r.handle),
    avatarUrl: str(r.avatar_url),
    status: String(r.status),
    subs,
    subsHidden: Boolean(r.subs_hidden),
    totalViews: num(r.total_views),
    videoCount: num(r.video_count),
    medianViewsLong: num(r.median_views_long),
    medianViewsShort: num(r.median_views_short),
    maxOutlier30d: num(r.max_outlier_30d),
    ageDays: num(r.age_days),
    ageSource: str(r.age_source),
    uploadsLast30d: num(r.uploads_last_30d),
    uploadIntervalDays: num(r.upload_interval_days),
    lastVideoAt: iso(r.last_video_at),
    subsGrowth7d: num(r.subs_growth_7d),
    subsGrowth30d: num(r.subs_growth_30d),
    viewsGrowth7d: num(r.views_growth_7d),
    viewsGrowth30d: num(r.views_growth_30d),
    isFaceless: r.is_faceless === null || r.is_faceless === undefined ? null : Boolean(r.is_faceless),
    facelessSource: str(r.faceless_source),
    facelessConfidence: num(r.faceless_confidence),
    nicheId: num(r.niche_id),
    nicheName: str(r.niche_name),
    subniche: str(r.subniche),
    discoveredVia: str(r.discovered_via),
    rarity: rarityOf(num(r.max_outlier_30d), subs, rules),
    lastRefreshedAt: iso(r.last_refreshed_at),
    country: str(r.country),
    language: str(r.channel_language),
    monetization: monetizationVerdict({
      subs,
      subsHidden: Boolean(r.subs_hidden),
      check: r.mon_checked === null || r.mon_checked === undefined ? null
        : { videosChecked: Number(r.mon_checked), videosWithAds: Number(r.mon_ads), membership: Boolean(r.mon_membership), checkedAt: iso(r.mon_checked_at)! },
    }).status,
  };
}

export const VIDEO_SELECT = `
  select v.video_id, v.channel_id, v.title, v.published_at, v.duration_sec, v.is_short, v.views, v.outlier,
         v.vph, v.vph_lifetime, v.thumb_url, v.last_refreshed_at as collected_at,
         case when v.is_short then c.median_views_short else c.median_views_long end as baseline_views,
         case when v.is_short then c.baseline_sample_short else c.baseline_sample_long end as baseline_sample, v.title_template, v.default_audio_language, v.category_id, c.niche_id, c.country as channel_country,
         c.title as channel_title, c.avatar_url as channel_avatar_url, c.subs, c.subs_hidden, c.is_faceless,
         n.name as niche_name
  from videos v join channels c using (channel_id) left join niches n on n.id = c.niche_id`;

export function toVideoCard(r: Row): VideoCard {
  return {
    baselineViews:num(r.baseline_views),baselineSample:num(r.baseline_sample),collectedAt:iso(r.collected_at),
    videoId: String(r.video_id),
    channelId: String(r.channel_id),
    channelTitle: String(r.channel_title),
    channelAvatarUrl: str(r.channel_avatar_url),
    subs: r.subs_hidden ? null : num(r.subs),
    title: String(r.title),
    publishedAt: iso(r.published_at)!,
    durationSec: num(r.duration_sec),
    isShort: Boolean(r.is_short),
    views: num(r.views),
    outlier: num(r.outlier),
    vph: num(r.vph),
    vphLifetime: num(r.vph_lifetime),
    // hqdefault existe para todo vídeo; maxres nem sempre.
    thumbUrl: `https://i.ytimg.com/vi/${String(r.video_id)}/hqdefault.jpg`,
    isFaceless: r.is_faceless === null || r.is_faceless === undefined ? null : Boolean(r.is_faceless),
    nicheName: str(r.niche_name),
    titleTemplate: str(r.title_template),
  };
}

/* ------------------------------------------------------------------ visão geral */

/**
 * Total de vídeos: na base grande, contar um por um levava 12 s a cada abertura do Resumo. A partir de
 * 50 mil vale a estimativa que o Postgres mantém na limpeza automática (diferença medida abaixo de 1%).
 */
const VIDEO_TOTAL_SQL = `(select case when reltuples >= 50000 then reltuples::bigint else (select count(*) from videos) end
  from pg_class where oid = 'videos'::regclass)`;

export async function overviewCounts(db: Db) {
  const { rows } = await db.query<Row>(
    `select (select count(*) from channels where status = 'active')::int as channels,
            (select count(*) from channels where status = 'active' and is_faceless)::int as faceless,
            (select count(*) from channels where status = 'gone')::int as gone,
            ${VIDEO_TOTAL_SQL}::int as videos,
            (select count(*) from niches)::int as niches,
            (select max(last_refreshed_at) from channels) as last_refresh_at`,
  );
  const r = rows[0]!;
  return {
    counts: { channels: Number(r.channels), faceless: Number(r.faceless), videos: Number(r.videos), niches: Number(r.niches), gone: Number(r.gone) },
    lastRefreshAt: iso(r.last_refresh_at),
  };
}

/** Janelas do TOP, em dias: a seguinte só completa o que faltou na anterior. */
const TOP_WINDOWS = [3, 7, 30];

/**
 * TOP do dia: os destaques publicados nos últimos 3 dias, um por canal, completados com mais antigos só se faltar.
 * A janela curta é o que faz a lista girar: a nota de todos cai no mesmo ritmo, então numa janela longa a ordem congela.
 */
export async function topOfDay(db: Db, now: Date, limit: number): Promise<VideoCard[]> {
  const picked: VideoCard[] = [];
  const channels = new Set<string>();
  for (const days of TOP_WINDOWS) {
    for (const card of await topCandidates(db, now, days)) {
      if (picked.length >= limit) return picked;
      if (channels.has(card.channelId)) continue;
      channels.add(card.channelId);
      picked.push(card);
    }
  }
  return picked;
}

/** Candidatos de uma janela, pontuados por topScore; canais "com rosto" ficam de fora. */
async function topCandidates(db: Db, now: Date, days: number): Promise<VideoCard[]> {
  // Escolhe os 300 pelo índice enxuto (videos_pub_slim_idx) e só abre a linha inteira dos escolhidos.
  const { rows } = await db.query<Row>(
    `with picked as materialized (
       select v.video_id from videos v join channels c using (channel_id)
       where c.status = 'active' and not v.is_short and v.outlier >= 2 and c.is_faceless is not false
         and v.published_at >= $1::timestamptz
       order by v.outlier desc limit 300)
     ${VIDEO_SELECT} where v.video_id in (select video_id from picked)
     order by v.outlier desc`,
    [new Date(now.getTime() - days * 86_400_000).toISOString()],
  );
  return rows
    .map((r) => {
      const card = toVideoCard(r);
      return { ...card, score: topScore(card.outlier ?? 0, new Date(card.publishedAt), card.subs, now) };
    })
    .sort((a, b) => b.score - a.score);
}

/* ------------------------------------------------------------------ vídeos */

export interface VideoFilter {
  days: number;
  nicheId?: number | null;
  faceless?: boolean;
  shorts: "exclude" | "include" | "only";
  maxSubs?: number | null;
  minOutlier?: number;
  q?: string | null;
  /** Só canais salvos em alguma pasta ("Meus outliers"). */
  saved?: boolean;
  folderId?: number | null;
  run?: number | "latest" | null;
  /** Idioma do canal: "nao-pt" ou um código (en, es…). */
  language?: string | null;
  sort: "outlier" | "vph" | "views" | "recent";
  limit: number;
  offset: number;
}

export async function listVideos(db: Db, f: VideoFilter, now: Date): Promise<{ items: VideoCard[]; total: number }> {
  const order = {
    outlier: "v.outlier desc nulls last",
    vph: "coalesce(v.vph, v.vph_lifetime) desc nulls last",
    views: "v.views desc nulls last",
    recent: "v.published_at desc",
  }[f.sort];
  const where = `
    where c.status = 'active' and v.published_at >= $1::timestamptz
      and ($2::int is null or c.niche_id = $2::int)
      and (not $3::boolean or c.is_faceless is true)
      and ($4::text = 'include' or ($4::text = 'only') = v.is_short)
      and ($5::bigint is null or c.subs <= $5::bigint)
      and ($6::double precision is null or v.outlier >= $6::double precision)
      and ($7::text is null or v.video_id in (
        select t.video_id from videos t where t.title ilike '%' || $7::text || '%'
        union select t.video_id from videos t join channels tc using (channel_id) where tc.title ilike '%' || $7::text || '%'
      ))
      and (not $8::boolean or exists (select 1 from folder_channels fc where fc.channel_id = c.channel_id))
      and ($9::int is null or exists (select 1 from folder_channels fc where fc.channel_id = c.channel_id and fc.folder_id = $9::int))
      and (not $10::boolean or exists (
        select 1 from discovery_candidates dc
        where dc.channel_id = c.channel_id and dc.decision in ('added', 'known', 'skipped')
          and dc.run_id = coalesce($11::int, (
            select id from discovery_runs
            where kind = 'search' and source like 'Busca de canais · %'
              and not dry_run and finished_at is not null and error is null
            order by id desc limit 1
          ))
      ))
      and ${languageFilterSql("$12")}`;
  const params = [
    new Date(now.getTime() - f.days * 86_400_000).toISOString(),
    f.nicheId ?? null,
    Boolean(f.faceless),
    f.shorts,
    f.maxSubs ?? null,
    f.minOutlier ?? null,
    f.q?.trim() ? f.q.trim().replace(/[%_\\]/g, "\\$&") : null,
    Boolean(f.saved),
    f.folderId ?? null,
    f.run != null,
    typeof f.run === "number" ? f.run : null,
    f.language ?? null,
  ];
  // Primeiro só os IDs (índice enxuto, sem abrir a linha inteira do vídeo); depois os dados completos dos escolhidos.
  const tail = `order by ${order}, v.views desc nulls last, v.published_at desc, v.video_id`;
  const [items, total] = await Promise.all([
    db.query<Row>(`with picked as (select v.video_id from videos v join channels c using (channel_id) ${where} ${tail} limit $13 offset $14)
      ${VIDEO_SELECT} where v.video_id in (select video_id from picked) ${tail}`, [...params, f.limit, f.offset]),
    db.query<{ n: number }>(`select count(*)::int as n from videos v join channels c using (channel_id) ${where}`, params),
  ]);
  return { items: items.rows.map(toVideoCard), total: Number(total.rows[0]?.n ?? 0) };
}

export async function channelAnalysis(db: Db, id: string) {
  const [top, tags, formats] = await Promise.all([
    db.query<Row>(`${VIDEO_SELECT} where v.channel_id = $1 and v.views is not null order by v.views desc, v.published_at desc, v.video_id limit 12`, [id]),
    db.query<{ word: string; videos: number }>(`select lower(trim(tag)) as word, count(distinct v.video_id)::int as videos
      from videos v cross join lateral jsonb_array_elements_text(v.tags) as tags(tag)
      where v.channel_id = $1 and trim(tag) <> '' group by 1 order by 2 desc, 1 limit 24`, [id]),
    db.query<{ name: string; videos: number; medianViews: number }>(`select
      case when is_short then 'Shorts' when duration_sec < 720 then 'Até 12 min'
        when duration_sec <= 1500 then '12 a 25 min' else 'Acima de 25 min' end as name,
      count(*)::int as videos, percentile_cont(0.5) within group (order by views) as "medianViews"
      from videos where channel_id = $1 and views is not null and duration_sec > 0 and live_status is null
      group by 1 order by "medianViews" desc, name`, [id]),
  ]);
  return { mostViewed: top.rows.map(toVideoCard), keywords: tags.rows, formats: formats.rows };
}

export async function discoveryVideoCards(db: Db, runId: number, since: Date): Promise<VideoCard[]> {
  const { rows } = await db.query<Row>(`
    select * from (
      select cards.*, row_number() over (partition by cards.channel_id
        order by cards.views desc nulls last, cards.published_at desc, cards.video_id) as position
      from (${VIDEO_SELECT} where v.published_at >= $2 and exists (
        select 1 from discovery_candidates dc where dc.run_id = $1
          and dc.channel_id = v.channel_id and dc.decision in ('added', 'known', 'skipped')
      )) cards
    ) ranked where position <= 3 order by channel_id, position
  `, [runId, since.toISOString()]);
  return rows.map(toVideoCard);
}

export async function channelVideoCards(db: Db, channelId: string, order: "outlier" | "recent", limit: number): Promise<VideoCard[]> {
  const orderBy = order === "outlier" ? "v.outlier desc nulls last" : "v.published_at desc";
  const { rows } = await db.query<Row>(`${VIDEO_SELECT} where v.channel_id = $1 order by ${orderBy} limit $2`, [channelId, limit]);
  return rows.map(toVideoCard);
}

/* ------------------------------------------------------------------ canais */

export interface ChannelFilter {
  nicheId?: number | null;
  noNiche?: boolean;
  faceless?: "yes" | "no" | "unknown" | null;
  via?: string | null;
  maxAgeDays?: number | null;
  maxSubs?: number | null;
  rarity?: "raro" | "epico" | "lendario" | null;
  q?: string | null;
  folderId?: number | null;
  monetization?: "likely" | "unlikely" | "unknown" | null;
  /** Idioma do canal: "nao-pt" ou um código (en, es…). */
  language?: string | null;
  sort: "outlier" | "subs" | "age" | "added" | "growth";
  limit: number;
}

export async function listChannelCards(db: Db, f: ChannelFilter, rules: Rules): Promise<ChannelCard[]> {
  const order = {
    outlier: "c.max_outlier_30d desc nulls last",
    subs: "c.subs desc nulls last",
    age: "c.age_days asc nulls last",
    added: "c.added_at desc",
    growth: "c.subs_growth_7d desc nulls last",
  }[f.sort];
  const { rows } = await db.query<Row>(
    `${CHANNEL_SELECT}
     where c.status = 'active'
       and ($1::int is null or c.niche_id = $1::int)
       and (not $2::boolean or c.niche_id is null)
       and ($3::text is null or ($3::text = 'yes' and c.is_faceless is true) or ($3::text = 'no' and c.is_faceless is false)
            or ($3::text = 'unknown' and c.is_faceless is null))
       and ($4::text is null or c.discovered_via = $4::text)
       and ($5::double precision is null or c.age_days <= $5::double precision)
       and ($6::bigint is null or c.subs <= $6::bigint)
       and ($7::text is null or c.title ilike '%' || $7::text || '%' or c.handle ilike '%' || $7::text || '%')
       and ($8::int is null or exists (select 1 from folder_channels fc where fc.channel_id = c.channel_id and fc.folder_id = $8::int))
       and ($10::text is null or (${MONETIZATION_SQL}) = $10::text)
       and ${languageFilterSql("$11")}
     order by ${order} limit $9`,
    [
      f.nicheId ?? null,
      Boolean(f.noNiche),
      f.faceless ?? null,
      f.via ?? null,
      f.maxAgeDays ?? null,
      f.maxSubs ?? null,
      f.q?.trim() ? f.q.trim().replace(/[%_\\]/g, "\\$&") : null,
      f.folderId ?? null,
      // Raridade é calculada em JS; pega mais linhas e filtra depois.
      f.rarity ? Math.max(f.limit * 5, 500) : f.limit,
      f.monetization ?? null,
      f.language ?? null,
    ],
  );
  const cards = rows.map((r) => toChannelCard(r, rules));
  return (f.rarity ? cards.filter((c) => c.rarity === f.rarity) : cards).slice(0, f.limit);
}

export async function channelCardsByIds(db: Db, ids: string[], rules: Rules): Promise<Map<string, ChannelCard>> {
  if (!ids.length) return new Map();
  const { rows } = await db.query<Row>(
    `${CHANNEL_SELECT} where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [JSON.stringify(ids)],
  );
  return new Map(rows.map((r) => [String(r.channel_id), toChannelCard(r, rules)]));
}

/** Canais novos (até `maxAgeDays`) ordenados pelo crescimento de inscritos, depois pelo outlier. */
export async function newGrowingChannels(db: Db, maxAgeDays: number, limit: number, rules: Rules): Promise<ChannelCard[]> {
  const { rows } = await db.query<Row>(
    `${CHANNEL_SELECT}
     where c.status = 'active' and c.age_days <= $1 and c.is_faceless is not false
     order by c.subs_growth_7d desc nulls last, c.max_outlier_30d desc nulls last limit $2`,
    [maxAgeDays, limit],
  );
  return rows.map((r) => toChannelCard(r, rules));
}

export async function channelRow(db: Db, channelId: string): Promise<Row | null> {
  const { rows } = await db.query<Row>(`${CHANNEL_SELECT} where c.channel_id = $1`, [channelId]);
  return rows[0] ?? null;
}

export async function channelSeries(db: Db, channelId: string): Promise<SeriesPoint[]> {
  const { rows } = await db.query<Row>(
    "select taken_at, subs, total_views from channel_snapshots where channel_id = $1 order by taken_at",
    [channelId],
  );
  return rows.map((r) => ({ takenAt: iso(r.taken_at)!, subs: num(r.subs), totalViews: num(r.total_views) }));
}

/* ------------------------------------------------------------------ nichos */

export async function nicheRows(db: Db): Promise<NicheRowApi[]> {
  const { rows } = await db.query<Row>(
    `select n.id, n.name,
            count(c.channel_id)::int as channels,
            count(c.channel_id) filter (where c.is_faceless)::int as faceless,
            count(c.channel_id) filter (where c.age_days <= 90)::int as young,
            count(c.channel_id) filter (where c.max_outlier_30d >= 5)::int as hot,
            coalesce(json_agg(c.max_outlier_30d) filter (where c.max_outlier_30d is not null), '[]'::json) as outliers,
            (select count(*) from discovery_queries q where q.niche_id = n.id)::int as queries
     from niches n left join channels c on c.niche_id = n.id and c.status = 'active'
     group by n.id, n.name`,
  );
  return rows
    .map((r) => {
      const outliers = (r.outliers as unknown[]).map(Number);
      const stats = { channels: Number(r.channels), young: Number(r.young), hot: Number(r.hot), outliers };
      return {
        id: Number(r.id),
        name: String(r.name),
        channels: stats.channels,
        faceless: Number(r.faceless),
        young: stats.young,
        hot: stats.hot,
        queries: Number(r.queries),
        ...nichePhase(stats),
      };
    })
    .sort((a, b) => b.score - a.score || b.channels - a.channels);
}

/* ------------------------------------------------------------------ pastas e notas */

export async function listFolders(db: Db): Promise<FolderApi[]> {
  const { rows } = await db.query<Row>(
    `select f.id, f.name, count(fc.channel_id)::int as channels
     from folders f left join folder_channels fc on fc.folder_id = f.id
     group by f.id, f.name order by lower(f.name)`,
  );
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), channels: Number(r.channels) }));
}

export async function createFolder(db: Db, name: string): Promise<FolderApi> {
  const clean = name.trim();
  if (!clean) throw new Error("Nome da pasta vazio.");
  const { rows } = await db.query<Row>(
    `insert into folders (name) values ($1) on conflict (lower(name)) do update set name = folders.name returning id, name`,
    [clean],
  );
  return { id: Number(rows[0]!.id), name: String(rows[0]!.name), channels: 0 };
}

export async function deleteFolder(db: Db, id: number): Promise<boolean> {
  const { rows } = await db.query<Row>("delete from folders where id = $1 returning id", [id]);
  return rows.length > 0;
}

export async function addToFolder(db: Db, folderId: number, channelId: string): Promise<void> {
  await db.query("insert into folder_channels (folder_id, channel_id) values ($1, $2) on conflict do nothing", [folderId, channelId]);
}

export async function removeFromFolder(db: Db, folderId: number, channelId: string): Promise<void> {
  await db.query("delete from folder_channels where folder_id = $1 and channel_id = $2", [folderId, channelId]);
}

export async function channelFolderIds(db: Db, channelId: string): Promise<Set<number>> {
  const { rows } = await db.query<Row>("select folder_id from folder_channels where channel_id = $1", [channelId]);
  return new Set(rows.map((r) => Number(r.folder_id)));
}

export async function folderChannelIds(db: Db, folderId: number): Promise<string[]> {
  const { rows } = await db.query<Row>("select channel_id from folder_channels where folder_id = $1 order by added_at", [folderId]);
  return rows.map((r) => String(r.channel_id));
}

export async function listNotes(db: Db, channelId: string): Promise<NoteItem[]> {
  const { rows } = await db.query<Row>(
    "select id, text, created_at from channel_notes where channel_id = $1 order by created_at desc, id desc",
    [channelId],
  );
  return rows.map((r) => ({ id: Number(r.id), text: String(r.text), createdAt: iso(r.created_at)! }));
}

export async function addNote(db: Db, channelId: string, text: string): Promise<NoteItem> {
  const clean = text.trim();
  if (!clean) throw new Error("Nota vazia.");
  const { rows } = await db.query<Row>(
    "insert into channel_notes (channel_id, text) values ($1, $2) returning id, text, created_at",
    [channelId, clean.slice(0, 5000)],
  );
  const r = rows[0]!;
  return { id: Number(r.id), text: String(r.text), createdAt: iso(r.created_at)! };
}

export async function deleteNote(db: Db, id: number): Promise<boolean> {
  const { rows } = await db.query<Row>("delete from channel_notes where id = $1 returning id", [id]);
  return rows.length > 0;
}

/* ------------------------------------------------------------ linhas de canal (com 4 vídeos) */

const pct = (growth: number | null, total: number | null) =>
  growth === null || total === null || total - growth <= 0 ? null : Math.round((growth / (total - growth)) * 1000) / 10;

/**
 * Linhas ricas de canal, na ordem dos IDs: números, crescimento em %, "em alta", pastas,
 * quem achou, "+N parecidos" e 4 vídeos de destaque.
 */
export async function channelRowsByIds(
  db: Db,
  ids: string[],
  rules: Rules,
  now: Date,
): Promise<ChannelRowApi[]> {
  if (!ids.length) return [];
  const idsJson = JSON.stringify(ids);
  const recent = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const [chs, vids, folders] = await Promise.all([
    db.query<Row>(`${CHANNEL_SELECT} where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`, [idsJson]),
    db.query<Row>(
      `select * from (
         select v.video_id, v.channel_id, v.title, v.published_at, v.duration_sec, v.is_short, v.views, v.outlier,
                v.vph, v.vph_lifetime, v.thumb_url, v.last_refreshed_at as collected_at,
         case when v.is_short then c.median_views_short else c.median_views_long end as baseline_views,
         case when v.is_short then c.baseline_sample_short else c.baseline_sample_long end as baseline_sample, v.title_template,
                c.title as channel_title, c.avatar_url as channel_avatar_url, c.subs, c.subs_hidden, c.is_faceless,
                n.name as niche_name,
                row_number() over (partition by v.channel_id
                                   order by v.is_short asc, (v.published_at >= $2::timestamptz) desc,
                                            v.outlier desc nulls last, v.views desc nulls last) as rn
         from videos v join channels c using (channel_id) left join niches n on n.id = c.niche_id
         where v.channel_id in (select jsonb_array_elements_text($1::jsonb))
       ) t where rn <= 4 order by channel_id, rn`,
      [idsJson, recent],
    ),
    db.query<Row>(
      `select fc.channel_id, f.id, f.name from folder_channels fc join folders f on f.id = fc.folder_id
       where fc.channel_id in (select jsonb_array_elements_text($1::jsonb)) order by lower(f.name)`,
      [idsJson],
    ),
  ]);
  const byId = new Map(chs.rows.map((r) => [String(r.channel_id), r]));
  const finderIds = [...new Set(chs.rows.map((r) => r.found_by_channel_id).filter((x): x is string => typeof x === "string"))];
  const finders = finderIds.length
    ? await db.query<Row>(`${CHANNEL_SELECT} where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(finderIds)])
    : { rows: [] as Row[] };
  const finderById = new Map(finders.rows.map((r) => [String(r.channel_id), r]));
  const videosBy = new Map<string, VideoCard[]>();
  for (const v of vids.rows) {
    const list = videosBy.get(String(v.channel_id)) ?? [];
    list.push(toVideoCard(v));
    videosBy.set(String(v.channel_id), list);
  }
  const foldersBy = new Map<string, { id: number; name: string }[]>();
  for (const f of folders.rows) {
    const list = foldersBy.get(String(f.channel_id)) ?? [];
    list.push({ id: Number(f.id), name: String(f.name) });
    foldersBy.set(String(f.channel_id), list);
  }
  const thirtyDays = now.getTime() - 30 * 86_400_000;
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const card = toChannelCard(r, rules);
    const finder = typeof r.found_by_channel_id === "string" ? finderById.get(r.found_by_channel_id) : undefined;
    const row: ChannelRowApi = {
      ...card,
      addedAt: iso(r.added_at)!,
      avgViews: card.totalViews !== null && card.videoCount ? Math.round(card.totalViews / card.videoCount) : null,
      views7dPct: pct(card.viewsGrowth7d, card.totalViews),
      subs7dPct: pct(card.subsGrowth7d, card.subs),
      hot: (card.maxOutlier30d ?? 0) >= rules.hotMinOutlier && card.lastVideoAt !== null && new Date(card.lastVideoAt).getTime() >= thirtyDays,
      similarCount: num(r.similar_count),
      pace: channelPace(card.totalViews, card.ageDays),
      language: normalizeLanguage(str(r.channel_language) ?? ""),
      folders: foldersBy.get(id) ?? [],
      videos: videosBy.get(id) ?? [],
      foundBy: finder
        ? { channelId: String(finder.channel_id), title: String(finder.title), avatarUrl: str(finder.avatar_url), nicheName: str(finder.niche_name) }
        : null,
    };
    return [row];
  });
}

/** Todos os canais em alguma pasta (ou numa pasta), salvos mais recentemente primeiro. */
export async function savedChannelIds(db: Db, folderId: number | null): Promise<string[]> {
  const { rows } = await db.query<Row>(
    `select fc.channel_id, max(fc.added_at) as at from folder_channels fc join channels c using (channel_id)
     where c.status = 'active' and ($1::int is null or fc.folder_id = $1::int)
     group by fc.channel_id order by at desc`,
    [folderId],
  );
  return rows.map((r) => String(r.channel_id));
}

/** Canais achados por canais da base, mais recentes primeiro. */
export async function foundChannelIds(db: Db, since: Date): Promise<{ channelId: string; finderId: string }[]> {
  const { rows } = await db.query<Row>(
    `select channel_id, found_by_channel_id from channels
     where status = 'active' and found_by_channel_id is not null and added_at >= $1::timestamptz
     order by added_at desc limit 500`,
    [since.toISOString()],
  );
  return rows.map((r) => ({ channelId: String(r.channel_id), finderId: String(r.found_by_channel_id) }));
}

/** Canais que entraram na base desde `since`, mais recentes primeiro. */
export async function addedChannels(db: Db, since: Date): Promise<{ channelId: string; addedAt: Date }[]> {
  const { rows } = await db.query<Row>(
    `select channel_id, added_at from channels where status = 'active' and added_at >= $1::timestamptz
     order by added_at desc limit 300`,
    [since.toISOString()],
  );
  return rows.map((r) => ({ channelId: String(r.channel_id), addedAt: new Date(r.added_at as string) }));
}

export async function baseCounts(db: Db, now: Date) {
  const { rows } = await db.query<Row>(
    `select (select count(distinct channel_id) from folder_channels)::int as saved,
            (select count(*) from channels where status = 'active' and found_by_channel_id is not null and added_at >= $1::timestamptz)::int as found7d,
            (select count(*) from channels where status = 'active' and added_at >= $2::timestamptz)::int as added_today`,
    [new Date(now.getTime() - 7 * 86_400_000).toISOString(), new Date(now.getTime() - 24 * 3_600_000).toISOString()],
  );
  const r = rows[0] ?? {};
  return { saved: Number(r.saved ?? 0), found7d: Number(r.found7d ?? 0), addedToday: Number(r.added_today ?? 0) };
}
