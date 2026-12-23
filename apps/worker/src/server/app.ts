import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localMcpSetup } from "../mcp/setup";
import { remoteConfig } from "../mcp/remote";
import {
  DEFAULT_RULES,
  isRuleKey,
  RULE_KEYS,
  type ChannelDetail,
  type MetaApi,
  type MoldApi,
  type Overview,
  type QueryApi,
  type RuleApi,
  type RunApi,
  type TaskKind,
  type VideoCard,
} from "@minerador/core";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { aiCostOn, aiUsageSince, listMolds, setFacelessManual } from "../db/ai-repo";
import type { Db } from "../db/client";
import {
  addQuery,
  findNiche,
  listNiches,
  listQueries,
  listRuns,
  removeQuery,
  runCandidates,
  setChannelNiche,
  setQueryEnabled,
  upsertNiche,
  type VideoDuration,
} from "../db/discovery-repo";
import {
  addNote,
  addToFolder,
  baseCounts,
  channelCardsByIds,
  channelFolderIds,
  channelRow,
  channelSeries,
  channelVideoCards,
  createFolder,
  deleteFolder,
  deleteNote,
  discoveryVideoCards,
  folderChannelIds,
  listChannelCards,
  listFolders,
  listNotes,
  listVideos,
  newGrowingChannels,
  nicheRows,
  overviewCounts,
  removeFromFolder,
  toChannelCard,
  topOfDay,
  type ChannelFilter,
  parseLanguageFilter,
  type VideoFilter,
} from "../db/panel-repo";
import { listNicheRpm, loadChannelEarnings, setNicheRpm } from "../db/earnings-repo";
import { getYpp, listYpp, sweepPendingYpp, sweepYpp } from "../jobs/ypp";
import { similarThumbs } from "../jobs/thumbs";
import { getRuleOverrides, getRules, listDueChannels, resetRule, setRule } from "../db/repo";
import type { Llm } from "../ai/llm";
import { configuredAi } from "../ai/context";
import { interpretSearch } from "../jobs/search-intent";
import { refreshChannels } from "../jobs/refresh";
import { deliveryChannels, deliveryConfig, listAlerts, markAlertsSeen, runAlerts, sendTestAlert } from "../jobs/alerts";
import { findSimilarChannels } from "../jobs/similar";
import { QuotaManager } from "../youtube/quota";
import type { DiscoverContext } from "../jobs/discover";
import { parseChannelSearch } from "../jobs/discover";
import { audioLanguage, loadChannelSignals, normalizeLanguage } from "../jobs/channel-signals";
import { parseChannelRef } from "../youtube/resolve";
import { channelAnalysis } from "../db/panel-repo";
import { readDiscoveryPilot, startDiscoveryPilot } from "../db/discovery-pilot-repo";
import { retryPilotClassification, runDiscoveryPilot } from "../jobs/discovery-pilot";
import { readRadar, runRadar, saoPauloDay, updateRadar, RadarPreferencesSchema } from "../jobs/radar";
import { toChannelRow, toVideoRow } from "../youtube/mappers";
import { YouTubeApiError } from "../youtube/client";
import { QuotaExceededError } from "../youtube/quota";
import { toCsv } from "./csv";
import { registerExtensionRoutes } from "./ext";
import { registerRowRoutes } from "./rows";
import { registerFinderRoutes } from "./finder";
import { registerLookalikeRoutes } from "./lookalike";
import { readHuntStatus } from "../jobs/documentary-hunt";
import { registerBookmarkRoutes } from "./bookmarks";
import { registerBlockedRoutes } from "./blocked";
import { registerResearchRoutes } from "./research";
import { registerStudyRoutes } from "./study";
import { registerCoverageRoutes } from "./coverage";
import { registerOpportunityRoutes } from "./opportunities";
import { registerLibraryRoutes } from "./library";
import { registerWatchRoutes } from "./watches";
import { registerThumbnailHistoryRoutes } from "./creation";
import { processWatchQueue } from "../jobs/watch-searches";
import { assessStoredAudioMetadata } from "../jobs/metadata-assessments";
import { registerFreeAiRoutes } from "./free-ai";
import { registerProductionRoutes } from "./production";
import { createProductionClient, ProductionError } from "../ai/production";
import { requestGuard } from "./guard";
import type { TaskManager } from "./tasks";

export interface AppDeps {
  background?: (work: Promise<unknown>) => void;
  db: Db;
  tasks: {
    list(): ReturnType<TaskManager["list"]> | Promise<ReturnType<TaskManager["list"]>>;
    get(id: number): ReturnType<TaskManager["get"]> | Promise<ReturnType<TaskManager["get"]>>;
    enqueue(...args: Parameters<TaskManager["enqueue"]>): ReturnType<TaskManager["enqueue"]> | Promise<ReturnType<TaskManager["enqueue"]>>;
  };
  meta: { youtubeKey: boolean; claudeKey: boolean; claudeModel: string; scheduler: boolean;aiAvailable?:boolean;aiProvider?:string;freeOnly?:boolean };
  /** Pasta com o build do front-end (apps/web/dist). */
  webDist?: string;
  clock?: () => Date;
  /** `serve --host` fora de loopback: aceita qualquer Host (o usuário escolheu expor na rede). */
  allowAnyHost?: boolean;
  /** Contexto do YouTube para a extensão; null sem YOUTUBE_API_KEY. */
  youtube?: () => Promise<DiscoverContext | null>;
  openaiKey?: string;
  productionClient?: ReturnType<typeof createProductionClient>;
  authorize?: (request: Request) => boolean | Promise<boolean>;
  radarCronSecret?: string;
  /** IA que interpreta a pesquisa descrita; padrão: o provedor configurado (Ollama, OpenRouter ou Claude). */
  searchLlm?: () => Promise<Llm | null>;
}

