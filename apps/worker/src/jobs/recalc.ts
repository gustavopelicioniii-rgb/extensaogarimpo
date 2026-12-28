import {
  computeBaseline,
  computeChannelMetrics,
  computeVideoMetrics,
  refreshIntervalFor,
  type ChannelMetrics,
  type Rules,
} from "@minerador/core";
import type { Db } from "../db/client";
import {
  addSnapshot, listActiveChannelIds, loadChannelMetricsSources, saveMetrics, takesSnapshot, upsertVideos,
  type ChannelMetricsSource, type VideoMetricsRow, type VideoRow,
} from "../db/repo";
import { mapLimit } from "../parallel";

/** Gravações simultâneas (o banco aceita 4 conexões por processo). */
const PARALLEL_SAVES = 4;

/** Recalcula as métricas de um canal só com dados do banco (não gasta cota). */
export async function recalcChannel(db: Db, channelId: string, rules: Rules, now: Date): Promise<ChannelMetrics | null> {
  const src = (await loadChannelMetricsSources(db, [channelId], now, rules.vphMaxLookbackHours)).get(channelId);
  if (!src) return null;
  const { channel, videos, intervalHours } = computeMetrics(src, rules, now);
  await saveMetrics(db, channelId, channel, videos, now, intervalHours);
  return channel;
}

/**
 * Grava os vídeos recém-lidos de um bloco de canais já com as métricas, numa escrita só por vídeo.
 * O resultado é o mesmo de gravar e depois recalcular, sem pagar duas vezes pela linha e por seus índices.
 */
export async function saveCollected(db: Db, channelIds: readonly string[], fresh: readonly VideoRow[], rules: Rules, now: Date): Promise<void> {
  const sources = await loadChannelMetricsSources(db, channelIds, now, rules.vphMaxLookbackHours);
  const byChannel = new Map<string, VideoRow[]>();
  for (const row of fresh) byChannel.set(row.channel_id, [...(byChannel.get(row.channel_id) ?? []), row]);

  const metrics = new Map<string, VideoMetricsRow>();
  const channels = [...sources].map(([channelId, src]) => {
    const rows = byChannel.get(channelId) ?? [];
    const freshIds = new Set(rows.map((r) => r.video_id));
    src.videos = src.videos.filter((v) => !freshIds.has(v.videoId));
    for (const r of rows) {
      src.videos.push({ videoId: r.video_id, publishedAt: new Date(r.published_at), views: r.views, durationSec: r.duration_sec, liveStatus: r.live_status });
      if (takesSnapshot(r, now, rules.videoSnapshotMaxVideoAgeDays)) addSnapshot(src, r.video_id, { takenAt: now, views: r.views! });
    }
    const computed = computeMetrics(src, rules, now);
    for (const m of computed.videos) if (freshIds.has(m.video_id)) metrics.set(m.video_id, m);
    return { channelId, ...computed, videos: computed.videos.filter((m) => !freshIds.has(m.video_id)) };
  });

  await upsertVideos(db, [...fresh], now, rules.videoSnapshotMaxVideoAgeDays, metrics);
  await mapLimit(channels, PARALLEL_SAVES, (c) => saveMetrics(db, c.channelId, c.channel, c.videos, now, c.intervalHours));
}

function computeMetrics(src: ChannelMetricsSource, rules: Rules, now: Date): { channel: ChannelMetrics; videos: VideoMetricsRow[]; intervalHours: number } {
  const baseline = computeBaseline(src.videos, now, rules);
  const outliers = new Map<string, number | null>();
  const rows: VideoMetricsRow[] = src.videos.map((v) => {
    const m = computeVideoMetrics(v, baseline, src.videoSnapshots.get(v.videoId) ?? [], now, rules);
    outliers.set(v.videoId, m.outlier);
    return { video_id: v.videoId, is_short: m.isShort, outlier: m.outlier, vph: m.vph, vph_lifetime: m.vphLifetime };
  });

  const channel = computeChannelMetrics({
    videos: src.videos,
    outliers,
    videoCountTotal: src.videoCount,
    channelCreatedAt: src.createdAt,
    channelSnapshots: src.channelSnapshots,
    baseline,
    now,
  });
  return { channel, videos: rows, intervalHours: refreshIntervalFor(channel, now, rules).hours };
}

export async function recalcAll(
  db: Db,
  rules: Rules,
  now: Date,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const ids = await listActiveChannelIds(db);
  for (const [i, id] of ids.entries()) {
    await recalcChannel(db, id, rules, now);
    onProgress?.(i + 1, ids.length);
  }
  return ids.length;
}
