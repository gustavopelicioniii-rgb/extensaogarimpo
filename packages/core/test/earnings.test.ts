import { describe, expect, it } from "vitest";
import { youtubeAskedToStop, watchLengthSec, adsFromWatchHtml, estimateEarnings, membershipFromChannelHtml, monetizationVerdict, monthlyViews, resolveRpm, type RpmRange } from "../src/earnings";

const NOW = new Date("2026-11-21T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const RPM: RpmRange = { longMin: 1, longMax: 4, shortMin: 0.01, shortMax: 0.1 };

describe("views do mês", () => {
  const videos = [
    { views: 90_000, publishedAt: daysAgo(5), isShort: false },
    { views: 10_000, publishedAt: daysAgo(10), isShort: true },
    { views: 500_000, publishedAt: daysAgo(200), isShort: false },
  ];
  it("prefere o crescimento medido de 30 dias", () => {
    expect(monthlyViews({ viewsGrowth30d: 120_000, viewsGrowth7d: 70_000, videos }, NOW)).toEqual({ views: 120_000, shortShare: 0.1, source: "measured-30d" });
  });
  it("projeta 7 dias quando falta histórico de 30", () => {
    expect(monthlyViews({ viewsGrowth30d: null, viewsGrowth7d: 7_000, videos }, NOW)).toMatchObject({ views: 30_000, source: "projected-7d" });
  });
  it("cai para a soma dos vídeos do mês (piso) e devolve null sem nada", () => {
    expect(monthlyViews({ viewsGrowth30d: null, viewsGrowth7d: null, videos }, NOW)).toEqual({ views: 100_000, shortShare: 0.1, source: "recent-uploads" });
    expect(monthlyViews({ viewsGrowth30d: null, viewsGrowth7d: null, videos: [videos[2]!] }, NOW)).toBeNull();
  });
  it("ignora crescimento negativo (recontagem do YouTube)", () => {
    expect(monthlyViews({ viewsGrowth30d: -500, viewsGrowth7d: null, videos }, NOW)?.source).toBe("recent-uploads");
  });
});

describe("faixa de ganhos", () => {
  it("separa longos e Shorts", () => {
    const e = estimateEarnings({ views: 1_000_000, shortShare: 0.5, source: "measured-30d" }, RPM, "default");
    expect(e).toMatchObject({ min: 505, max: 2050, currency: "USD" });
  });
  it("arredonda centavos em valores pequenos", () => {
    expect(estimateEarnings({ views: 1234, shortShare: 0, source: "recent-uploads" }, RPM, "default")).toMatchObject({ min: 1.23, max: 4.94 });
  });
  it("RPM do nicho só vale com mínimo e máximo, e só para longos", () => {
    expect(resolveRpm(RPM, { rpmMin: 8, rpmMax: 3 })).toEqual({ rpm: { ...RPM, longMin: 3, longMax: 8 }, source: "niche" });
    expect(resolveRpm(RPM, { rpmMin: 8, rpmMax: null }).source).toBe("default");
  });
});

describe("veredito de monetização", () => {
  it("anúncios ou membros → provável", () => {
    const check = { videosChecked: 3, videosWithAds: 1, membership: false, checkedAt: NOW.toISOString() };
    expect(monetizationVerdict({ subs: 50_000, subsHidden: false, check }).status).toBe("likely");
    expect(monetizationVerdict({ subs: 50_000, subsHidden: false, check: null, evidence: [{ kind: "membership", videoId: "x", publishedAt: NOW.toISOString() }] }).status).toBe("likely");
  });
  it("menos de mil inscritos ou nenhum anúncio em 2+ vídeos → improvável", () => {
    expect(monetizationVerdict({ subs: 400, subsHidden: false, check: null }).status).toBe("unlikely");
    expect(monetizationVerdict({ subs: 9_000, subsHidden: false, check: { videosChecked: 3, videosWithAds: 0, membership: false, checkedAt: NOW.toISOString() } }).status).toBe("unlikely");
  });
  it("sem conferência e acima do mínimo → sem sinal", () => {
    const v = monetizationVerdict({ subs: 9_000, subsHidden: false, check: null });
    expect(v.status).toBe("unknown");
    expect(v.reasons.join(" ")).toMatch(/extensão/);
    expect(monetizationVerdict({ subs: 10, subsHidden: true, check: null }).status).toBe("unknown");
  });
});

describe("leitura do HTML do YouTube", () => {
  it("acha anúncios programados no player", () => {
    expect(adsFromWatchHtml('var ytInitialPlayerResponse = {"adPlacements":[{"adPlacementRenderer":{}}]}')).toBe(true);
    expect(adsFromWatchHtml('var ytInitialPlayerResponse = {"playabilityStatus":{"status":"OK"}}')).toBe(false);
    expect(adsFromWatchHtml("<html>consent</html>")).toBeNull();
  });
  it("página de robô não vira 'sem anúncios' e manda parar", () => {
    const page = (reason: string) => `var ytInitialPlayerResponse = {"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"${reason}"}};`;
    for (const reason of ["Sign in to confirm you're not a bot", "Faça login para confirmar que você não é um robô"]) {
      expect(adsFromWatchHtml(page(reason))).toBeNull();
      expect(youtubeAskedToStop(page(reason))).toBe(true);
    }
    expect(adsFromWatchHtml(page("Sign in to confirm your age"))).toBeNull();
    expect(youtubeAskedToStop(page("Sign in to confirm your age"))).toBe(false);
    expect(youtubeAskedToStop('{"playabilityStatus":{"status":"OK"},"title":"My robot"}')).toBe(false);
  });
  it("lê a duração para pular Shorts", () => {
    expect(watchLengthSec('"videoDetails":{"lengthSeconds":"42"}')).toBe(42);
    expect(watchLengthSec("nada")).toBeNull();
  });
  it("sem vídeo longo conferido, o veredito fica sem sinal", () => {
    const v = monetizationVerdict({ subs: 50_000, subsHidden: false, check: { videosChecked: 0, videosWithAds: 0, membership: false, checkedAt: NOW.toISOString() } });
    expect(v.status).toBe("unknown");
    expect(v.reasons.join(" ")).toMatch(/Shorts/);
  });
  it("acha assinatura de membros na página do canal", () => {
    expect(membershipFromChannelHtml('{"sponsorshipsPurchaseContext":{}}')).toBe(true);
    expect(membershipFromChannelHtml('{"sponsorshipsoffer":1}')).toBe(false);
  });
});
