import { randomUUID } from "node:crypto";
import { ALWAYS_BLOCKED_NICHES, blockedNicheReason, matchesRadarPreferences, type RadarPreferences } from "@minerador/core";
import { z } from "zod";
export const RadarPreferencesSchema = z.object({ topic:z.string().trim().max(100), languages:z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1).max(4), format:z.enum(["all","long","shorts"]), maxSubs:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable() });
import { DAY_MS, type RadarFeed, type RadarSettings, type Rules } from "@minerador/core";
import type { Db } from "../db/client";
import { channelCardsByIds, toVideoCard, VIDEO_SELECT } from "../db/panel-repo";
import { getRules, upsertVideos, type VideoRow } from "../db/repo";
import { toVideoRow } from "../youtube/mappers";
import { QuotaExceededError } from "../youtube/quota";
import { audioLanguage, normalizeLanguage } from "./channel-signals";
import { recalcChannel } from "./recalc";
import { refreshChannels, type RefreshContext } from "./refresh";

const MARKETS = [{ region: "BR", language: "pt" }, { region: "US", language: "en" }] as const;
const WINDOW_DAYS = 7;
const LEASE_MINUTES = 6;
const CATEGORY_NAMES: Record<string, string> = {
  "1": "Cinema e animação", "2": "Carros e motos", "10": "Música", "15": "Animais",
  "17": "Esportes", "19": "Viagens", "20": "Games", "22": "Pessoas e blogs",
  "23": "Comédia", "24": "Entretenimento", "25": "Notícias e política",
  "26": "Tutoriais e estilo", "27": "Educação", "28": "Ciência e tecnologia", "29": "Causas sociais",
};

export function saoPauloDay(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map((key) => parts.find((part) => part.type === key)?.value).join("-");
}

export async function updateRadar(db: Db, settings: RadarSettings): Promise<void> {
  await db.query("update daily_radar set enabled = $1, channel_limit = $2, preferences = $3::jsonb where id = 1", [settings.enabled, settings.channelLimit, settings.preferences ? JSON.stringify(RadarPreferencesSchema.parse(settings.preferences)) : null]);
}

export async function readRadar(db: Db, scheduled: boolean, filters: { country?: string; language?: string; days?: number } = {}): Promise<RadarFeed> {
  const { rows: [state] } = await db.query<{
    enabled: boolean; channel_limit: number; preferences: RadarPreferences | null; running: boolean; completed_at: string | Date | null;
    last_error: string | null; scanned: number; channel_ids: string[]; video_ids: string[];
  }>(`select enabled, channel_limit, preferences, coalesce(lease is not null and started_at > now() - interval '${LEASE_MINUTES} minutes', false) as running,
    completed_at, case when lease is not null and started_at <= now() - interval '${LEASE_MINUTES} minutes'
      then 'A varredura foi interrompida. Execute novamente.' else last_error end as last_error,
    scanned, channel_ids, video_ids from daily_radar where id = 1`);
  if (!state) throw new Error("Configurações da varredura indisponíveis.");
  const [rules, collected] = await Promise.all([getRules(db), radarVideos(db, state.video_ids)]);
  const since = state.completed_at && filters.days ? new Date(state.completed_at).getTime() - filters.days * DAY_MS : -Infinity;
  const entries = collected.filter(({ video, country }) =>
    matchesRadarPreferences(video, state.preferences ?? undefined) &&
    (!filters.country || filters.country === country) &&
    (!filters.language || filters.language === video.audioLanguage) &&
    Date.parse(video.publishedAt) >= since);
  const videos = entries.map(({ video }) => video);
  const groups = new Map<string, RadarFeed["topics"][number] & { channelIds: Set<string> }>();
  for (const { video, categoryId, nicheId } of entries) {
    const name = video.nicheName ?? CATEGORY_NAMES[categoryId];
    if (!name) continue;
    const key = nicheId === null ? `category:${categoryId}` : `niche:${nicheId}`;
    const group = groups.get(key) ?? { name, nicheId, cover: video.thumbUrl, count: 0, pace: 0, channels: 0, channelIds: new Set<string>(), references: [] };
    group.count++;
    group.pace += video.vph ?? video.vphLifetime ?? 0;
    group.channelIds.add(video.channelId);
    if (group.references.length < 2 && !group.references.some((reference) => reference.channelId === video.channelId)) group.references.push(video);
    groups.set(key, group);
  }
  const topics = [...groups.values()].map(({ channelIds, ...topic }) => ({ ...topic, channels: channelIds.size }))
    .sort((a, b) => Number(b.channels >= 2) - Number(a.channels >= 2) || b.pace - a.pace || b.count - a.count);
  const cards = await channelCardsByIds(db, state.channel_ids, rules);
  const channels = state.channel_ids.flatMap((id) => {
    const channel = cards.get(id);
    const video = videos.find((item) => item.channelId === id);
    return channel?.status === "active" && video ? [{ channel, video }] : [];
  });
  return {
    settings: { enabled: state.enabled, channelLimit: state.channel_limit, ...(state.preferences ? {preferences:state.preferences} : {}) },
    running: state.running, scheduled, completedAt: state.completed_at ? new Date(state.completed_at).toISOString() : null,
    error: state.last_error, scanned: state.scanned, videos, channels, topics,
  };
}

