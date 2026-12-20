import { describe, expect, it } from "vitest";
import {
  channelRefFromUrl,
  formatCues,
  outlierTier,
  parseAgo,
  toCsv,
  isSmallHit,
  pageKind,
  parseClock,
  parseCount,
  parseTranscript,
  parseViewsText,
  summarize,
  videoIdFromHref,
  usdRange,
} from "../src/shared/parse";

describe("páginas e IDs", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "watch"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "shorts"],
    ["https://www.youtube.com/results?search_query=terror", "search"],
    ["https://www.youtube.com/", "home"],
    ["https://www.youtube.com/@canal/videos", "channel"],
    ["https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa", "channel"],
    ["https://www.youtube.com/feed/history", "other"],
  ])("%s → %s", (href, kind) => expect(pageKind(href)).toBe(kind));

  it("canal da URL", () => {
    expect(channelRefFromUrl("https://www.youtube.com/@Hist%C3%B3rias/videos")).toEqual({ handle: "@Histórias" });
    expect(channelRefFromUrl("https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa/shorts")).toEqual({ id: "UCaaaaaaaaaaaaaaaaaaaaaa" });
    expect(channelRefFromUrl("https://www.youtube.com/watch?v=x")).toBeNull();
  });

  it.each([
    ["/watch?v=dQw4w9WgXcQ&t=10s", "dQw4w9WgXcQ"],
    ["/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?si=x", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=curto", null],
    ["/playlist?list=PL123", null],
    ["https://evil.example/watch?v=dQw4w9WgXcQ", null],
    [null, null],
  ])("videoIdFromHref(%s)", (href, id) => expect(videoIdFromHref(href)).toBe(id));
});

describe("números escritos pelo YouTube", () => {
  it.each([
    ["1,2 mi de visualizações", 1_200_000],
    ["12 mil visualizações", 12_000],
    ["3,4 mil", 3_400],
    ["1.234.567 visualizações", 1_234_567],
    ["1.2M views", 1_200_000],
    ["345K views", 345_000],
    ["1,234,567 views", 1_234_567],
    ["2,5 M de visualizaciones", 2_500_000],
    ["1,1 mil millones de vistas", 1_100_000_000],
    ["987 visualizações", 987],
    ["1 234 567 views", 1_234_567],
    ["Nenhuma visualização", 0],
    ["há 3 dias", 3],
    ["sem número", null],
  ])("%s → %s", (text, n) => expect(parseCount(text)).toBe(n));

  it("acha a parte de views no meio dos metadados", () => {
    expect(parseViewsText("Canal X • 1,2 mi de visualizações • há 3 dias")).toBe(1_200_000);
    expect(parseViewsText("há 3 dias")).toBeNull();
    expect(parseViewsText("845K views · 2 weeks ago")).toBe(845_000);
  });

  it("duração do selo da capa", () => {
    expect(parseClock("12:34")).toBe(754);
    expect(parseClock("1:02:03")).toBe(3723);
    expect(parseClock("AO VIVO")).toBeNull();
  });
});

describe("resumo da busca e atalhos", () => {
  const now = new Date("2026-11-10T00:00:00Z");
  const item = (views: number | null, daysAgo: number, subs: number | null, outlier: number | null = null, vps: number | null = null) => ({
    views,
    publishedAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
    subs,
    outlier,
    viewsPerSub: vps,
  });

  it("média, mediana, recentes e canais pequenos com 100 mil+", () => {
    const s = summarize([item(100, 2, 1000), item(300_000, 10, 20_000, 12, 15), item(200, 40, 5_000_000), item(null, 1, null)], now);
    expect(s).toMatchObject({ count: 4, median: 200, last30d: 3, smallHits: 1, maxOutlier: 12, maxViewsPerSub: 15 });
    expect(s.mean).toBeCloseTo(100_100, 0);
    expect(summarize([], now)).toMatchObject({ count: 0, mean: null, median: null, maxOutlier: null });
  });

  it("canal pequeno que estourou", () => {
    expect(isSmallHit(item(50_000, 1, 10_000, 6))).toBe(true);
    expect(isSmallHit(item(50_000, 1, 10_000, null, 3.2))).toBe(true);
    expect(isSmallHit(item(50_000, 1, 900_000, 20))).toBe(false);
    expect(isSmallHit(item(50_000, 1, null, 20))).toBe(false);
  });
});

describe("transcrição", () => {
  it("json3", () => {
    const raw = JSON.stringify({ events: [{ tStartMs: 0, segs: [{ utf8: "Olá " }, { utf8: "pessoal" }] }, { tStartMs: 1500 }, { tStartMs: 62_000, segs: [{ utf8: "\n" }] }, { tStartMs: 63_000, segs: [{ utf8: "fim" }] }] });
    const cues = parseTranscript(raw);
    expect(cues).toEqual([
      { start: 0, text: "Olá pessoal" },
      { start: 63, text: "fim" },
    ]);
    expect(formatCues(cues, true)).toBe("[0:00] Olá pessoal\n[1:03] fim");
    expect(formatCues(cues, false)).toBe("Olá pessoal fim");
  });

  it("XML clássico e srv3, com entidades", () => {
    expect(parseTranscript('<transcript><text start="1.5" dur="2">Tom &amp; Jerry &#39;ok&#39;</text></transcript>')).toEqual([{ start: 1.5, text: "Tom & Jerry 'ok'" }]);
    expect(parseTranscript('<timedtext><body><p t="3000" d="900"><s>uma</s><s> casa</s></p></body></timedtext>')).toEqual([{ start: 3, text: "uma casa" }]);
    expect(parseTranscript("   ")).toEqual([]);
  });
});

describe("data relativa, faixas e planilha", () => {
  const now = new Date("2026-11-10T12:00:00Z");
  it.each([
    ["há 3 dias", 3 * 86_400_000],
    ["2 weeks ago", 14 * 86_400_000],
    ["hace 1 mes", 30 * 86_400_000],
    ["Transmitido há 5 horas", 5 * 3_600_000],
    ["há 1 ano", 365 * 86_400_000],
  ])("%s", (text, ms) => expect(parseAgo(text, now)!.getTime()).toBe(now.getTime() - ms));

  it("sem 'há/ago/hace' ou sem unidade: null", () => {
    expect(parseAgo("3 dias", now)).toBeNull();
    expect(parseAgo("há pouco", now)).toBeNull();
  });

  it("faixas do outlier", () => {
    expect([1.5, 2, 5, 20, 100, 1000].map(outlierTier)).toEqual(["ox0", "ox1", "ox2", "ox3", "ox4", "ox5"]);
  });

  it("CSV com BOM, ponto e vírgula, vírgula decimal e proteção de fórmula", () => {
    const csv = toCsv(["a", "b"], [[1.5, "=SOMA(1)"], [null, 'x;"y"']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('a;b\r\n1,5;\'=SOMA(1)\r\n;"x;""y"""\r\n');
  });
});

it("faixa de ganhos curta para o cartão", () => {
  expect(usdRange(51_630, 129_074)).toBe("US$ 52–129 mil");
  expect(usdRange(800, 2_000)).toBe("US$ 0,8–2 mil");
  expect(usdRange(1_250_000, 3_400_000)).toBe("US$ 1,3–3,4 mi");
  expect(usdRange(500_000, 1_300_000)).toBe("US$ 0,5–1,3 mi");
  expect(usdRange(0.125, 0.5)).toBe("US$ 0,13–0,5");
  expect(usdRange(0, 0)).toBe("US$ 0");
  expect(usdRange(999.7, 999.8)).toBe("US$ 1 mil");
});
