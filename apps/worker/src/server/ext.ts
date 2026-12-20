import {
  rulesRpm,
  EXT_FEATURE_IDS,
  isShort,
  normalizeExtFeatures,
  lifetimeVph,
  outlierScore,
  parseIsoDuration,
  rarityOf,
  round,
  type ExtChannelResponse,
  type ExtLookupResponse,
  type ExtObserveResponse,
  type ExtVideo,
  type Rules,
} from "@minerador/core";

import type { Context, Hono } from "hono";
import { configuredAi } from "../ai/context";
import { searchTitleLanguages } from "../jobs/language-search";
import type { Db } from "../db/client";
import { channelFolderIds, channelRow, listFolders, toChannelCard } from "../db/panel-repo";
import { getRules } from "../db/repo";
import type { DiscoverContext } from "../jobs/discover";
import { recordPilotSimilar } from "../db/discovery-pilot-repo";
import { saoPauloDay } from "../jobs/radar";
import { findLiveSimilarChannels } from "../jobs/live-similar";
import { YouTubeApiError } from "../youtube/client";
import { recalcChannel } from "../jobs/recalc";
import { QuotaExceededError } from "../youtube/quota";
import type { TaskManager } from "./tasks";
import {registerExtensionLibraryRoutes} from "./ext-library";
import { registerExtensionAccessRoutes } from "./ext-access";
import { blockedChannelIds } from "../db/blocked-channels";
import {currentChannelAssessments} from "../db/assessment-repo";
import { loadChannelEarnings, saveMonetizationCheck } from "../db/earnings-repo";
import { loadChannelSignals } from "../jobs/channel-signals";

const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;
const MAX_IDS = 200;
const MAX_CACHE = 5000;
/** Recarregar a mesma página não vira um snapshot novo a cada vez. */
const OBSERVE_MIN_GAP_MS = 10 * 60_000;

