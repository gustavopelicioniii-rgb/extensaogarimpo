import type { Rules } from "./rules";
import { DAY_MS, HOUR_MS, median, round } from "./stats";

export interface VideoForMetrics {
  videoId: string;
  publishedAt: Date;
  views: number | null;
  durationSec: number | null;
  /** "live" e "upcoming" ficam fora da mediana. */
  liveStatus?: string | null;
}

export interface ViewSnapshot {
  takenAt: Date;
  views: number;
}

export interface ChannelSnapshot {
  takenAt: Date;
  subs: number | null;
  totalViews: number | null;
}

export interface Baseline {
  long: number | null;
  short: number | null;
  sampleLong: number;
  sampleShort: number;
}

export function isShort(durationSec: number | null, rules: Pick<Rules, "shortMaxSec">): boolean {
  return durationSec !== null && durationSec > 0 && durationSec <= rules.shortMaxSec;
}

function isLive(v: VideoForMetrics): boolean {
  return v.liveStatus === "live" || v.liveStatus === "upcoming";
}

/**
 * "Normal do canal": mediana de views dos vídeos mais recentes que já têm idade mínima.
 * Longos e Shorts têm medianas separadas (públicos e volumes muito diferentes).
 */
export function computeBaseline(videos: readonly VideoForMetrics[], now: Date, rules: Rules): Baseline {
  const minAgeMs = rules.baselineMinAgeHours * HOUR_MS;
  const eligible = videos
    .filter(
      (v) =>
        v.views !== null &&
        (v.durationSec ?? 0) > 0 &&
        !isLive(v) &&
        now.getTime() - v.publishedAt.getTime() >= minAgeMs,
    )
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());

  const pick = (short: boolean) =>
    eligible
      .filter((v) => isShort(v.durationSec, rules) === short)
      .slice(0, rules.baselineWindow)
      .map((v) => v.views as number);

  const longs = pick(false);
  const shorts = pick(true);
  // Uma janela menor que o mínimo não pode zerar a mediana para sempre.
  const minVideos = Math.max(1, Math.min(rules.baselineMinVideos, rules.baselineWindow));
  const enough = (arr: number[]) => arr.length >= minVideos;
  return {
    long: enough(longs) ? median(longs) : null,
    short: enough(shorts) ? median(shorts) : null,
    sampleLong: longs.length,
    sampleShort: shorts.length,
  };
}

/** Quantas vezes o vídeo passou do normal do canal. */
export function outlierScore(views: number | null, baseline: number | null): number | null {
  if (views === null || baseline === null || baseline <= 0) return null;
  return round(views / baseline, 2);
}

/**
 * Views por hora medidas: diferença entre o snapshot mais recente e o snapshot anterior
 * mais próximo que esteja a pelo menos `vphMinIntervalHours` e no máximo `vphMaxLookbackHours`.
 * Sem par válido, retorna null (não estima).
 */
export function measuredVph(snapshots: readonly ViewSnapshot[], rules: Rules): number | null {
  if (snapshots.length < 2) return null;
  const sorted = [...snapshots].sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
  const latest = sorted[sorted.length - 1]!;
  const minMs = rules.vphMinIntervalHours * HOUR_MS;
  const maxMs = rules.vphMaxLookbackHours * HOUR_MS;
  for (let i = sorted.length - 2; i >= 0; i--) {
    const prev = sorted[i]!;
    const gap = latest.takenAt.getTime() - prev.takenAt.getTime();
    if (gap < minMs) continue;
    if (gap > maxMs) return null;
    return round(Math.max(0, latest.views - prev.views) / (gap / HOUR_MS), 1);
  }
  return null;
}

/** Média de views por hora desde a publicação (estimativa grosseira, sempre disponível). */
export function lifetimeVph(views: number | null, publishedAt: Date, now: Date): number | null {
  if (views === null) return null;
  const hours = Math.max(1, (now.getTime() - publishedAt.getTime()) / HOUR_MS);
  return round(views / hours, 1);
}

/**
 * Diferença entre o snapshot mais recente e o último snapshot tirado `days` dias antes dele
 * (com 12 h de tolerância). Sem histórico suficiente, null.
 */
export function growthOver(
  snapshots: readonly { takenAt: Date; value: number | null }[],
  days: number,
): number | null {
  const valid = snapshots
    .filter((s): s is { takenAt: Date; value: number } => s.value !== null)
    .sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
  if (valid.length < 2) return null;
  const latest = valid[valid.length - 1]!;
  const cutoff = latest.takenAt.getTime() - days * DAY_MS + 12 * HOUR_MS;
  let base: { takenAt: Date; value: number } | undefined;
  for (const s of valid) {
    if (s.takenAt.getTime() <= cutoff) base = s;
    else break;
  }
  return base ? latest.value - base.value : null;
}

