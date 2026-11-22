import {
  computeBaseline,
  computeChannelMetrics,
  computeVideoMetrics,
  refreshIntervalFor,
  type ChannelMetrics,
  type Rules,
} from "@minerador/core";
import type { Db } from "../db/client";
import { listActiveChannelIds, loadChannelMetricsSource, saveMetrics, type VideoMetricsRow } from "../db/repo";

/** Recalcula as métricas de um canal só com dados do banco (não gasta cota). */
export async function recalcChannel(db: Db, channelId: string, rules: Rules, now: Date): Promise<ChannelMetrics | null> {
  const src = await loadChannelMetricsSource(db, channelId, now, rules.vphMaxLookbackHours);
  if (!src) return null;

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
  const interval = refreshIntervalFor(channel, now, rules);
  await saveMetrics(db, channelId, channel, rows, now, interval.hours);
  return channel;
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