async function radarVideos(db: Db, ids: string[]) {
  if (!ids.length) return [];
  const { rows } = await db.query(`${VIDEO_SELECT}
    where c.status = 'active' and c.is_faceless is not false
      and v.video_id in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(ids)]);
  const byId = new Map(rows.map((row) => [String(row.video_id), {
    video: { ...toVideoCard(row), audioLanguage: normalizeLanguage(String(row.default_audio_language ?? "")) },
    categoryId: String(row.category_id ?? ""),
    country: String(row.channel_country ?? "").toUpperCase(),
    nicheId: row.niche_id == null ? null : Number(row.niche_id),
  }]));
  return ids.flatMap((id) => byId.get(id) ?? [])
    .sort((a, b) => Number(b.video.isFaceless === true) - Number(a.video.isFaceless === true));
}

function alternate<T>(groups: T[][]): T[] {
  return Array.from({ length: Math.max(...groups.map((group) => group.length)) }, (_, i) =>
    groups.flatMap((group) => group.slice(i, i + 1))).flat();
}

function seedChannels(videos: VideoRow[], chart: Set<string>, language: string, now: number): string[] {
  const eligible = videos.filter((video) => !audioLanguage(video) || audioLanguage(video) === language);
  const score = (video: VideoRow) => (video.views ?? 0) / Math.max(6, (now - Date.parse(video.published_at)) / 3_600_000);
  eligible.sort((a, b) => Number(audioLanguage(b) === language) - Number(audioLanguage(a) === language)
    || Number(a.is_short) - Number(b.is_short) || score(b) - score(a));
  return [...new Set(alternate([
    eligible.filter((video) => chart.has(video.video_id)),
    eligible.filter((video) => !chart.has(video.video_id)),
  ]).map((video) => video.channel_id))];
}

async function rankVideos(db: Db, ids: string[], since: Date, now: Date, languages: string[] = MARKETS.map(m=>m.language)) {
  const { rows } = await db.query<{ video_id: string; channel_id: string; audio: string | null }>(`
    select v.video_id, v.channel_id, v.default_audio_language as audio
    from videos v join channels c using (channel_id)
    where c.status = 'active' and c.is_faceless is not false and v.channel_id in (select jsonb_array_elements_text($1::jsonb))
      and v.published_at between $2 and $3 and v.live_status is null and v.views > 0
    order by v.is_short, coalesce(v.vph, v.vph_lifetime, 0) * sqrt(greatest(1, least(25, coalesce(v.outlier, 1)))) desc,
      v.views desc, v.video_id`, [JSON.stringify(ids), since.toISOString(), now.toISOString()]);
  const preferred = rows.filter((row) => languages.some(language => language === normalizeLanguage(row.audio ?? "")));
  const known = alternate(languages.map(language => preferred.filter((row) => normalizeLanguage(row.audio ?? "") === language)));
  const ordered = [...known, ...rows.filter((row) => !normalizeLanguage(row.audio ?? ""))];
  const channels = [...new Set(ordered.map((row) => row.channel_id))];
  // Um vídeo por canal antes de oferecer uma segunda referência do mesmo canal.
  const groups = new Map<string, typeof ordered>();
  for (const row of ordered) {
    const group = groups.get(row.channel_id);
    if (group) group.push(row);
    else groups.set(row.channel_id, [row]);
  }
  return { channelIds: channels, videoIds: alternate([...groups.values()]).slice(0, 60).map((row) => row.video_id) };
}

async function collect(ctx: RefreshContext, limit: number, now: Date, preferences?: RadarPreferences) {
  const since = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  const seeds = new Map<string, VideoRow>();
  const groups: string[][] = [];
  const titles = new Map<string, string>();
  const markets = preferences ? preferences.languages.map(language=>({language,region:({pt:"BR",en:"US",de:"DE",ru:"RU",es:"ES",fr:"FR"} as Record<string,string>)[language] ?? "US"})) : MARKETS;
  for (const { region, language } of markets) {
    const popular = preferences?.topic ? [] : await ctx.yt.popularVideos(region);
    const results = await ctx.yt.searchVideoPage({ q: preferences?.topic ?? "", regionCode: region, relevanceLanguage: language, publishedAfter: since, order: "viewCount" });
    const videos = [...popular, ...await ctx.yt.videosByIds(results.hits.map((hit) => hit.videoId))];
    for (const { snippet } of videos) if (snippet?.channelId && snippet.channelTitle) titles.set(snippet.channelId, snippet.channelTitle);
    const recent = videos.map((video) => toVideoRow(video, ctx.rules)).filter((row): row is VideoRow =>
      row !== null && (!preferences || preferences.format === "all" || row.is_short === (preferences.format === "shorts")) && row.live_status === null && Date.parse(row.published_at) >= since.getTime()
      && Date.parse(row.published_at) <= now.getTime());
    for (const row of recent) seeds.set(row.video_id, row);
    groups.push(seedChannels(recent, new Set(popular.map((video) => video.id)), language, now.getTime()));
  }
  const candidates = [...new Set(alternate(groups))];
  const { rows: tracked } = await ctx.db.query<{ channel_id: string }>(`
    select c.channel_id from channels c join videos v using (channel_id)
    where c.status = 'active' and c.is_faceless is true and v.published_at between $1 and $2
      and split_part(replace(lower(v.default_audio_language), '_', '-'), '-', 1) in (select jsonb_array_elements_text($4::jsonb))
    group by c.channel_id order by max(coalesce(v.vph, v.vph_lifetime, 0)) desc, c.channel_id limit $3`,
    [since.toISOString(), now.toISOString(), limit, JSON.stringify(preferences?.languages ?? ["pt","en"])]);
  const pool = [...new Set([...candidates, ...tracked.map((row) => row.channel_id)])];
  const known = await channelCardsByIds(ctx.db, pool, ctx.rules);
  // Emissoras e notícias saem antes de ocupar vaga ou gastar cota; as que o nome não denuncia são
  // barradas em refreshChannels, com os inscritos e a categoria dos vídeos em mãos.
  const allowed = pool.filter((id) => !blockedNicheReason({
    channelTitle: known.get(id)?.title ?? titles.get(id) ?? "",
    subs: known.get(id)?.subs ?? null,
    videos: [...seeds.values()].filter((video) => video.channel_id === id),
  }, ALWAYS_BLOCKED_NICHES));
  const ids = [
    ...allowed.filter((id) => known.get(id)?.isFaceless === true),
    ...allowed.filter((id) => known.get(id)?.isFaceless == null),
  ].slice(0, limit);
  const rules: Rules = { ...ctx.rules, maxVideosPerChannel: Math.min(20, ctx.rules.maxVideosPerChannel) };
  const refreshed = await refreshChannels({ ...ctx, rules, clock: () => now }, ids, { discoveredVia: "radar", requireVideos: true, excludeNiches: ALWAYS_BLOCKED_NICHES });
  if (refreshed.quotaExhausted) throw new QuotaExceededError("Cota insuficiente para concluir a varredura.");
  const cards = await channelCardsByIds(ctx.db, ids, rules);
  const { rows: measured } = await ctx.db.query<{ video_id: string }>(
    "select video_id from videos where last_refreshed_at >= $2 and video_id in (select jsonb_array_elements_text($1::jsonb))",
    [JSON.stringify([...seeds.keys()]), now.toISOString()],
  );
  const measuredIds = new Set(measured.map((row) => row.video_id));
  const extras = [...seeds.values()].filter((row) => cards.get(row.channel_id)?.status === "active" && !measuredIds.has(row.video_id));
  await upsertVideos(ctx.db, extras, now, rules.videoSnapshotMaxVideoAgeDays);
  for (const id of new Set(extras.map((row) => row.channel_id))) await recalcChannel(ctx.db, id, rules, now);
  const eligibleIds = ids.filter(id=>!preferences || preferences.maxSubs === null || (cards.get(id)?.subs != null && cards.get(id)!.subs! <= preferences.maxSubs));
  return { ...await rankVideos(ctx.db, eligibleIds, since, now, preferences?.languages), scanned: refreshed.refreshed };
}

export async function runRadar(ctx: RefreshContext, manual = false): Promise<{ scanned: number; videos: number } | null> {
  const now = (ctx.clock ?? (() => new Date()))();
  const day = saoPauloDay(now);
  const lease = randomUUID();
  const { rows: [claimed] } = await ctx.db.query<{ channel_limit: number; preferences: RadarPreferences | null }>(`
    update daily_radar set lease = $1, started_at = $2, last_error = null
    where id = 1 and (lease is null or started_at <= $2::timestamptz - interval '${LEASE_MINUTES} minutes')
      and ($3::boolean or (enabled and completed_day is distinct from $4::date))
    returning channel_limit, preferences`, [lease, now.toISOString(), manual, day]);
  if (!claimed) return null;
  try {
    const result = await collect(ctx, claimed.channel_limit, now, claimed.preferences ?? undefined);
    const completedAt = (ctx.clock ?? (() => new Date()))().toISOString();
    await ctx.db.query(`update daily_radar set completed_at = $2, completed_day = $3, scanned = $4,
      channel_ids = $5, video_ids = $6, lease = null where id = 1 and lease = $1`,
    [lease, completedAt, day, result.scanned, JSON.stringify(result.channelIds), JSON.stringify(result.videoIds)]);
    return { scanned: result.scanned, videos: result.videoIds.length };
  } catch (error) {
    const message = error instanceof QuotaExceededError ? error.message : "Falha ao coletar recomendações. Tente novamente.";
    await ctx.db.query("update daily_radar set last_error = $2, lease = null where id = 1 and lease = $1", [lease, message]);
    if (!(error instanceof QuotaExceededError)) console.error("Falha na varredura:", error);
    throw new Error(message, { cause: error });
  }
}