export interface VideoMetrics {
  isShort: boolean;
  outlier: number | null;
  vph: number | null;
  vphLifetime: number | null;
}

export function computeVideoMetrics(
  video: VideoForMetrics,
  baseline: Baseline,
  snapshots: readonly ViewSnapshot[],
  now: Date,
  rules: Rules,
): VideoMetrics {
  const short = isShort(video.durationSec, rules);
  return {
    isShort: short,
    outlier: outlierScore(video.views, short ? baseline.short : baseline.long),
    vph: measuredVph(snapshots, rules),
    vphLifetime: lifetimeVph(video.views, video.publishedAt, now),
  };
}

export interface ChannelMetricsInput {
  videos: readonly VideoForMetrics[];
  /** Outlier já calculado de cada vídeo (por videoId). */
  outliers: ReadonlyMap<string, number | null>;
  /** video_count informado pela API (para saber se o histórico está completo). */
  videoCountTotal: number | null;
  channelCreatedAt: Date | null;
  channelSnapshots: readonly ChannelSnapshot[];
  baseline: Baseline;
  now: Date;
}

export interface ChannelMetrics {
  medianViewsLong: number | null;
  medianViewsShort: number | null;
  baselineSampleLong: number;
  baselineSampleShort: number;
  firstVideoAt: Date | null;
  lastVideoAt: Date | null;
  ageDays: number | null;
  ageSource: "first_video" | "channel_created" | null;
  uploadIntervalDays: number | null;
  uploadsLast30d: number;
  maxOutlier30d: number | null;
  subsGrowth7d: number | null;
  subsGrowth30d: number | null;
  viewsGrowth7d: number | null;
  viewsGrowth30d: number | null;
}

export function computeChannelMetrics(input: ChannelMetricsInput): ChannelMetrics {
  const { videos, outliers, videoCountTotal, channelCreatedAt, channelSnapshots, baseline, now } = input;
  const byDate = [...videos].sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
  const oldest = byDate[0];
  const newest = byDate[byDate.length - 1];

  // Com todos os vídeos em mãos, o mais antigo é o 1º vídeo do canal ("há quanto tempo posta").
  const historyComplete = videoCountTotal !== null && byDate.length > 0 && byDate.length >= videoCountTotal;
  const firstVideoAt = historyComplete && oldest ? oldest.publishedAt : null;

  let ageDays: number | null = null;
  let ageSource: ChannelMetrics["ageSource"] = null;
  if (firstVideoAt) {
    ageDays = (now.getTime() - firstVideoAt.getTime()) / DAY_MS;
    ageSource = "first_video";
  } else if (channelCreatedAt) {
    ageDays = (now.getTime() - channelCreatedAt.getTime()) / DAY_MS;
    ageSource = "channel_created";
  }

  // Ritmo de postagem: mediana dos intervalos entre os ~20 uploads mais recentes.
  const recent = byDate.slice(-21);
  const gaps: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    gaps.push((recent[i]!.publishedAt.getTime() - recent[i - 1]!.publishedAt.getTime()) / DAY_MS);
  }
  const interval = median(gaps);

  const since30 = now.getTime() - 30 * DAY_MS;
  const last30 = byDate.filter((v) => v.publishedAt.getTime() >= since30);
  const outliers30 = last30
    .map((v) => outliers.get(v.videoId) ?? null)
    .filter((o): o is number => o !== null);

  const subsSnaps = channelSnapshots.map((s) => ({ takenAt: s.takenAt, value: s.subs }));
  const viewSnaps = channelSnapshots.map((s) => ({ takenAt: s.takenAt, value: s.totalViews }));

  return {
    medianViewsLong: baseline.long,
    medianViewsShort: baseline.short,
    baselineSampleLong: baseline.sampleLong,
    baselineSampleShort: baseline.sampleShort,
    firstVideoAt,
    lastVideoAt: newest ? newest.publishedAt : null,
    ageDays: ageDays === null ? null : round(ageDays, 1),
    ageSource,
    uploadIntervalDays: interval === null ? null : round(interval, 2),
    uploadsLast30d: last30.length,
    maxOutlier30d: outliers30.length ? Math.max(...outliers30) : null,
    subsGrowth7d: growthOver(subsSnaps, 7),
    subsGrowth30d: growthOver(subsSnaps, 30),
    viewsGrowth7d: growthOver(viewSnaps, 7),
    viewsGrowth30d: growthOver(viewSnaps, 30),
  };
}
