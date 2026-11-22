import { describe, expect, it } from "vitest";
import {
  computeBaseline,
  computeChannelMetrics,
  computeVideoMetrics,
  DEFAULT_RULES,
  growthOver,
  lifetimeVph,
  measuredVph,
  median,
  mergeRules,
  outlierScore,
  parseIsoDuration,
  type VideoForMetrics,
} from "../src";

const NOW = new Date("2026-11-10T12:00:00Z");
const H = 3_600_000;
const D = 86_400_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const rules = { ...DEFAULT_RULES };

const video = (id: string, daysAgo: number, views: number | null, durationSec = 600, liveStatus: string | null = null): VideoForMetrics => ({
  videoId: id,
  publishedAt: ago(daysAgo * D),
  views,
  durationSec,
  liveStatus,
});

describe("parseIsoDuration", () => {
  it.each([
    ["PT45S", 45],
    ["PT10M", 600],
    ["PT1H2M3S", 3723],
    ["P1DT1S", 86_401],
    ["P0D", 0],
    ["PT1.6S", 2],
  ])("%s → %d", (iso, sec) => expect(parseIsoDuration(iso)).toBe(sec));

  it("retorna null para entrada vazia ou inválida", () => {
    expect(parseIsoDuration(undefined)).toBeNull();
    expect(parseIsoDuration("10 minutos")).toBeNull();
  });
});

