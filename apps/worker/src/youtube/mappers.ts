import { isShort, parseIsoDuration, type Rules } from "@minerador/core";
import type { ChannelRow, VideoRow } from "../db/repo";
import type { YtChannel, YtThumbnails, YtVideo } from "./types";

const num = (v: string | undefined): number | null => {
  if (v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function bestThumb(t: YtThumbnails | undefined, prefer: (keyof YtThumbnails)[]): string | null {
  for (const k of prefer) {
    const url = t?.[k]?.url;
    if (url) return url;
  }
  return null;
}

export function toChannelRow(c: YtChannel): ChannelRow {
  const s = c.snippet;
  const st = c.statistics;
  const handle = s?.customUrl ? (s.customUrl.startsWith("@") ? s.customUrl : `@${s.customUrl}`) : null;
  return {
    channel_id: c.id,
    title: s?.title ?? c.id,
    handle,
    description: s?.description ?? null,
    avatar_url: bestThumb(s?.thumbnails, ["high", "medium", "default"]),
    banner_url: c.brandingSettings?.image?.bannerExternalUrl ?? null,
    country: s?.country ?? null,
    default_language: s?.defaultLanguage ?? null,
    created_at_yt: s?.publishedAt ?? null,
    uploads_playlist_id: c.contentDetails?.relatedPlaylists?.uploads ?? null,
    subs: st?.hiddenSubscriberCount ? null : num(st?.subscriberCount),
    subs_hidden: Boolean(st?.hiddenSubscriberCount),
    total_views: num(st?.viewCount),
    video_count: num(st?.videoCount),
  };
}

export function toVideoRow(v: YtVideo, rules: Pick<Rules, "shortMaxSec">): VideoRow | null {
  const s = v.snippet;
  if (!s) return null;
  const duration = parseIsoDuration(v.contentDetails?.duration);
  const live = s.liveBroadcastContent;
  return {
    video_id: v.id,
    channel_id: s.channelId,
    title: s.title,
    description: s.description ?? null,
    published_at: s.publishedAt,
    duration_sec: duration,
    is_short: isShort(duration, rules),
    live_status: live && live !== "none" ? live : null,
    thumb_url: bestThumb(s.thumbnails, ["maxres", "standard", "high", "medium", "default"]),
    tags: s.tags ?? [],
    category_id: s.categoryId ?? null,
    default_audio_language: s.defaultAudioLanguage ?? null,
    paid_product_placement: v.paidProductPlacementDetails?.hasPaidProductPlacement ?? null,
    views: num(v.statistics?.viewCount),
    likes: num(v.statistics?.likeCount),
    comments: num(v.statistics?.commentCount),
  };
}