type Row = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Cache em memória das consultas à YouTube API (vídeos fora da base e handles). */
export class LookupCache<T> {
  private map = new Map<string, { at: number; value: T }>();
  constructor(private readonly max = MAX_CACHE) {}
  get(key: string, ttlMs: number, now: number): { value: T } | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (now - e.at > ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    return { value: e.value };
  }
  set(key: string, value: T, now: number) {
    this.map.delete(key);
    this.map.set(key, { at: now, value });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

export interface ExtDeps {
  db: Db;
  tasks: { enqueue(...args: Parameters<TaskManager["enqueue"]>): ReturnType<TaskManager["enqueue"]> | Promise<ReturnType<TaskManager["enqueue"]>> };
  youtube?: () => Promise<DiscoverContext | null>;
  clock: () => Date;
}

function fromDb(r: Row, rules: Rules): ExtVideo {
  const short = Boolean(r.is_short);
  const views = num(r.views);
  const subs = r.subs_hidden ? null : num(r.subs);
  return {
    videoId: String(r.video_id),
    channelId: String(r.channel_id),
    channelTitle: (r.channel_title as string) ?? null,
    title: (r.title as string) ?? null,
    views,
    publishedAt: r.published_at ? new Date(r.published_at as string).toISOString() : null,
    durationSec: num(r.duration_sec),
    isShort: short,
    outlier: num(r.outlier),
    vph: num(r.vph),
    vphLifetime: num(r.vph_lifetime),
    subs,
    viewsPerSub: views !== null && subs ? round(views / subs, 2) : null,
    tracked: true,
    rarity: rarityOf(num(r.max_outlier_30d), subs, rules),
    channelMedian: num(short ? r.median_views_short : r.median_views_long),
    tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
    source: "db",
    audioLanguage: (r.default_audio_language as string) ?? null,
    collectedAt: r.last_refreshed_at ? new Date(r.last_refreshed_at as string).toISOString() : null,
  };
}

export function registerExtensionRoutes(app: Hono, deps: ExtDeps) {
  const { db, tasks, clock } = deps;
  registerExtensionLibraryRoutes(app,db,clock);
  registerExtensionAccessRoutes(app, db, clock);
  const videoCache = new LookupCache<ExtVideo | null>();
  const handleCache = new LookupCache<string | null>();

  const bad = (c: Context, msg: string) => c.json({ error: msg }, 400);

  app.get("/api/ext/ping", async (c) => {
    const rules = await getRules(db);
    const yt = deps.youtube ? await deps.youtube() : null;
    return c.json({ ok: true, youtubeKey: yt !== null, lookups: Boolean(rules.extLookups),extensionApi:2,features:["library","audio-metadata","provenance"],serverTime:clock().toISOString() });
  });

  // Une cliques simultâneos no mesmo canal. Uma busca posterior volta ao YouTube.
  const pendingSimilar = new Map<string, ReturnType<typeof findLiveSimilarChannels>>();
  app.post("/api/ext/channel/similar", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { channelId?: unknown } | null;
    const channelId = typeof body?.channelId === "string" ? body.channelId : "";
    if (!CHANNEL_ID.test(channelId)) return bad(c, "ID de canal inválido.");

    try {
      let result = pendingSimilar.get(channelId);
      if (!result) {
        const ctx = await deps.youtube?.();
        if (!ctx) return c.json({ error: "Configure a chave da YouTube Data API no Garimpo para buscar canais." }, 503);
        result = pendingSimilar.get(channelId);
        if (!result) {
          const now = clock();
          result = findLiveSimilarChannels(ctx.yt, channelId, now, async candidates => {
            // A fila é complementar à busca. Um erro de gravação não esconde recomendações válidas.
            await recordPilotSimilar(db, saoPauloDay(now), now, channelId, candidates)
              .catch(() => console.error("Não foi possível registrar a triagem de semelhantes."));
          });
          pendingSimilar.set(channelId, result);
          void result.finally(() => pendingSimilar.delete(channelId)).catch(() => undefined);
        }
      }
      const response = await result;
      if (!response) return c.json({ error: "O YouTube não encontrou esse canal." }, 404);
      return c.json(response);
    } catch (error) {
      if (error instanceof QuotaExceededError) return c.json({ error: "A cota da YouTube Data API acabou. Tente após a renovação diária." }, 429);
      if (error instanceof YouTubeApiError) {
        const rateLimited = error.status === 429;
        return c.json({ error: rateLimited ? "O YouTube limitou as consultas temporariamente. Aguarde um pouco e tente de novo." : "O YouTube não respondeu à busca. Tente novamente em instantes." }, rateLimited ? 429 : 502);
      }
      throw error;
    }
  });

  const languageCache = new LookupCache<Awaited<ReturnType<typeof searchTitleLanguages>>>(200);
  app.post("/api/ext/video/language-search", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { videoId?: unknown; title?: unknown } | null;
    if (typeof body?.videoId !== "string" || !VIDEO_ID.test(body.videoId)
      || typeof body.title !== "string" || !body.title.trim() || body.title.length > 200) {
      return bad(c, "Vídeo ou título inválido.");
    }
    const title = body.title.trim();
    const key = JSON.stringify([body.videoId, title]);
    const cached = languageCache.get(key, 30 * 60_000, clock().getTime());
    if (cached) return c.json({ rows: cached.value });
    try {
      const youtube = await deps.youtube?.();
      if (!youtube) return c.json({ error: "Configure a YouTube Data API no Garimpo." }, 503);
      const ai = await configuredAi(db);
      if (!ai) return c.json({ error: "Configure um provedor de IA no Garimpo para traduzir o título." }, 503);
      const rows = await searchTitleLanguages(ai.llm, youtube.yt, body.videoId, title);
      if (rows.every(row => !row.error)) languageCache.set(key, rows, clock().getTime());
      return c.json({ rows });
    } catch (error) {
      if (error instanceof QuotaExceededError) return c.json({ error: "Cota do YouTube atingida." }, 429);
      return c.json({ error: "Não foi possível traduzir o título ou conferir os resultados. Verifique o provedor de IA e tente novamente." }, 502);
    }
  });