describe("median", () => {
  it("ímpar, par e vazio", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("computeBaseline", () => {
  const videos = [
    video("v1", 30, 1000),
    video("v2", 25, 1200),
    video("v3", 20, 800),
    video("v4", 15, 1100),
    video("v5", 10, 900),
    video("v6", 5, 50_000),
    video("young", 0.5, 10), // menos de 48 h: fora
    video("s1", 12, 10_000, 45),
    video("s2", 8, 20_000, 45),
    video("s3", 6, 30_000, 45),
    video("live", 3, 99_999, 0, "upcoming"),
    video("noviews", 9, null),
  ];

  it("separa longos e Shorts e ignora vídeos novos, ao vivo e sem views", () => {
    const b = computeBaseline(videos, NOW, rules);
    expect(b.long).toBe(1050);
    expect(b.sampleLong).toBe(6);
    expect(b.short).toBe(20_000);
    expect(b.sampleShort).toBe(3);
  });

  it("usa só os N mais recentes", () => {
    const b = computeBaseline(videos, NOW, { ...rules, baselineWindow: 2 });
    expect(b.long).toBe((50_000 + 900) / 2);
  });

  it("sem vídeos suficientes não há mediana", () => {
    const b = computeBaseline(videos.slice(0, 2), NOW, rules);
    expect(b.long).toBeNull();
    expect(b.sampleLong).toBe(2);
  });

  it("respeita shortMaxSec", () => {
    const b = computeBaseline(videos, NOW, { ...rules, shortMaxSec: 30 });
    expect(b.short).toBeNull();
    expect(b.sampleLong).toBe(9);
  });
});

describe("outlierScore", () => {
  it("views ÷ mediana, com 2 casas", () => {
    expect(outlierScore(50_000, 1050)).toBe(47.62);
    expect(outlierScore(500, 1000)).toBe(0.5);
  });
  it("null sem mediana ou views", () => {
    expect(outlierScore(null, 1000)).toBeNull();
    expect(outlierScore(1000, null)).toBeNull();
    expect(outlierScore(1000, 0)).toBeNull();
  });
});

describe("measuredVph", () => {
  it("usa o snapshot anterior mais próximo com intervalo mínimo", () => {
    const snaps = [
      { takenAt: ago(48 * H), views: 0 },
      { takenAt: ago(24 * H), views: 1000 },
      { takenAt: ago(0.5 * H), views: 3000 }, // a menos de 1 h do último: ignorado
      { takenAt: NOW, views: 3400 },
    ];
    expect(measuredVph(snaps, rules)).toBe(100);
  });

  it("null com um snapshot só ou anterior fora da janela", () => {
    expect(measuredVph([{ takenAt: NOW, views: 10 }], rules)).toBeNull();
    expect(measuredVph([{ takenAt: ago(100 * H), views: 0 }, { takenAt: NOW, views: 100 }], rules)).toBeNull();
  });

  it("não fica negativo quando o YouTube remove views", () => {
    expect(measuredVph([{ takenAt: ago(10 * H), views: 1000 }, { takenAt: NOW, views: 900 }], rules)).toBe(0);
  });
});

describe("lifetimeVph e growthOver", () => {
  it("views por hora desde a publicação, mínimo 1 h", () => {
    expect(lifetimeVph(2400, ago(24 * H), NOW)).toBe(100);
    expect(lifetimeVph(50, ago(10 * 60_000), NOW)).toBe(50);
    expect(lifetimeVph(null, ago(H), NOW)).toBeNull();
  });

  it("crescimento contra o snapshot de N dias atrás", () => {
    const snaps = [
      { takenAt: ago(31 * D), value: 100 },
      { takenAt: ago(8 * D), value: 400 },
      { takenAt: ago(7 * D), value: 500 },
      { takenAt: ago(1 * D), value: 900 },
      { takenAt: NOW, value: 1000 },
    ];
    expect(growthOver(snaps, 7)).toBe(500);
    expect(growthOver(snaps, 30)).toBe(900);
  });

  it("sem histórico suficiente, null", () => {
    expect(growthOver([{ takenAt: ago(D), value: 1 }, { takenAt: NOW, value: 2 }], 7)).toBeNull();
    expect(growthOver([{ takenAt: ago(8 * D), value: null }, { takenAt: NOW, value: 2 }], 7)).toBeNull();
  });
});

describe("computeChannelMetrics", () => {
  const videos = [video("v1", 30, 1000), video("v2", 25, 1200), video("v3", 20, 800), video("v4", 15, 1100), video("v5", 10, 900), video("v6", 5, 50_000)];
  const baseline = computeBaseline(videos, NOW, rules);
  const outliers = new Map(videos.map((v) => [v.videoId, computeVideoMetrics(v, baseline, [], NOW, rules).outlier]));

  it("histórico completo: idade pelo 1º vídeo", () => {
    const m = computeChannelMetrics({
      videos,
      outliers,
      videoCountTotal: 6,
      channelCreatedAt: ago(400 * D),
      channelSnapshots: [],
      baseline,
      now: NOW,
    });
    expect(m.firstVideoAt?.toISOString()).toBe(ago(30 * D).toISOString());
    expect(m.ageDays).toBe(30);
    expect(m.ageSource).toBe("first_video");
    expect(m.uploadIntervalDays).toBe(5);
    expect(m.uploadsLast30d).toBe(6);
    expect(m.maxOutlier30d).toBe(47.62);
    expect(m.medianViewsLong).toBe(1050);
    expect(m.subsGrowth7d).toBeNull();
  });

  it("histórico incompleto: idade pela criação do canal", () => {
    const m = computeChannelMetrics({
      videos,
      outliers,
      videoCountTotal: 300,
      channelCreatedAt: ago(400 * D),
      channelSnapshots: [],
      baseline,
      now: NOW,
    });
    expect(m.firstVideoAt).toBeNull();
    expect(m.ageDays).toBe(400);
    expect(m.ageSource).toBe("channel_created");
  });
});

describe("mergeRules", () => {
  it("aplica valores válidos e ignora inválidos/desconhecidos", () => {
    const r = mergeRules({ shortMaxSec: 60, baselineWindow: "10", dailyQuota: -5, foo: 1 });
    expect(r.shortMaxSec).toBe(60);
    expect(r.baselineWindow).toBe(10);
    expect(r.dailyQuota).toBe(DEFAULT_RULES.dailyQuota);
    expect("foo" in r).toBe(false);
  });
});
