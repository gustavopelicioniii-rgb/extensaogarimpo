import { createHash } from "node:crypto";
import { QuotaExceededError, type QuotaManager } from "./quota";
import type {
  YtChannel,
  YtChannelSection,
  YtErrorBody,
  YtListResponse,
  YtPlaylistItem,
  YtSearchItem,
  YtVideo,
} from "./types";

/** Custo em unidades de cada endpoint (https://developers.google.com/youtube/v3/determine_quota_cost). */
export const QUOTA_COST = {
  channels: 1,
  channelSections: 1,
  playlistItems: 1,
  videos: 1,
  search: 1,
} as const;

export interface VideoSearchParams {
  q: string;
  publishedAfter?: Date;
  publishedBefore?: Date;
  regionCode?: string | null;
  relevanceLanguage?: string | null;
  videoDuration?: "any" | "short" | "medium" | "long";
  videoLicense?: "creativeCommon";
  order?: "viewCount" | "relevance" | "date";
  pages?: number;
}

export interface VideoSearchHit {
  videoId: string;
  channelId: string;
}

type Endpoint = keyof typeof QUOTA_COST;

export const BATCH_SIZE = 50;

export class YouTubeApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "YouTubeApiError";
  }
}

export interface YouTubeClientOptions {
  apiKey: string;
  quota: QuotaManager;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  maxRetries?: number;
  requestTimeoutMs?: number;
  deadline?: number;
  extraSearchReserve?: number;
  sleep?: (ms: number) => Promise<void>;
}

const QUOTA_REASONS = new Set(["quotaExceeded", "dailyLimitExceeded"]);
const pendingReads = new WeakMap<object,Map<string,Promise<unknown>>>();

/**
 * `search.list` só aceita relevanceLanguage em ISO 639-1 (duas letras) ou zh-Hans/zh-Hant.
 * Idiomas declarados nos vídeos podem vir como "ase" (língua de sinais) ou "pt-BR": viram "pt" ou nada.
 */
export function searchLanguage(value: string | null | undefined): string | null {
  const v = (value ?? "").trim().replaceAll("_", "-");
  if (/^zh-(hans|hant)$/i.test(v)) return `zh-${v.slice(3, 4).toUpperCase()}${v.slice(4).toLowerCase()}`;
  const base = /^([a-z]{2})(?:-[a-z0-9]{2,8})*$/i.exec(v)?.[1];
  return base ? base.toLowerCase() : null;
}

