import { describe, expect, it } from "vitest";
import { ageLabel, AGES, channelMood, matchesLanguage, matchesText, QUICK_FILTERS, sortRows, weekRatio, withinAge } from "../src/nx/channel-list";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const row = (patch: Partial<Parameters<typeof channelMood>[0]> = {}) => ({
  status: "active",
  fresh: false,
  addedAt: "2026-11-01T10:00:00Z",
  hot: false,
  viewsGrowth7d: null as number | null,
  viewsGrowth30d: null as number | null,
  avgViews: null as number | null,
  subs: null as number | null,
  subsHidden: false,
  ageDays: null as number | null,
  isFaceless: null as boolean | null,
  title: "Canal",
  nicheName: null as string | null,
  subniche: null as string | null,
  language: null as string | null,
  ...patch,
});

describe("selo do canal", () => {
  it("segue a ordem encerrado → entrou agora → em alta → crescendo/em queda", () => {
    expect(channelMood(row({ status: "gone", hot: true }), NOW)?.label).toBe("Encerrado");
    expect(channelMood(row({ addedAt: "2026-12-13T08:00:00Z", hot: true }), NOW)?.label).toBe("Entrou agora");
    expect(channelMood(row({ fresh: true }), NOW)?.label).toBe("Entrou agora");
    expect(channelMood(row({ hot: true }), NOW)?.label).toBe("Em alta");
    // 30 mil na semana contra 7 mil de média semanal no mês.
    expect(channelMood(row({ viewsGrowth7d: 30_000, viewsGrowth30d: 30_000 }), NOW)?.label).toBe("Crescendo");
    expect(channelMood(row({ viewsGrowth7d: 1_000, viewsGrowth30d: 60_000 }), NOW)?.label).toBe("Em queda");
    expect(channelMood(row({ viewsGrowth7d: 7_000, viewsGrowth30d: 30_000 }), NOW)).toBeNull();
    expect(channelMood(row(), NOW)).toBeNull();
  });

  it("não compara semana e mês sem dado suficiente", () => {
    expect(weekRatio({ viewsGrowth7d: 100, viewsGrowth30d: 0 })).toBeNull();
    expect(weekRatio({ viewsGrowth7d: null, viewsGrowth30d: 100 })).toBeNull();
    expect(weekRatio({ viewsGrowth7d: 7, viewsGrowth30d: 30 })).toBeCloseTo(1);
  });
});

describe("tempo postando", () => {
  it("fala em dias, meses ou anos", () => {
    expect(ageLabel(null)).toBe("—");
    expect(ageLabel(1)).toBe("1 dia");
    expect(ageLabel(45)).toBe("45 dias");
    expect(ageLabel(75)).toBe("2 meses");
    expect(ageLabel(400)).toBe("1 ano");
    expect(ageLabel(1900)).toBe("5 anos");
  });
});

describe("filtros, ordem e criado há", () => {
  const rows = [
    row({ title: "Velho", ageDays: 900, avgViews: 80_000, subs: 10_000, addedAt: "2026-12-01T00:00:00Z", viewsGrowth7d: 5 }),
    row({ title: "Novo", ageDays: 20, avgViews: 2_000, subs: 50_000, addedAt: "2026-12-12T00:00:00Z", viewsGrowth7d: 50, isFaceless: true }),
    row({ title: "Médio", ageDays: 200, avgViews: null, subs: 300, addedAt: "2026-12-10T00:00:00Z", viewsGrowth7d: null, nicheName: "História" }),
  ];

  it("ordena por média, idade, views em 7 dias e entrada, com vazios no fim", () => {
    expect(sortRows(rows, "media").map((r) => r.title)).toEqual(["Velho", "Novo", "Médio"]);
    expect(sortRows(rows, "novos").map((r) => r.title)).toEqual(["Novo", "Médio", "Velho"]);
    expect(sortRows(rows, "views").map((r) => r.title)).toEqual(["Novo", "Velho", "Médio"]);
    expect(sortRows(rows, "entrou").map((r) => r.title)).toEqual(["Novo", "Médio", "Velho"]);
  });

  it("conta por faixa de criação", () => {
    expect(AGES.map((a) => rows.filter((r) => withinAge(r, a.id)).length)).toEqual([0, 1, 1, 2, 3]);
  });

  it("filtros rápidos usam os números da API", () => {
    const count = (id: string) => rows.filter((r) => QUICK_FILTERS.find((q) => q.id === id)!.test(r)).length;
    expect(count("todos")).toBe(3);
    expect(count("pequeno")).toBe(1);
    expect(count("50-mil")).toBe(1);
    expect(count("sem-rosto")).toBe(1);
  });

  it("busca sem acento por nome ou nicho", () => {
    expect(matchesText(rows[2]!, "historia")).toBe(true);
    expect(matchesText(rows[2]!, "medio")).toBe(true);
    expect(matchesText(rows[0]!, "historia")).toBe(false);
    expect(matchesText(rows[0]!, "  ")).toBe(true);
  });
});

describe("filtro de idioma", () => {
  it("qualquer, um idioma ou tudo menos português (inclusive desconhecido)", () => {
    const pt = row({ language: "pt" }), en = row({ language: "en" }), none = row();
    expect([pt, en, none].map((r) => matchesLanguage(r, ""))).toEqual([true, true, true]);
    expect([pt, en, none].map((r) => matchesLanguage(r, "en"))).toEqual([false, true, false]);
    expect([pt, en, none].map((r) => matchesLanguage(r, "nao-pt"))).toEqual([false, true, true]);
  });
});
