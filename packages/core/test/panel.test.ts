import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, nichePhase, rarityOf, topScore } from "../src";

const rules = { ...DEFAULT_RULES };
const NOW = new Date("2026-11-10T12:00:00Z");
const D = 86_400_000;

describe("rarityOf", () => {
  it.each([
    [40, 5_000, "lendario"],
    [40, null, "lendario"], // inscritos ocultos contam como canal pequeno
    [40, 2_000_000, "raro"], // canal grande nunca passa de Raro
    [20, 50_000, "epico"],
    [6, 50_000, "raro"],
    [4.9, 50_000, null],
    [null, 50_000, null],
  ])("outlier %s, inscritos %s → %s", (outlier, subs, expected) => {
    expect(rarityOf(outlier, subs, rules)).toBe(expected);
  });
});

describe("topScore", () => {
  it("meia-vida de 7 dias e bônus para canal pequeno", () => {
    expect(topScore(10, NOW, 5_000, NOW)).toBe(15);
    expect(topScore(10, new Date(NOW.getTime() - 7 * D), 50_000, NOW)).toBe(5);
    expect(topScore(10, NOW, 500_000, NOW)).toBe(6);
  });
});

describe("nichePhase", () => {
  it("poucos dados abaixo de 3 canais", () => {
    expect(nichePhase({ channels: 2, young: 2, hot: 2, outliers: [10, 10] }).phase).toBe("poucos_dados");
  });
  it("nascendo: poucos canais e muitos novos", () => {
    const a = nichePhase({ channels: 5, young: 3, hot: 1, outliers: [2, 3, 6, 1, 1] });
    expect(a).toMatchObject({ phase: "nascendo", youngShare: 0.6, hotShare: 0.2, medianOutlier: 2 });
    expect(a.score).toBeGreaterThan(50);
  });
  it("crescendo: canais novos e vídeos estourando", () => {
    expect(nichePhase({ channels: 20, young: 6, hot: 5, outliers: Array(20).fill(3) }).phase).toBe("crescendo");
  });
  it("lotado: muitos canais e quase nenhum novo", () => {
    const a = nichePhase({ channels: 40, young: 2, hot: 1, outliers: Array(40).fill(1.2) });
    expect(a.phase).toBe("lotado");
    expect(a.score).toBeLessThan(20);
  });
  it("estável no resto", () => {
    expect(nichePhase({ channels: 20, young: 2, hot: 2, outliers: Array(20).fill(2) }).phase).toBe("estavel");
  });
});