class BadRequest extends Error {}

const DAY = 86_400_000;

function int(c: Context, key: string, fallback: number, max = 10_000): number {
  const raw = c.req.query(key);
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new BadRequest(`Parâmetro inválido: ${key}`);
  return Math.min(n, max);
}

function optNum(c: Context, key: string): number | null {
  const raw = c.req.query(key);
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new BadRequest(`Parâmetro inválido: ${key}`);
  return n;
}

function oneOf<T extends string>(c: Context, key: string, options: readonly T[], fallback: T): T {
  const raw = c.req.query(key);
  if (raw === undefined || raw === "") return fallback;
  if (!(options as readonly string[]).includes(raw)) throw new BadRequest(`${key} deve ser ${options.join(" | ")}`);
  return raw as T;
}

async function body<T>(c: Context): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw new BadRequest("Corpo JSON inválido.");
  }
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export function createApp(deps: AppDeps): Hono {
  const { db, tasks } = deps;
  const clock = deps.clock ?? (() => new Date());
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof QuotaExceededError) return c.json({ error: err.message, bucket: err.bucket }, 429);
    if (err instanceof YouTubeApiError) return c.json({ error: err.message }, err.status === 429 ? 429 : 502);
    if (err instanceof ProductionError) return c.json({ error: err.message }, err.status);
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    console.error("Erro na API:", err);
    return c.json({ error: err.message || "Erro interno" }, 500);
  });

  app.get("/api/cron/radar", async (c) => {
    const expected = Buffer.from(`Bearer ${deps.radarCronSecret ?? ""}`);
    const actual = Buffer.from(c.req.header("authorization") ?? "");
    if (!deps.radarCronSecret || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return c.json({ error: "Acesso restrito." }, 401);
    }
    c.header("Cache-Control", "no-store");
    const deadline = Date.now() + 275_000;
    const watches = await processWatchQueue(db, clock, async () => (await deps.youtube?.()) ?? null, { maxJobs: 10, maxRuntimeMs: 30_000 });
    const youtube = await deps.youtube?.();
    if (!youtube) return c.json({ error: "Chave do YouTube indisponível." }, 503);
    const [radar, pilot] = await Promise.allSettled([
      runRadar({ ...youtube, clock }),
      (async () => {
        const context = await deps.youtube?.();
        return context ? runDiscoveryPilot({ ...context, clock }, { deadline }) : false;
      })(),
    ]);
    if (radar.status === "rejected") throw radar.reason;
    return c.json({ result: radar.value, watches, pilot: pilot.status === "fulfilled" ? pilot.value : false });
  });

  /**
   * Cron diário da base: atualiza os canais vencidos em blocos por ~3 min (a função da Vercel para em 5 min),
   * para que cada canal ganhe a foto do dia e as métricas de 7/30 dias fiquem medidas.
   */
  app.get("/api/cron/refresh", async (c) => {
    const expected = Buffer.from(`Bearer ${deps.radarCronSecret ?? ""}`);
    const actual = Buffer.from(c.req.header("authorization") ?? "");
    if (!deps.radarCronSecret || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return c.json({ error: "Acesso restrito." }, 401);
    }
    c.header("Cache-Control", "no-store");
    const youtube = await deps.youtube?.();
    if (!youtube) return c.json({ error: "Chave do YouTube indisponível." }, 503);
    const started = Date.now();
    const budgetMs = Math.min(Math.max(Number(c.req.query("budgetMs")) || 180_000, 5_000), 210_000);
    const ids = await listDueChannels(db, clock(), youtube.rules.refreshIntervalHours, 2_000);
    let refreshed = 0, videos = 0, quotaExhausted = false, done = 0;
    for (let i = 0; i < ids.length && Date.now() - started < budgetMs; i += 25) {
      const chunk = ids.slice(i, i + 25);
      const r = await refreshChannels({ ...youtube, clock }, chunk);
      refreshed += r.refreshed;
      videos += r.videos;
      done += chunk.length;
      if (r.quotaExhausted) { quotaExhausted = true; break; }
    }
    const alerts = await runAlerts(db, await getRules(db), clock()).catch((error: Error) => ({ error: error.message }));
    // Com os números do dia atualizados, recalcula a monetização de quem mudou (sem cota). O que não couber
    // até 4 min fica para a próxima rodada, começando por quem nunca foi calculado.
    const monetization = await sweepPendingYpp(db, await getRules(db), clock, { deadline: started + 240_000 }).catch((error: Error) => ({ error: error.message }));
    return c.json({ due: ids.length, attempted: done, refreshed, videos, quotaExhausted, ms: Date.now() - started, alerts, monetization });
  });

  app.use("*", async (c, next) => {
    if (deps.authorize && !(await deps.authorize(c.req.raw))) {
      return c.text("Acesso restrito ao Garimpo.", 401, { "WWW-Authenticate": 'Basic realm="Garimpo", charset="UTF-8"', "Cache-Control": "no-store" });
    }
    if (deps.authorize) c.header("Cache-Control", "private, no-store");
    // No Node o adaptador monta a URL a partir do Host; sem o cabeçalho, vale o host da URL.
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    const problem = requestGuard(c.req.method, host, c.req.header("origin"), deps.allowAnyHost);
    if (problem) return c.json({ error: problem }, 403);
    await next();
  });

  const videoFilter = async (c: Context): Promise<VideoFilter> => ({
    days: int(c, "days", 30, 3650),
    nicheId: optNum(c, "niche"),
    faceless: c.req.query("faceless") === "1",
    shorts: oneOf(c, "shorts", ["exclude", "include", "only"] as const, "exclude"),
    maxSubs: optNum(c, "maxSubs"),
    minOutlier: optNum(c, "minOutlier") ?? undefined,
    q: c.req.query("q") ?? null,
    saved: c.req.query("saved") === "1",
    folderId: optNum(c, "folder"),
    run: c.req.query("run") === "latest" ? "latest" : optNum(c, "run"),
    language: parseLanguageFilter(c.req.query("lang")),
    sort: oneOf(c, "sort", ["outlier", "vph", "views", "recent"] as const, "outlier"),
    limit: int(c, "limit", 60, 500),
    offset: int(c, "offset", 0, 1_000_000),
  });

  const channelFilter = (c: Context): ChannelFilter => ({
    nicheId: optNum(c, "niche"),
    noNiche: c.req.query("noNiche") === "1",
    faceless: (c.req.query("faceless") as ChannelFilter["faceless"]) || null,
    via: c.req.query("via") || null,
    maxAgeDays: optNum(c, "maxAge"),
    maxSubs: optNum(c, "maxSubs"),
    rarity: (c.req.query("rarity") as ChannelFilter["rarity"]) || null,
    q: c.req.query("q") ?? null,
    folderId: optNum(c, "folder"),
    monetization: (["likely", "unlikely", "unknown"] as const).find((v) => v === c.req.query("monetization")) ?? null,
    language: parseLanguageFilter(c.req.query("lang")),
    sort: oneOf(c, "sort", ["outlier", "subs", "age", "added", "growth"] as const, "outlier"),
    limit: int(c, "limit", 100, 2000),
  });

  /* ---------------------------------------------------------------- visão geral e meta */

  app.get("/api/meta", async (c) => {
    const meta: MetaApi = {
      ...deps.meta,
      database: db.kind,
      niches: (await listNiches(db)).map((n) => ({ id: n.id, name: n.name })),
      folders: await listFolders(db),
      counts: await baseCounts(db, clock()),
    };
    return c.json(meta);
  });

  app.get("/api/settings/mcp", (c) => {
    const local = !deps.allowAnyHost;
    const panel = new URL(c.req.url).origin;
    let remoteUrl: string | null = null;
    try { remoteUrl = remoteConfig(process.env)?.resource ?? null; } catch { /* incomplete or invalid deployment config */ }
    return c.json({
      local,
      panel,
      remoteUrl,
      claudeDesktop: local ? localMcpSetup(panel) : null,
    });
  });

  app.get("/api/overview", async (c) => {
    const now = clock();
    const rules = await getRules(db);
    const [{ counts, lastRefreshAt }, quota, aiToday, usage30, top, newChannels] = await Promise.all([
      overviewCounts(db),
      new QuotaManager(db, rules, clock).status(),
      aiCostOn(db, now),
      aiUsageSince(db, new Date(now.getTime() - 30 * DAY)),
      topOfDay(db, now, 10),
      newGrowingChannels(db, 30, 8, rules),
    ]);
    const overview: Overview = {
      counts,
      quota,
      aiCostToday: aiToday,
      aiCost30d: usage30.reduce((s, r) => s + (r.cost_usd ?? 0), 0),
      lastRefreshAt,
      top,
      newChannels,
    };
    return c.json(overview);
  });

  /* ---------------------------------------------------------------- vídeos */

  app.get("/api/radar", async (c) => {
    const country = c.req.query("country")?.trim().toUpperCase();
    const rawLanguage = c.req.query("language")?.trim();
    const language = rawLanguage ? normalizeLanguage(rawLanguage) : undefined;
    const days = int(c, "days", 0, 90);
    if ((country && !/^[A-Z]{2}$/.test(country)) || (rawLanguage && !language) || !Number.isInteger(days)) {
      throw new BadRequest("Filtros de nicho inválidos.");
    }
    return c.json(await readRadar(db, Boolean(deps.radarCronSecret || deps.meta.scheduler), { country, language: language ?? undefined, days }));
  });
  app.put("/api/radar/settings", async (c) => {
    const settings = await body<{ enabled?: unknown; channelLimit?: unknown; preferences?: unknown } | null>(c);
    if (!settings || typeof settings.enabled !== "boolean" || typeof settings.channelLimit !== "number"
      || !Number.isInteger(settings.channelLimit) || settings.channelLimit < 2 || settings.channelLimit > 50) {
      throw new BadRequest("Informe um limite inteiro de 2 a 50 canais e se a coleta está ativa.");
    }
    const preferences = settings.preferences === undefined ? undefined : RadarPreferencesSchema.safeParse(settings.preferences);
    if (preferences && !preferences.success) throw new BadRequest("Preferências do radar inválidas.");
    await updateRadar(db, { enabled: settings.enabled, channelLimit: settings.channelLimit, ...(preferences?.success ? { preferences: preferences.data } : {}) });
    return c.json({ ok: true });
  });

  app.get("/api/videos", async (c) => c.json(await listVideos(db, await videoFilter(c), clock())));
  app.get("/api/discovery/videos", async (c) => {
    const query = c.req.query("q")?.trim() ?? "";
    const rawLanguage = c.req.query("language")?.trim() ?? "";
    const language = rawLanguage ? normalizeLanguage(rawLanguage) : null;
    const references = c.req.query("license") === "cc";
    const days = int(c, "days", references ? 0 : 30, 365);
    const sort = oneOf(c, "sort", ["views", "pace"] as const, "views");
    const format = oneOf(c, "format", ["all", "long", "shorts"] as const, "all");
    const cursor = c.req.query("pageToken");
    const now = clock().getTime();
    const asOf = cursor ? Date.parse(c.req.query("searchedAt") ?? "") : now;
    const includeUnknown = c.req.query("unknown") === "1";
    if (!query || query.length > 200) throw new BadRequest("Digite uma palavra-chave de até 200 caracteres.");
    if (rawLanguage && !language) throw new BadRequest("Informe um código de idioma válido.");
    if (!Number.isInteger(days) || (days < 1 && !references)) throw new BadRequest("Informe um período válido.");
    if (cursor && (cursor.length > 1024 || !Number.isFinite(asOf) || asOf > now || asOf - days * DAY < -8.64e15)) {
      throw new BadRequest("Paginação inválida. Inicie uma nova busca.");
    }
    const youtube = await deps.youtube?.();
    if (!youtube) return c.json({ error: "Configure a chave do YouTube para buscar vídeos." }, 503);
    const publishedAfter = days ? new Date(asOf - days * DAY) : undefined;
    const publishedBefore = new Date(asOf);
    const params = {
      q: query, publishedAfter, publishedBefore, relevanceLanguage: language,
      videoLicense: references ? "creativeCommon" as const : undefined,
      order: sort === "views" ? "viewCount" as const : "date" as const,
      videoDuration: format === "shorts" && youtube.rules.shortMaxSec < 240 ? "short" as const : undefined,
    };
    try {
      const items: VideoCard[] = [];
      const seen = new Set<string>();
      let nextPageToken = cursor;
      for (let page = 0; page < 3; page++) {
        const result = await youtube.yt.searchVideoPage(params, nextPageToken);
        const ids = [...new Set(result.hits.map((hit) => hit.videoId))].filter((id) => !seen.has(id));
        const videos = await youtube.yt.videosByIds(ids);
        ids.forEach((id) => seen.add(id));
        for (const video of videos) {
          const row = toVideoRow(video, youtube.rules);
          if (!row) continue;
          const published = new Date(row.published_at).getTime();
          if (!Number.isFinite(published) || (publishedAfter && published < publishedAfter.getTime()) || published > asOf) continue;
          if (format !== "all" && (!row.duration_sec || row.is_short !== (format === "shorts"))) continue;
          const audio = audioLanguage(row);
          if (language && audio !== language && !(includeUnknown && !audio)) continue;
          items.push({
            videoId: row.video_id, channelId: row.channel_id, title: row.title,
            channelTitle: video.snippet?.channelTitle ?? row.channel_id, channelAvatarUrl: null,
            publishedAt: row.published_at, durationSec: row.duration_sec, isShort: row.is_short,
            thumbUrl: row.thumb_url, views: row.views, vph: null,
            vphLifetime: row.views === null ? null : row.views / Math.max(1, (asOf - published) / 3_600_000),
            subs: null, outlier: null, isFaceless: null, nicheName: null, titleTemplate: null,
            audioLanguage: audio, externalChannel: true,
          });
        }
        nextPageToken = result.nextPageToken === nextPageToken ? undefined : result.nextPageToken;
        if (!nextPageToken || items.length >= 50) break;
      }
      if(items.length){
        const ids=[...new Set(items.map(video=>video.channelId))];
        const [channels,known,metrics]=await Promise.all([
          youtube.yt.channelsByIds(ids),channelCardsByIds(db,ids,youtube.rules),
          db.query<{video_id:string;outlier:number|null}>("select video_id,outlier from videos where video_id in(select jsonb_array_elements_text($1::jsonb))",[JSON.stringify(items.map(video=>video.videoId))])
        ]);
        const publicChannels=new Map(channels.map(channel=>{const row=toChannelRow(channel);return [row.channel_id,row];}));
        const outliers=new Map(metrics.rows.map(row=>[row.video_id,row.outlier]));
        for(const video of items){
          const channel=publicChannels.get(video.channelId);const local=known.get(video.channelId);
          video.subs=channel?channel.subs:(local?.subs??null);
          video.country=channel?.country??null;video.channelAvatarUrl=channel?.avatar_url??local?.avatarUrl??null;
          video.outlier=outliers.get(video.videoId)??null;video.isFaceless=local?.isFaceless??null;
        }
      }
      const metric = sort === "views" ? "views" : "vphLifetime";
      return c.json({ items: items.sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1)), nextPageToken: nextPageToken ?? null, searchedAt: publishedBefore.toISOString() });
    } catch (error) {
      if (error instanceof QuotaExceededError) return c.json({ error: error.message, bucket: error.bucket }, 429);
      if (error instanceof YouTubeApiError) return c.json({ error: error.status===429?"Limite temporário do YouTube. Aguarde e tente novamente.":"O YouTube recusou a consulta. Confira a chave e a cota da API." }, error.status===429?429:502);
      throw error;
    }
  });
  app.get("/api/video-highlights", async (c) => {
    const filter = await videoFilter(c);
    return c.json(await listVideos(db, {
      ...filter,
      saved: filter.folderId == null && filter.run == null,
      shorts: "include",
      sort: oneOf(c, "sort", ["vph", "views"] as const, "vph"),
    }, clock()));
  });

  app.get("/api/videos.csv", async (c) => {
    const { items } = await listVideos(db, { ...(await videoFilter(c)), limit: 5000, offset: 0 }, clock());
    const csv = toCsv(
      ["outlier", "views", "views_hora", "publicado", "duracao_s", "short", "titulo", "molde", "canal", "inscritos", "sem_rosto", "nicho", "link"],
      items.map((v) => [
        v.outlier,
        v.views,
        v.vph ?? v.vphLifetime,
        v.publishedAt.slice(0, 10),
        v.durationSec,
        v.isShort,
        v.title,
        v.titleTemplate,
        v.channelTitle,
        v.subs,
        v.isFaceless,
        v.nicheName,
        `https://youtu.be/${v.videoId}`,
      ]),
    );
    return c.body(csv, 200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="videos.csv"' });
  });

  /* ---------------------------------------------------------------- canais */

  app.get("/api/channels", async (c) => c.json({ items: await listChannelCards(db, channelFilter(c), await getRules(db)) }));

  app.get("/api/channel-analysis/search", async (c) => {
    const q = c.req.query("q")?.trim() ?? "";
    if (q.length > 500) throw new BadRequest("Use um nome ou link de até 500 caracteres.");
    const rules = await getRules(db);
    let ref: ReturnType<typeof parseChannelRef>;
    try { ref = parseChannelRef(q); } catch { throw new BadRequest("Link do YouTube inválido."); }
    if (ref?.kind === "id" || ref?.kind === "video") {
      const id = ref.kind === "id" ? ref.id : (await db.query<{ channel_id: string }>("select channel_id from videos where video_id = $1", [ref.videoId])).rows[0]?.channel_id;
      return c.json({ items: id ? [...(await channelCardsByIds(db, [id], rules)).values()] : [] });
    }
    if (ref?.kind === "handle") {
      const { rows } = await db.query<{ channel_id: string }>("select channel_id from channels where lower(handle) = lower($1)", [ref.handle]);
      return c.json({ items: [...(await channelCardsByIds(db, rows.map((row) => row.channel_id), rules)).values()] });
    }
    const name = ref?.kind === "username" ? ref.username : ref?.kind === "custom" ? ref.name : q;
    const items = await listChannelCards(db, { q: name, limit: 24, sort: "outlier" }, rules);
    return c.json({ items });
  });

  app.get("/api/channels.csv", async (c) => {
    const items = await listChannelCards(db, { ...channelFilter(c), limit: 5000 }, await getRules(db));
    const csv = toCsv(
      ["canal", "handle", "inscritos", "normal_views", "maior_outlier_30d", "selo", "idade_dias", "videos_30d", "sem_rosto", "nicho", "subnicho", "entrou_por", "link"],
      items.map((ch) => [
        ch.title,
        ch.handle,
        ch.subs,
        ch.medianViewsLong === null ? null : Math.round(ch.medianViewsLong),
        ch.maxOutlier30d,
        ch.rarity,
        ch.ageDays === null ? null : Math.round(ch.ageDays),
        ch.uploadsLast30d,
        ch.isFaceless,
        ch.nicheName,
        ch.subniche,
        ch.discoveredVia,
        `https://www.youtube.com/channel/${ch.channelId}`,
      ]),
    );
    return c.body(csv, 200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="canais.csv"' });
  });

  app.get("/api/channels/:id", async (c) => {
    const id = c.req.param("id");
    const rules = await getRules(db);
    const row = await channelRow(db, id);
    if (!row) return c.json({ error: "Canal não encontrado" }, 404);
    const [series, topVideos, recentVideos, hits, memberOf, folders, notes] = await Promise.all([
      channelSeries(db, id),
      channelVideoCards(db, id, "outlier", 12),
      channelVideoCards(db, id, "recent", 12),
      findSimilarChannels(db, [id], { limit: 8 }),
      channelFolderIds(db, id),
      listFolders(db),
      listNotes(db, id),
    ]);
    const cards = await channelCardsByIds(db, hits.map((h) => h.id), rules);
    const signals = await loadChannelSignals(db, id, clock());
    const detail: ChannelDetail = {
      analysis: c.req.query("analysis") === "1" ? await channelAnalysis(db, id) : undefined,
      signals,
      earnings: await loadChannelEarnings(db, toChannelCard(row, rules), rules, clock(), signals.evidence),
      ypp: await getYpp(db, id),
      channel: {
        ...toChannelCard(row, rules),
        description: (row.description as string | null) ?? null,
        country: (row.country as string | null) ?? null,
        presenter: (row.presenter as string | null) ?? null,
        facelessReason: (row.faceless_reason as string | null) ?? null,
        contentFormat: (row.content_format as string | null) ?? null,
        aiSummary: (row.ai_summary as string | null) ?? null,
        aiError: (row.ai_error as string | null) ?? null,
        refreshIntervalHours: row.refresh_interval_hours === null ? null : Number(row.refresh_interval_hours),
      },
      series,
      topVideos,
      recentVideos,
      similar: hits.flatMap((h) => {
        const card = cards.get(h.id);
        return card ? [{ ...card, similarity: h.score, sharedTerms: h.sharedTerms }] : [];
      }),
      folders: folders.map((f) => ({ id: f.id, name: f.name, member: memberOf.has(f.id) })),
      notes,
    };
    return c.json(detail);
  });

  app.post("/api/channels/:id/faceless", async (c) => {
    const { value } = await body<{ value: boolean | null }>(c);
    if (value !== true && value !== false && value !== null) throw new BadRequest("value deve ser true, false ou null");
    await setFacelessManual(db, c.req.param("id"), value);
    return c.json({ ok: true });
  });

  app.post("/api/channels/:id/niche", async (c) => {
    const { name } = await body<{ name: string | null }>(c);
    const nicheId = name && name.trim() ? await upsertNiche(db, name) : null;
    await setChannelNiche(db, c.req.param("id"), nicheId);
    return c.json({ ok: true, nicheId });
  });

  app.post("/api/channels/:id/notes", async (c) => {
    const { text } = await body<{ text: string }>(c);
    if (typeof text !== "string" || !text.trim()) throw new BadRequest("Nota vazia.");
    return c.json(await addNote(db, c.req.param("id"), text));
  });

  app.delete("/api/notes/:id", async (c) => c.json({ ok: await deleteNote(db, Number(c.req.param("id"))) }));

  app.post("/api/channels/:id/refresh", async (c) => c.json(await tasks.enqueue("refresh-channel", { channelId: c.req.param("id") })));

  /* ---------------------------------------------------------------- nichos e moldes */

  app.get("/api/niches", async (c) => c.json({ items: await nicheRows(db) }));

  app.get("/api/molds", async (c) => {
    const rows = await listMolds(db, {
      since: new Date(clock().getTime() - int(c, "days", 90, 3650) * DAY),
      minCount: int(c, "minCount", 2, 1000),
      limit: int(c, "limit", 40, 500),
      nicheId: optNum(c, "niche"),
    });
    const items: MoldApi[] = rows.map((m) => ({
      template: m.template,
      videos: m.videos,
      channels: m.channels,
      avgOutlier: m.avg_outlier,
      maxOutlier: m.max_outlier,
      trigger: m.trigger,
      examples: m.examples.map((e) => ({ title: e.t, outlier: e.o, videoId: e.id })),
    }));
    return c.json({ items });
  });

  /* ---------------------------------------------------------------- pastas */

  app.get("/api/folders", async (c) => c.json({ items: await listFolders(db) }));

  app.post("/api/folders", async (c) => {
    const { name } = await body<{ name: string }>(c);
    if (typeof name !== "string" || !name.trim()) throw new BadRequest("Nome da pasta vazio.");
    return c.json(await createFolder(db, name));
  });

  app.delete("/api/folders/:id", async (c) => c.json({ ok: await deleteFolder(db, Number(c.req.param("id"))) }));

  app.get("/api/folders/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const folder = (await listFolders(db)).find((f) => f.id === id);
    if (!folder) return c.json({ error: "Pasta não encontrada" }, 404);
    const rules = await getRules(db);
    const ids = await folderChannelIds(db, id);
    const members = await channelCardsByIds(db, ids, rules);
    const hits = ids.length ? await findSimilarChannels(db, ids, { limit: 12 }) : [];
    const cards = await channelCardsByIds(db, hits.map((h) => h.id), rules);
    return c.json({
      folder,
      channels: ids.flatMap((i) => (members.has(i) ? [members.get(i)!] : [])),
      similar: hits.flatMap((h) => (cards.has(h.id) ? [{ ...cards.get(h.id)!, similarity: h.score, sharedTerms: h.sharedTerms }] : [])),
    });
  });

  app.post("/api/folders/:id/channels", async (c) => {
    const { channelId } = await body<{ channelId: string }>(c);
    if (typeof channelId !== "string" || !channelId) throw new BadRequest("channelId obrigatório.");
    await addToFolder(db, Number(c.req.param("id")), channelId);
    return c.json({ ok: true });
  });

  app.delete("/api/folders/:id/channels/:channelId", async (c) => {
    await removeFromFolder(db, Number(c.req.param("id")), c.req.param("channelId"));
    return c.json({ ok: true });
  });

  /* ---------------------------------------------------------------- descoberta */

  app.get("/api/discovery", async (c) => {
    const queries: QueryApi[] = (await listQueries(db)).map((q) => ({
      id: q.id,
      query: q.query,
      nicheName: q.niche_name,
      regionCode: q.region_code,
      language: q.language,
      videoDuration: q.video_duration,
      publishedWithinDays: q.published_within_days,
      enabled: q.enabled,
      lastRunAt: iso(q.last_run_at),
      runs: q.runs,
      channelsAdded: q.channels_added,
    }));
    const runs: RunApi[] = (await listRuns(db, 30)).map((r) => ({
      id: r.id,
      kind: r.kind,
      source: r.source,
      dryRun: r.dry_run,
      startedAt: iso(r.started_at)!,
      unitsUsed: r.units_used,
      searchCallsUsed:r.search_calls_used,
      videosSeen: r.videos_seen,
      channelsSeen: r.channels_seen,
      channelsAdded: r.channels_added,
      error: r.error,
    }));
    return c.json({ queries, runs });
  });

  app.post("/api/discovery/queries", async (c) => {
    const b = await body<{ query: string; niche?: string; region?: string; lang?: string; duration?: VideoDuration; days?: number }>(c);
    if (typeof b.query !== "string" || !b.query.trim()) throw new BadRequest("Termo de busca vazio.");
    if (b.duration && !["any", "short", "medium", "long"].includes(b.duration)) throw new BadRequest("duration inválida.");
    const nicheId = b.niche?.trim() ? await upsertNiche(db, b.niche) : null;
    const id = await addQuery(db, {
      query: b.query,
      nicheId,
      regionCode: b.region?.trim() || null,
      language: b.lang?.trim() || null,
      videoDuration: b.duration ?? "any",
      publishedWithinDays: b.days ?? null,
    });
    return c.json({ id });
  });

  const enqueueFilteredSearch = async (c: Context) => {
    const payload = await body<unknown>(c);
    let filters;
    try {
      filters = parseChannelSearch(c.req.path.endsWith("/english") && payload && typeof payload === "object"
        ? { language: "en", region: "US", ...payload }
        : payload);
    } catch (error) {
      throw new BadRequest((error as Error).message);
    }
    if (!deps.meta.youtubeKey) throw new BadRequest("Configure YOUTUBE_API_KEY para buscar no YouTube.");
    return c.json(await tasks.enqueue("discover-filtered", { search: filters }));
  };
  app.post("/api/discovery/filtered", enqueueFilteredSearch);
  app.post("/api/discovery/english", enqueueFilteredSearch);

  app.patch("/api/discovery/queries/:id", async (c) => {
    const { enabled } = await body<{ enabled: boolean }>(c);
    return c.json({ ok: await setQueryEnabled(db, Number(c.req.param("id")), Boolean(enabled)) });
  });

  app.delete("/api/discovery/queries/:id", async (c) => c.json({ ok: await removeQuery(db, Number(c.req.param("id"))) }));

  app.get("/api/discovery/runs/:id", async (c) => {
    const runId = Number(c.req.param("id"));
    const days = int(c, "previewDays", 0, 365);
    const items = (await runCandidates(db, runId)).map((r) => ({
      channelId: r.channel_id,
      channelTitle: r.channel_title,
      channelSubs: r.channel_subs === null ? null : Number(r.channel_subs),
      videoId: r.video_id,
      videoTitle: r.video_title,
      videoPublishedAt: iso(r.video_published_at),
      videoViews: r.video_views === null ? null : Number(r.video_views),
      decision: r.decision,
      reason: r.reason,
      score: r.score,
    }));
    const previews = days ? await discoveryVideoCards(db, runId, new Date(clock().getTime() - days * DAY)) : [];
    return c.json({ items, previews });
  });

  /* ---------------------------------------------------------------- tarefas e regras */

  const TASK_KINDS: TaskKind[] = ["refresh-due", "discover", "classify", "titles", "cycle", "radar"];

  app.get("/api/tasks", async (c) => c.json({ items: await tasks.list() }));
  app.get("/api/tasks/:id", async (c) => {
    const t = await tasks.get(Number(c.req.param("id")));
    return t ? c.json(t) : c.json({ error: "Tarefa não encontrada" }, 404);
  });
  app.post("/api/tasks", async (c) => {
    const { kind } = await body<{ kind: TaskKind }>(c);
    if (!TASK_KINDS.includes(kind)) throw new BadRequest(`kind deve ser ${TASK_KINDS.join(" | ")}`);
    return c.json(await tasks.enqueue(kind));
  });

  app.get("/api/rules", async (c) => {
    const [rules, overrides] = await Promise.all([getRules(db), getRuleOverrides(db)]);
    const items: RuleApi[] = RULE_KEYS.map((k) => ({ key: k, value: rules[k], defaultValue: DEFAULT_RULES[k], changed: k in overrides }));
    return c.json({ items });
  });

  app.put("/api/rules/:key", async (c) => {
    const key = c.req.param("key");
    if (!isRuleKey(key)) throw new BadRequest(`Regra desconhecida: ${key}`);
    const { value } = await body<{ value: number | null }>(c);
    if (value === null) await resetRule(db, key);
    else {
      try {
        await setRule(db, key, value);
      } catch (error) {
        throw new BadRequest((error as Error).message);
      }
    }
    return c.json({ ok: true });
  });

  app.get("/api/alerts", async (c) => c.json({ ...(await listAlerts(db)), delivery: deliveryChannels(deliveryConfig()) }));
  app.post("/api/alerts/seen", async (c) => { await markAlertsSeen(db, clock()); return c.json({ ok: true }); });
  app.post("/api/alerts/run", async (c) => c.json(await runAlerts(db, await getRules(db), clock())));
  app.post("/api/alerts/test", async (c) => {
    try {
      await sendTestAlert();
      return c.json({ ok: true });
    } catch (error) {
      throw new BadRequest((error as Error).message);
    }
  });

  app.get("/api/thumbs/similar/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new BadRequest("ID de vídeo inválido.");
    const n = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
    const limit = n(c.req.query("limit")), minViews = n(c.req.query("minViews")), minSimilarity = n(c.req.query("minSimilarity"));
    return c.json(await similarThumbs(db, id, {
      ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
      ...(minViews !== undefined && Number.isFinite(minViews) ? { minViews } : {}),
      ...(minSimilarity !== undefined && minSimilarity >= 0 && minSimilarity <= 1 ? { minSimilarity } : {}),
      sameChannel: c.req.query("sameChannel") === "1",
    }));
  });

  app.get("/api/monetization", async (c) => {
    const q = c.req.query();
    const statuses = (q.status ?? "").split(",").map(s => s.trim()).filter(s => ["monetized", "eligible", "likely", "near", "far", "unknown"].includes(s));
    const sort = (["earnings", "hours", "subs", "rpm"] as const).find(s => s === q.sort) ?? "earnings";
    const int = (v: string | undefined, d: number, max: number) => { const n = Number(v); return v !== undefined && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : d; };
    const minRpm = q.minRpm === undefined || q.minRpm === "" ? undefined : Number(q.minRpm);
    const nicheId = q.niche ? Number(q.niche) : undefined;
    return c.json(await listYpp(db, {
      status: statuses, sort, q: q.q?.slice(0, 100), limit: int(q.limit, 50, 200) || 50, offset: int(q.offset, 0, 10_000),
      ...(minRpm !== undefined && Number.isFinite(minRpm) ? { minRpm } : {}),
      ...(nicheId !== undefined && Number.isSafeInteger(nicheId) && nicheId > 0 ? { nicheId } : {}),
    }));
  });

  app.post("/api/monetization/sweep", async (c) => {
    const r = await sweepYpp(db, await getRules(db), clock());
    return c.json({ ok: true, channels: r.length });
  });

  app.get("/api/earnings/niches", async (c) => c.json({ items: await listNicheRpm(db) }));

  app.put("/api/earnings/niches/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new BadRequest("Nicho inválido.");
    const b = await body<{ rpmMin: number | null; rpmMax: number | null }>(c);
    const read = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
    try {
      if (!(await setNicheRpm(db, id, read(b.rpmMin), read(b.rpmMax)))) return c.json({ error: "Nicho não encontrado" }, 404);
    } catch (error) {
      throw new BadRequest((error as Error).message);
    }
    return c.json({ ok: true });
  });

  app.get("/api/niches/lookup", async (c) => {
    const n = await findNiche(db, c.req.query("name") ?? "");
    return n ? c.json(n) : c.json({ error: "Nicho não encontrado" }, 404);
  });

  /* ---------------------------------------------------------------- linhas de canal */

  registerRowRoutes(app, { db, clock });
  registerFinderRoutes(app, { db, clock });
  registerLookalikeRoutes(app, { db, clock, tasks, youtubeKey: Boolean(deps.meta.youtubeKey) });
  registerBookmarkRoutes(app, db);
  registerBlockedRoutes(app, db);
  registerStudyRoutes(app, db, clock);
  // Pesquisa descrita em texto livre: a IA vira o pedido em filtros e termos; o painel roda a busca no YouTube.
  app.post("/api/research/intent/ai", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { text?: unknown } | null;
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 500) return c.json({ error: "Descreva a pesquisa em até 500 caracteres." }, 400);
    const llm = await (deps.searchLlm ?? (async () => (await configuredAi(db).catch(() => null))?.llm ?? null))().catch(() => null);
    return c.json(await interpretSearch(llm, text, clock()));
  });
  registerFreeAiRoutes(app, db, clock);
  app.get("/api/hunt", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await readHuntStatus(db, clock()));
  });
  app.get("/api/discovery/pilot", c => {
    const now = clock();
    c.header("Cache-Control", "no-store");
    return readDiscoveryPilot(db, saoPauloDay(now), Boolean(deps.radarCronSecret), now).then(status => c.json(status));
  });
  app.post("/api/discovery/pilot/start", async c => {
    const youtube = await deps.youtube?.();
    if (!youtube) return c.json({ error: "Chave do YouTube indisponível." }, 503);
    const now = clock();
    await startDiscoveryPilot(db, saoPauloDay(now));
    const work = runDiscoveryPilot({ ...youtube, clock })
      .catch(() => console.error("Não foi possível processar o piloto de descoberta."));
    if (deps.background) deps.background(work);
    else void work;
    return c.json({ ok: true }, 202);
  });
  app.post("/api/discovery/pilot/classify", c => {
    const work = retryPilotClassification(db, clock)
      .catch(() => console.error("Não foi possível repetir a classificação do piloto."));
    if (deps.background) deps.background(work);
    else void work;
    return c.json({ ok: true }, 202);
  });
  registerCoverageRoutes(app, db, clock);
  app.post("/api/coverage/metadata", async c => c.json(await assessStoredAudioMetadata(db, clock)));
  registerOpportunityRoutes(app, db, clock);
  registerLibraryRoutes(app, db, clock);
  registerThumbnailHistoryRoutes(app, db, clock);
  app.use("/api/watch-searches/*", async (c, next) => {
    await next();
    if (c.req.method === "POST" && c.req.path.endsWith("/run") && c.res.status === 202) {
      const work = processWatchQueue(db, clock, async () => (await deps.youtube?.()) ?? null, { maxJobs: 1, maxRuntimeMs: 15_000, enqueueDue: false });
      if (deps.background) deps.background(work);
      else void work.catch(() => console.error("A fila acompanhada será retomada na próxima execução."));
    }
  });
  registerWatchRoutes(app, db, clock);
  app.post("/api/research-jobs/process", async c => c.json(await processWatchQueue(db, clock, async () => (await deps.youtube?.()) ?? null, { maxJobs: 2, maxRuntimeMs: 25_000 })));
  app.get("/api/v1/capabilities", c => c.json({ version: "1", scope: "read", resources: ["opportunities", "coverage", "watch-searches", "library", "research/compare", "thumbnail-versions"], note: "Dados locais com origem e datas. Operações de escrita e provedores exigem o painel autenticado." }));
  app.get("/api/v1/*", c => { const url = new URL(c.req.url); url.pathname = url.pathname.replace("/api/v1/", "/api/"); return app.fetch(new Request(url, c.req.raw)); });
  registerResearchRoutes(app, db, clock);
  registerProductionRoutes(app, db, deps.productionClient ?? createProductionClient(deps.openaiKey ?? ""), !deps.meta.freeOnly && Boolean(deps.openaiKey || deps.productionClient));

  /* ---------------------------------------------------------------- extensão */

  registerExtensionRoutes(app, { db, tasks, youtube: deps.youtube, clock });

  /* ---------------------------------------------------------------- front-end */

  if (deps.webDist && existsSync(join(deps.webDist, "index.html"))) {
    const dist = deps.webDist;
    app.use("/assets/*", serveStatic({ root: dist }));
    app.use("/favicon.svg", serveStatic({ root: dist }));
    app.use("/garimpo-extension.zip", serveStatic({root:dist}));
    // SPA: qualquer outra rota que não seja da API devolve o index.html.
    app.get("*", (c) =>
      c.req.path.startsWith("/api/") ? c.json({ error: "Rota não encontrada" }, 404) : c.html(readFileSync(join(dist, "index.html"), "utf8")),
    );
  } else {
    app.get("/", (c) =>
      c.text("API do Minerador no ar. Gere o painel com npm run web:build ou use npm run web:dev para desenvolver."),
    );
  }
  return app;
}
