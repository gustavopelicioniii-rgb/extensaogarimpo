import { describe, expect, it } from "vitest";
import { estimateYpp, referenceRpm, resolveRpm, typicalRetention, YPP } from "../src";

const NOW = new Date("2026-12-03T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const base = { subsHidden: false, videoCount: null, storedVideos: 0, oldestStoredAt: null, viewsGrowth30d: null, monetizedSignal: false };

describe("requisitos do Programa de Parcerias", () => {
  it("horas assistidas = views × duração × retenção típica, só de longos do último ano", () => {
    // 10 min a 38% de retenção = 228 s por view; 100 mil views = 6.333 h.
    const r = estimateYpp({ ...base, subs: 5000, videos: [
      { views: 100_000, durationSec: 600, isShort: false, publishedAt: ago(30) },
      { views: 9_000_000, durationSec: 600, isShort: false, publishedAt: ago(400) },
      { views: 50_000, durationSec: 30, isShort: true, publishedAt: ago(10) },
    ] }, NOW);
    expect(typicalRetention(600)).toBe(0.38);
    expect(r.watchHours).toEqual({ low: 4433, mid: 6333, high: 8233, source: "uploads-12m" });
    expect(r.shortsViews90d).toBe(50_000);
    expect(r.status).toBe("eligible");
    expect(r.longUploads12m).toBe(1);
  });

  it("canal com poucos inscritos fica longe ou perto, mesmo com horas", () => {
    const videos = [{ views: 200_000, durationSec: 900, isShort: false, publishedAt: ago(20) }];
    expect(estimateYpp({ ...base, subs: 300, videos }, NOW).status).toBe("far");
    expect(estimateYpp({ ...base, subs: 700, videos }, NOW).status).toBe("near");
    expect(estimateYpp({ ...base, subs: 700, videos: [...videos, ...videos, ...videos] }, NOW).entryTier).toBe(true);
  });

  it("caminho dos Shorts: 10 milhões em 90 dias", () => {
    const r = estimateYpp({ ...base, subs: 20_000, videos: [{ views: 12_000_000, durationSec: 40, isShort: true, publishedAt: ago(5) }] }, NOW);
    expect(r.status).toBe("eligible");
    expect(r.progress.shorts).toBe(1.2);
  });

  it("anúncios ou membros vistos valem como monetizado; sem vídeos fica sem dados", () => {
    expect(estimateYpp({ ...base, subs: 50, monetizedSignal: true, videos: [] }, NOW).status).toBe("monetized");
    expect(estimateYpp({ ...base, subs: 50_000, videos: [] }, NOW).status).toBe("unknown");
  });

  it("projeta pela alta de views dos últimos 30 dias quando vídeos antigos ainda rendem", () => {
    const r = estimateYpp({ ...base, subs: 50_000, viewsGrowth30d: 1_000_000,
      videos: [{ views: 10_000, durationSec: 600, isShort: false, publishedAt: ago(60) }] }, NOW);
    expect(r.watchHours.source).toBe("growth-30d");
    expect(r.watchHours.mid).toBe(Math.round(12_000_000 * 228 / 3600));
  });

  it("marca dados parciais quando faltam vídeos do ano na base", () => {
    const videos = [{ views: 1000, durationSec: 600, isShort: false, publishedAt: ago(30) }];
    expect(estimateYpp({ ...base, subs: 2000, videoCount: 300, storedVideos: 50, oldestStoredAt: ago(100), videos }, NOW).partial).toBe(true);
    expect(estimateYpp({ ...base, subs: 2000, videoCount: 300, storedVideos: 50, oldestStoredAt: ago(800), videos }, NOW).partial).toBe(false);
  });

  it("usa as regras atuais do YouTube", () => {
    expect(YPP.full).toEqual({ subs: 1000, watchHours: 4000, shortsViews90d: 10_000_000 });
  });
});

describe("RPM de referência", () => {
  it("faixa do nicho-mãe ajustada pelo país, ou pelo idioma quando falta o país", () => {
    expect(referenceRpm("Finanças pessoais", "US", "en")).toMatchObject({ longMin: 8, longMax: 20, niche: "Finanças e negócios", basis: "country" });
    expect(referenceRpm("Finanças pessoais", "BR", "pt")).toMatchObject({ longMin: 2.4, longMax: 6 });
    expect(referenceRpm("Histórias de terror", null, "pt-BR")).toMatchObject({ longMin: 0.6, longMax: 1.5, basis: "language" });
    expect(referenceRpm("algo novo", null, null)).toMatchObject({ niche: "Outros", basis: "unknown", weight: 0.4 });
  });
  it("RPM próprio do nicho vence a referência; Shorts seguem o padrão", () => {
    const defaults = { longMin: 0.25, longMax: 4, shortMin: 0.01, shortMax: 0.1 };
    expect(resolveRpm(defaults, { rpmMin: 5, rpmMax: 9 }, { longMin: 1, longMax: 2 })).toEqual({ rpm: { ...defaults, longMin: 5, longMax: 9 }, source: "niche" });
    expect(resolveRpm(defaults, null, { longMin: 1, longMax: 2 })).toEqual({ rpm: { ...defaults, longMin: 1, longMax: 2 }, source: "reference" });
    expect(resolveRpm(defaults, null)).toEqual({ rpm: defaults, source: "default" });
  });
});
