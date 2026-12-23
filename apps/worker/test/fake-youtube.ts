import { parseIsoDuration } from "@minerador/core";

/** Imitação mínima da YouTube Data API v3 para testes (sem rede). */

export interface FakeVideo {
  id: string;
  title: string;
  publishedAt: string;
  duration: string;
  views: number;
  likes?: number;
  comments?: number;
  audioLanguage?: string;
  categoryId?: string;
  description?: string;
  paidPlacement?: boolean;
}

export interface FakeChannel {
  id: string;
  title: string;
  handle?: string;
  subs: number;
  views: number;
  createdAt: string;
  /** Se omitido, usa videos.length. */
  videoCount?: number;
  videos: FakeVideo[];
}

export interface FakeState {
  channels: FakeChannel[];
  /** Força respostas de erro: endpoint → [status, reason]. */
  fail?: Partial<Record<string, [number, string]>>;
  /** channelSections: canal → canais destacados. */
  sections?: Record<string, string[]>;
  popular?: Record<string, string[]>;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2);

/** Busca falsa: casa vídeos que compartilham pelo menos 2 palavras (ou todas, se a busca tiver menos). */
function matches(title: string, q: string): boolean {
  const qw = new Set(words(q));
  if (!q.trim()) return true;
  const shared = words(title).filter((w) => qw.has(w)).length;
  return shared >= Math.min(2, qw.size) && shared > 0;
}

export function fakeYouTube(state: FakeState) {
  const calls: Record<string, number> = {};
  const urls: string[] = [];

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const endpoint = url.pathname.split("/").pop()!;
    calls[endpoint] = (calls[endpoint] ?? 0) + 1;
    urls.push(url.href);
    const p = url.searchParams;

    const failure = state.fail?.[endpoint];
    if (failure) {
      return json({ error: { code: failure[0], message: `falha ${failure[1]}`, errors: [{ reason: failure[1] }] } }, failure[0]);
    }

    if (endpoint === "channels") {
      let found: FakeChannel[] = [];
      if (p.get("id")) found = state.channels.filter((c) => p.get("id")!.split(",").includes(c.id));
      else if (p.get("forHandle")) found = state.channels.filter((c) => c.handle?.toLowerCase() === p.get("forHandle")!.toLowerCase());
      return json({
        items: found.map((c) => ({
          id: c.id,
          snippet: {
            title: c.title,
            customUrl: c.handle,
            publishedAt: c.createdAt,
            country: "BR",
            thumbnails: { high: { url: `https://yt3.example/${c.id}.jpg` } },
          },
          statistics: { subscriberCount: String(c.subs), viewCount: String(c.views), videoCount: String(c.videoCount ?? c.videos.length) },
          contentDetails: { relatedPlaylists: { uploads: `UU${c.id.slice(2)}` } },
        })),
      });
    }

    if (endpoint === "playlistItems") {
      const ch = state.channels.find((c) => `UU${c.id.slice(2)}` === p.get("playlistId"));
      if (!ch) return json({ error: { code: 404, message: "not found", errors: [{ reason: "playlistNotFound" }] } }, 404);
      const sorted = [...ch.videos].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      const offset = Number(p.get("pageToken") ?? 0);
      const size = Number(p.get("maxResults") ?? 5);
      const page = sorted.slice(offset, offset + size);
      const next = offset + size < sorted.length ? String(offset + size) : undefined;
      return json({ items: page.map((v) => ({ contentDetails: { videoId: v.id } })), nextPageToken: next });
    }

    if (endpoint === "videos") {
      const ids = p.get("chart") === "mostPopular" ? state.popular?.[p.get("regionCode") ?? ""] ?? [] : (p.get("id") ?? "").split(",");
      const items = state.channels.flatMap((c) =>
        c.videos
          .filter((v) => ids.includes(v.id))
          .map((v) => ({
            id: v.id,
            snippet: { channelId: c.id, channelTitle: c.title, title: v.title, publishedAt: v.publishedAt, liveBroadcastContent: "none", tags: ["tag"], defaultAudioLanguage: v.audioLanguage, description: v.description, categoryId: v.categoryId },
            statistics: { viewCount: String(v.views), likeCount: String(v.likes ?? 0), commentCount: String(v.comments ?? 0) },
            contentDetails: { duration: v.duration },
            paidProductPlacementDetails: v.paidPlacement === undefined ? undefined : { hasPaidProductPlacement: v.paidPlacement },
          })),
      );
      return json({ items });
    }

    if (endpoint === "search") {
      const q = p.get("q") ?? "";
      const after = p.get("publishedAfter");
      const before = p.get("publishedBefore");
      const offset = Number(p.get("pageToken") ?? 0);
      const size = Number(p.get("maxResults") ?? 5);
      const maxDuration = p.get("videoDuration") === "short" ? 240 : Infinity;
      const hits = state.channels
        .flatMap((c) => c.videos.map((v) => ({ c, v })))
        .filter(({ v }) => matches(v.title, q) && (!after || v.publishedAt >= after))
        .filter(({ v }) => (!before || v.publishedAt <= before) && (parseIsoDuration(v.duration) ?? 0) < maxDuration)
        .sort((a, b) => b.v.views - a.v.views);
      return json({
        items: hits.slice(offset, offset + size).map(({ c, v }) => ({ id: { kind: "youtube#video", videoId: v.id }, snippet: { channelId: c.id, title: v.title } })),
        nextPageToken: offset + size < hits.length ? String(offset + size) : undefined,
      });
    }

    if (endpoint === "channelSections") {
      const ids = state.sections?.[p.get("channelId") ?? ""] ?? [];
      return json({ items: ids.length ? [{ snippet: { type: "multipleChannels" }, contentDetails: { channels: ids } }] : [] });
    }
    return json({ error: { code: 400, message: "endpoint desconhecido" } }, 400);
  }) as typeof fetch;

  return { fetchImpl, calls, urls };
}