  /** Interruptores dos recursos (mesma lista no painel e no menu da extensão). */
  app.get("/api/ext/features", async (c) => {
    const { rows } = await db.query<{ features: unknown; updated_at: string | Date }>("select features, updated_at from extension_features where id = 'default'");
    const row = rows[0];
    return c.json({ features: normalizeExtFeatures(row?.features ?? null), updatedAt: row ? new Date(row.updated_at).toISOString() : null });
  });

  app.put("/api/ext/features", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { features?: unknown } | null;
    if (!body || typeof body.features !== "object" || body.features === null || Array.isArray(body.features)) return bad(c, "Envie { features: { recurso: true|false } }.");
    const unknown = Object.keys(body.features).filter((k) => !(EXT_FEATURE_IDS as string[]).includes(k));
    if (unknown.length) return bad(c, `Recurso desconhecido: ${unknown.slice(0, 3).join(", ")}.`);
    const { rows: current } = await db.query<{ features: unknown }>("select features from extension_features where id = 'default'");
    const features = normalizeExtFeatures({ ...normalizeExtFeatures(current[0]?.features ?? null), ...body.features });
    const now = clock().toISOString();
    await db.query(
      `insert into extension_features (id, features, updated_at) values ('default', $1::jsonb, $2::timestamptz)
       on conflict (id) do update set features = excluded.features, updated_at = excluded.updated_at`,
      [JSON.stringify(features), now],
    );
    return c.json({ features, updatedAt: now });
  });

  /** Números dos vídeos que aparecem na página: banco primeiro, YouTube API (com cache) depois. */
  app.post("/api/ext/lookup", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { videoIds?: unknown; includeSavedChannels?: unknown } | null;
    if (!body || !Array.isArray(body.videoIds)) return bad(c, "videoIds deve ser uma lista.");
    const ids = [...new Set(body.videoIds.filter((x): x is string => typeof x === "string" && VIDEO_ID.test(x)))].slice(0, MAX_IDS);
    const rules = await getRules(db);
    const now = clock();
    const res: ExtLookupResponse = { videos: {}, missing: [], apiUsed: false, quotaExhausted: false };
    const finish = async () => {
      if (body.includeSavedChannels === true) {
        const channels = [...new Set(Object.values(res.videos).map(video => video.channelId))];
        const { rows } = channels.length ? await db.query<{ channel_id: string }>(
          `select channel_id from folder_channels where channel_id = any($1::text[])
           union select id from discovery_bookmarks where kind='channel' and id = any($1::text[])`, [channels],
        ) : { rows: [] };
        res.savedChannelIds = rows.map(row => row.channel_id);
      }
      return c.json(res);
    };
    if (!ids.length) return c.json(res);

    const { rows } = await db.query<Row>(
      `select v.*, c.title as channel_title, c.subs, c.subs_hidden, c.max_outlier_30d, c.median_views_long, c.median_views_short
       from videos v join channels c using (channel_id)
       where v.video_id in (select jsonb_array_elements_text($1::jsonb))`,
      [JSON.stringify(ids)],
    );
    for (const r of rows) res.videos[String(r.video_id)] = fromDb(r, rules);

    const ttl = rules.extCacheHours * 3_600_000;
    const pending: string[] = [];
    for (const id of ids) {
      if (res.videos[id]) continue;
      const hit = videoCache.get(id, ttl, now.getTime());
      if (hit) {
        if (hit.value) res.videos[id] = hit.value;
        else res.missing.push(id);
      } else pending.push(id);
    }

    const ctx = pending.length && rules.extLookups ? await deps.youtube?.() : null;
    if (!ctx) {
      res.missing.push(...pending);
      return finish();
    }
    try {
      res.apiUsed = true;
      const videos = await ctx.yt.videosByIds(pending);
      const channelIds = [...new Set(videos.map((v) => v.snippet?.channelId).filter((x): x is string => Boolean(x)))];
      const known = await db.query<Row>(
        `select channel_id, title, subs, subs_hidden, max_outlier_30d, median_views_long, median_views_short
         from channels where channel_id in (select jsonb_array_elements_text($1::jsonb))`,
        [JSON.stringify(channelIds)],
      );
      const tracked = new Map(known.rows.map((r) => [String(r.channel_id), r]));
      const untracked = channelIds.filter((id) => !tracked.has(id));
      const outside = new Map((untracked.length ? await ctx.yt.channelsByIds(untracked) : []).map((ch) => [ch.id, ch]));

      const found = new Set<string>();
      for (const v of videos) {
        const s = v.snippet;
        if (!s) continue;
        found.add(v.id);
        const views = v.statistics?.viewCount ? Number(v.statistics.viewCount) : null;
        const duration = parseIsoDuration(v.contentDetails?.duration);
        const short = isShort(duration, rules);
        const t = tracked.get(s.channelId);
        const o = outside.get(s.channelId);
        const hidden = t ? Boolean(t.subs_hidden) : Boolean(o?.statistics?.hiddenSubscriberCount);
        const subs = hidden ? null : t ? num(t.subs) : o?.statistics?.subscriberCount ? Number(o.statistics.subscriberCount) : null;
        const median = t ? num(short ? t.median_views_short : t.median_views_long) : null;
        const item: ExtVideo = {
          videoId: v.id,
          channelId: s.channelId,
          channelTitle: (t?.title as string | undefined) ?? o?.snippet?.title ?? null,
          title: s.title,
          views,
          publishedAt: s.publishedAt,
          durationSec: duration,
          isShort: short,
          outlier: outlierScore(views, median),
          vph: null,
          vphLifetime: lifetimeVph(views, new Date(s.publishedAt), now),
          subs,
          viewsPerSub: views !== null && subs ? round(views / subs, 2) : null,
          tracked: Boolean(t),
          rarity: t ? rarityOf(num(t.max_outlier_30d), subs, rules) : null,
          channelMedian: median,
          tags: s.tags ?? [],
          source: "api",
          audioLanguage: s.defaultAudioLanguage ?? null,
          collectedAt: now.toISOString(),
        };
        res.videos[v.id] = item;
        videoCache.set(v.id, item, now.getTime());
      }
      for (const id of pending) {
        if (found.has(id)) continue;
        videoCache.set(id, null, now.getTime());
        res.missing.push(id);
      }
    } catch (error) {
      if (!(error instanceof QuotaExceededError)) throw error;
      res.quotaExhausted = true;
      res.missing.push(...pending.filter((id) => !res.videos[id]));
    }
    return finish();
  });

  /** Canal da página aberta: por ID ou @handle. */
  app.get("/api/ext/channel", async (c) => {
    const rules = await getRules(db);
    let channelId = c.req.query("id") ?? null;
    const handle = c.req.query("handle")?.trim().toLowerCase() ?? null;
    if (channelId && !CHANNEL_ID.test(channelId)) return bad(c, "id inválido.");
    if (!channelId && handle) {
      const h = handle.startsWith("@") ? handle : `@${handle}`;
      const { rows } = await db.query<Row>("select channel_id from channels where lower(handle) = $1 limit 1", [h]);
      channelId = rows[0] ? String(rows[0].channel_id) : null;
      if (!channelId) {
        const cached = handleCache.get(h, rules.extCacheHours * 3_600_000, clock().getTime());
        if (cached) channelId = cached.value;
        else if (rules.extLookups) {
          const ctx = await deps.youtube?.();
          if (ctx) {
            try {
              channelId = (await ctx.yt.channelByHandle(h))?.id ?? null;
              handleCache.set(h, channelId, clock().getTime());
            } catch (error) {
              if (!(error instanceof QuotaExceededError)) throw error;
            }
          }
        }
      }
    }
    if (!channelId) return c.json({ tracked: false, channelId: null, card: null, folders: [], panelUrl: null, rpm: rulesRpm(rules) } satisfies ExtChannelResponse);

    const row = await channelRow(db, channelId);
    const face = row ? (await currentChannelAssessments(db,channelId)).find(a=>a.facet==="faceless") : null;
    const [folders, member] = await Promise.all([listFolders(db), row ? channelFolderIds(db, channelId) : Promise.resolve(new Set<number>())]);
    const card = row ? toChannelCard(row, rules) : null;
    const earnings = card ? await loadChannelEarnings(db, card, rules, clock(), (await loadChannelSignals(db, channelId, clock())).evidence) : null;
    const res: ExtChannelResponse = {
      tracked: Boolean(row),
      blocked: !row && (await blockedChannelIds(db, [channelId])).has(channelId),
      channelId,
      card,
      earnings,
      rpm: earnings?.estimate?.rpm ?? rulesRpm(rules),
      folders: folders.map((f) => ({ id: f.id, name: f.name, member: member.has(f.id) })),
      panelUrl: row ? `/#/canal/${channelId}` : null,
      assessment: face ? {status:face.status,method:face.method,model:face.model,confidence:face.confidence,assessedAt:face.assessedAt} : null,
    };
    return c.json(res);
  });

  /** Conferência de anúncios feita pela extensão nos vídeos recentes (sem login, sem cota). */
  app.post("/api/ext/channel/monetization", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { channelId?: unknown; videosChecked?: unknown; videosWithAds?: unknown; membership?: unknown } | null;
    const channelId = typeof b?.channelId === "string" ? b.channelId : "";
    if (!CHANNEL_ID.test(channelId)) return bad(c, "channelId inválido.");
    const checked = Number(b?.videosChecked), withAds = Number(b?.videosWithAds);
    if (!Number.isInteger(checked) || !Number.isInteger(withAds) || checked < 0 || checked > 20 || withAds < 0 || withAds > checked) return bad(c, "Conferência inválida.");
    if (!(await channelRow(db, channelId))) return c.json({ saved: false, earnings: null });
    await saveMonetizationCheck(db, channelId, { videosChecked: checked, videosWithAds: withAds, membership: b?.membership === true }, clock());
    const rules = await getRules(db);
    const row = await channelRow(db, channelId);
    const earnings = row ? await loadChannelEarnings(db, toChannelCard(row, rules), rules, clock(), (await loadChannelSignals(db, channelId, clock())).evidence) : null;
    return c.json({ saved: true, earnings });
  });

  /** Próximos canais da base para a extensão conferir anúncios: nunca conferidos primeiro, depois os mais antigos (> 7 dias). */
  app.get("/api/ext/monetization/queue", async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 1, 1), 20);
    const { rows } = await db.query<{ channel_id: string }>(
      `select c.channel_id from channels c left join channel_monetization m on m.channel_id = c.channel_id
        where c.status = 'active' and (m.channel_id is null or m.checked_at < $1)
        order by m.checked_at asc nulls first, c.subs desc nulls last limit $2`,
      [new Date(clock().getTime() - 7 * 86_400_000).toISOString(), limit],
    );
    const { rows: left } = await db.query<{ n: number }>(
      `select count(*)::int as n from channels c left join channel_monetization m on m.channel_id = c.channel_id
        where c.status = 'active' and (m.channel_id is null or m.checked_at < $1)`,
      [new Date(clock().getTime() - 7 * 86_400_000).toISOString()],
    );
    return c.json({ items: rows.map((r) => r.channel_id), remaining: Number(left[0]?.n ?? 0) });
  });

  /** "Medir este canal": coleta completa em segundo plano (~3 unidades). */
  app.post("/api/ext/channel/track", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { channelId?: unknown } | null;
    const channelId = typeof body?.channelId === "string" ? body.channelId : "";
    if (!CHANNEL_ID.test(channelId)) return bad(c, "channelId inválido.");
    if ((await blockedChannelIds(db, [channelId])).has(channelId)) {
      return c.json({ error: "Você bloqueou este canal. Para medir, desbloqueie em Canais bloqueados no painel." }, 409);
    }
    return c.json(await tasks.enqueue("refresh-channel", { channelId, via: "extension" }));
  });

  /**
   * Captura passiva: o número exato de views que a página do vídeo já mostra vira snapshot,
   * sem gastar cota. Só para canais da base.
   */
  app.post("/api/ext/observe", async (c) => {
    const b = (await c.req.json().catch(() => null)) as {
      videoId?: unknown;
      channelId?: unknown;
      views?: unknown;
      title?: unknown;
      publishedAt?: unknown;
      durationSec?: unknown;
      tags?: unknown;
    } | null;
    const videoId = typeof b?.videoId === "string" ? b.videoId : "";
    const channelId = typeof b?.channelId === "string" ? b.channelId : "";
    const views = typeof b?.views === "number" ? b.views : NaN;
    if (!VIDEO_ID.test(videoId) || !CHANNEL_ID.test(channelId)) return bad(c, "videoId/channelId inválidos.");
    if (!Number.isInteger(views) || views < 0) return bad(c, "views deve ser um inteiro ≥ 0.");

    const rules = await getRules(db);
    const now = clock();
    const reply = (r: ExtObserveResponse) => c.json(r);
    const ch = await db.query<Row>("select channel_id from channels where channel_id = $1 and status = 'active'", [channelId]);
    if (!ch.rows.length) return reply({ stored: false, reason: "canal fora da base", outlier: null });

    const existing = await db.query<Row>("select channel_id, published_at from videos where video_id = $1", [videoId]);
    let publishedAt: Date;
    if (existing.rows[0]) {
      if (String(existing.rows[0].channel_id) !== channelId) return bad(c, "Vídeo pertence a outro canal.");
      publishedAt = new Date(existing.rows[0].published_at as string);
      const last = await db.query<Row>("select max(taken_at) as t from video_snapshots where video_id = $1", [videoId]);
      const lastAt = last.rows[0]?.t ? new Date(last.rows[0].t as string).getTime() : 0;
      if (now.getTime() - lastAt < OBSERVE_MIN_GAP_MS) {
        return reply({ stored: false, reason: "snapshot recente", outlier: null });
      }
      await db.query("update videos set views = $2 where video_id = $1", [videoId, views]);
    } else {
      // Vídeo novo de canal da base (ainda não coletado): entra com o que a página informa.
      const title = typeof b?.title === "string" ? b.title.slice(0, 500) : null;
      const pub = typeof b?.publishedAt === "string" ? new Date(b.publishedAt) : null;
      if (!title || !pub || Number.isNaN(pub.getTime())) return bad(c, "Vídeo novo precisa de title e publishedAt.");
      publishedAt = pub;
      const duration = typeof b?.durationSec === "number" && b.durationSec >= 0 ? Math.round(b.durationSec) : null;
      const tags = Array.isArray(b?.tags) ? (b.tags as unknown[]).filter((t): t is string => typeof t === "string").slice(0, 100) : [];
      await db.query(
        `insert into videos (video_id, channel_id, title, published_at, duration_sec, is_short, views, tags)
         values ($1, $2, $3, $4::timestamptz, $5, $6, $7, $8::jsonb)`,
        [videoId, channelId, title, pub.toISOString(), duration, isShort(duration, rules), views, JSON.stringify(tags)],
      );
    }
    const maxAge = rules.videoSnapshotMaxVideoAgeDays * 86_400_000;
    if (publishedAt && now.getTime() - publishedAt.getTime() <= maxAge) {
      await db.query(
        "insert into video_snapshots (video_id, taken_at, views) values ($1, $2::timestamptz, $3) on conflict do nothing",
        [videoId, now.toISOString(), views],
      );
    }
    await recalcChannel(db, channelId, rules, now);
    const after = await db.query<Row>("select outlier from videos where video_id = $1", [videoId]);
    return reply({ stored: true, reason: null, outlier: num(after.rows[0]?.outlier) });
  });
}