export function chunk<T>(items: readonly T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export class YouTubeClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: YouTubeClientOptions) {
    if (!opts.apiKey) throw new Error("YOUTUBE_API_KEY não configurada (veja .env.example).");
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = opts.baseUrl ?? "https://www.googleapis.com/youtube/v3";
    this.maxRetries = opts.maxRetries ?? 2;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Limita uma coleta agendada sem alterar as consultas interativas. */
  forScheduledBatch(deadline: number, extraSearchReserve: number): YouTubeClient {
    return new YouTubeClient({ ...this.opts, maxRetries: 0, requestTimeoutMs: 6000, deadline, extraSearchReserve });
  }

  private call<T>(endpoint:Endpoint,params:Record<string,string>):Promise<T>{
    // Coalescer leituras idênticas em andamento neste processo; sem cache persistente.
    const scope=this.opts.quota.requestScope;
    let pending=pendingReads.get(scope);if(!pending){pending=new Map();pendingReads.set(scope,pending);}
    const key=createHash("sha256").update(JSON.stringify([this.opts.apiKey,this.baseUrl,this.opts.deadline,this.opts.extraSearchReserve,endpoint,Object.entries(params).sort(([a],[b])=>a.localeCompare(b))])).digest("hex");
    const existing=pending.get(key);if(existing)return existing as Promise<T>;
    const work=this.callNetwork<T>(endpoint,params);pending.set(key,work);
    void work.finally(()=>pending!.delete(key)).catch(()=>undefined);return work;
  }
  private async callNetwork<T>(endpoint: Endpoint, params: Record<string, string>): Promise<T> {
    const url = new URL(`${this.baseUrl}/${endpoint}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set("key", this.opts.apiKey);

    for (let attempt = 0; ; attempt++) {
      const remaining = this.opts.deadline === undefined ? Infinity : this.opts.deadline - Date.now();
      if (remaining < 1) throw new YouTubeApiError(0, "deadline", "Tempo da coleta esgotado.");
      const timeout = Math.min(remaining, this.opts.requestTimeoutMs ?? 20_000);
      const bucket=endpoint==="search"?"search":"general";
      await this.opts.quota.spend(QUOTA_COST[endpoint], bucket, bucket === "search" ? this.opts.extraSearchReserve : undefined);
      let res: Response;
      try {
        res = await this.fetchImpl(url, { headers: { accept: "application/json" }, signal:AbortSignal.timeout(timeout) });
      } catch {
        if (attempt < this.maxRetries) {
          await this.sleep(500 * 2 ** attempt);
          continue;
        }
        throw new YouTubeApiError(0, "network", `Falha de rede ou timeout em ${endpoint}. Tente novamente.`);
      }
      if (res.ok) return (await res.json()) as T;

      const body = (await res.json().catch(() => ({}))) as YtErrorBody;
      const reason = body.error?.errors?.[0]?.reason;
      const message = body.error?.message ?? res.statusText;

      if (res.status === 403 && reason && QUOTA_REASONS.has(reason)) {
        await this.opts.quota.markExhausted(bucket);
        throw new QuotaExceededError(`YouTube API recusou a cota ${bucket==="search"?"de buscas":"geral"} (${reason}).`,bucket);
      }
      if ((res.status >= 500 || res.status === 429 || reason === "rateLimitExceeded" || reason === "userRateLimitExceeded") && attempt < this.maxRetries) {
        await this.sleep(500 * 2 ** attempt);
        continue;
      }
      if(res.status===429||reason==="rateLimitExceeded"||reason==="userRateLimitExceeded")throw new YouTubeApiError(429,reason,"Limite temporário do YouTube. Aguarde um pouco e tente novamente.");
      // A chave vai na query string: nunca incluir a URL na mensagem.
      throw new YouTubeApiError(res.status, reason, `YouTube API ${endpoint} ${res.status}${reason ? ` (${reason})` : ""}: ${message}`);
    }
  }

  async channelsByIds(ids: readonly string[]): Promise<YtChannel[]> {
    const out: YtChannel[] = [];
    for (const part of chunk([...new Set(ids)])) {
      const res = await this.call<YtListResponse<YtChannel>>("channels", {
        part: "snippet,statistics,contentDetails,brandingSettings",
        id: part.join(","),
        maxResults: String(BATCH_SIZE),
      });
      out.push(...(res.items ?? []));
    }
    return out;
  }

  async channelByHandle(handle: string): Promise<YtChannel | null> {
    const res = await this.call<YtListResponse<YtChannel>>("channels", {
      part: "id",
      forHandle: handle.startsWith("@") ? handle : `@${handle}`,
    });
    return res.items?.[0] ?? null;
  }

  async channelByUsername(username: string): Promise<YtChannel | null> {
    const res = await this.call<YtListResponse<YtChannel>>("channels", { part: "id", forUsername: username });
    return res.items?.[0] ?? null;
  }

  /** Uma chamada do bucket Search Queries; último recurso para URLs /c/nome. */
  async searchChannelId(query: string): Promise<string | null> {
    const res = await this.call<YtListResponse<YtSearchItem>>("search", {
      part: "id",
      type: "channel",
      q: query,
      maxResults: "1",
    });
    return res.items?.[0]?.id?.channelId ?? null;
  }

  /** Busca de vídeos em páginas de até 50 resultados. */
  async searchVideos(params: VideoSearchParams): Promise<VideoSearchHit[]> {
    const hits: VideoSearchHit[] = [];
    let pageToken: string | undefined;
    const pages = Math.max(1, params.pages ?? 1);
    for (let page = 0; page < pages; page++) {
      const result = await this.searchVideoPage(params, pageToken);
      hits.push(...result.hits);
      pageToken = result.nextPageToken;
      if (!pageToken) break;
    }
    return hits;
  }

  async searchVideoPage(params: VideoSearchParams, pageToken?: string): Promise<{ hits: VideoSearchHit[]; nextPageToken?: string }> {
    const res = await this.call<YtListResponse<YtSearchItem>>("search", {
      part: "snippet",
      type: "video",
      ...(params.q ? { q: params.q } : {}),
      order: params.order ?? "viewCount",
      maxResults: String(BATCH_SIZE),
      ...(params.publishedAfter ? { publishedAfter: params.publishedAfter.toISOString() } : {}),
      ...(params.publishedBefore ? { publishedBefore: params.publishedBefore.toISOString() } : {}),
      ...(params.regionCode ? { regionCode: params.regionCode } : {}),
      ...(searchLanguage(params.relevanceLanguage) ? { relevanceLanguage: searchLanguage(params.relevanceLanguage)! } : {}),
      ...(params.videoLicense ? { videoLicense: params.videoLicense } : {}),
      ...(params.videoDuration && params.videoDuration !== "any" ? { videoDuration: params.videoDuration } : {}),
      ...(pageToken ? { pageToken } : {}),
    });
    const hits = (res.items ?? []).flatMap((item) => {
      const videoId = item.id?.videoId;
      const channelId = item.snippet?.channelId;
      return videoId && channelId ? [{ videoId, channelId }] : [];
    });
    return { hits, nextPageToken: res.nextPageToken };
  }

  /** Canais destacados nas seções do canal (1 unidade). Canal sem seções → []. */
  async channelSectionChannelIds(channelId: string): Promise<string[]> {
    let res: YtListResponse<YtChannelSection>;
    try {
      res = await this.call<YtListResponse<YtChannelSection>>("channelSections", { part: "contentDetails", channelId });
    } catch (error) {
      if (error instanceof YouTubeApiError && error.status === 404) return [];
      throw error;
    }
    const ids = (res.items ?? []).flatMap((s) => s.contentDetails?.channels ?? []);
    return [...new Set(ids)].filter((id) => id !== channelId);
  }

  /** IDs dos vídeos mais recentes de uma playlist (uploads). Playlist inexistente → []. */
  async playlistVideoIds(playlistId: string, max: number): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    while (ids.length < max) {
      let res: YtListResponse<YtPlaylistItem>;
      try {
        res = await this.call<YtListResponse<YtPlaylistItem>>("playlistItems", {
          part: "contentDetails",
          playlistId,
          maxResults: String(Math.min(BATCH_SIZE, max - ids.length)),
          ...(pageToken ? { pageToken } : {}),
        });
      } catch (error) {
        if (error instanceof YouTubeApiError && error.status === 404) return ids;
        throw error;
      }
      for (const item of res.items ?? []) {
        const id = item.contentDetails?.videoId;
        if (id) ids.push(id);
      }
      pageToken = res.nextPageToken;
      if (!pageToken) break;
    }
    return ids.slice(0, max);
  }

  async popularVideos(regionCode: string): Promise<YtVideo[]> {
    const response = await this.call<YtListResponse<YtVideo>>("videos", {
      part: "snippet,statistics,contentDetails", chart: "mostPopular", regionCode, maxResults: String(BATCH_SIZE),
    });
    return response.items ?? [];
  }

  async videosByIds(ids: readonly string[]): Promise<YtVideo[]> {
    const out: YtVideo[] = [];
    for (const part of chunk([...new Set(ids)])) {
      const res = await this.call<YtListResponse<YtVideo>>("videos", {
        part: "snippet,statistics,contentDetails,paidProductPlacementDetails",
        id: part.join(","),
        maxResults: String(BATCH_SIZE),
      });
      out.push(...(res.items ?? []));
    }
    return out;
  }
}
