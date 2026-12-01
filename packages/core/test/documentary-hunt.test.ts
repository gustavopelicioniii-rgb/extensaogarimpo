import { describe, expect, it } from "vitest";
import { DOCUMENTARY_THEMES, HUNT_LANGUAGES, huntQueries } from "../src";

describe("caça diária de documentários", () => {
  it("tem os mesmos 15 temas em cada um dos seis idiomas", () => {
    expect(HUNT_LANGUAGES).toEqual(["en", "pt", "es", "de", "ru", "it"]);
    for (const language of HUNT_LANGUAGES) expect(DOCUMENTARY_THEMES[language]).toHaveLength(15);
  });

  it("alterna os idiomas e muda o tema de um dia para o outro", () => {
    const a = huntQueries("2026-12-01", [], 12);
    expect(a.map((q) => q.language)).toEqual(["en", "pt", "es", "de", "ru", "it", "en", "pt", "es", "de", "ru", "it"]);
    const b = huntQueries("2026-12-02", [], 6);
    expect(b[0]!.query).not.toBe(a[0]!.query);
    // O mesmo assunto, traduzido, no mesmo dia.
    expect(a[0]!.topic).toBe(a[1]!.topic);
  });

  it("intercala termos tirados de vídeos de documentário da base, sem repetir", () => {
    const seeds = [
      { channelId: "UCa", title: "The Dark Truth Behind the Mayflower's 1620 Voyage", language: "en" as const },
      { channelId: "UCb", title: "The Dark Truth Behind the Mayflower's 1620 Voyage", language: "en" as const },
      { channelId: "UCc", title: "A verdadeira história do Titanic", language: "pt" as const },
    ];
    const plan = huntQueries("2026-12-01", seeds, 30);
    const fromSeeds = plan.filter((q) => q.seedId);
    expect(fromSeeds.map((q) => q.query)).toEqual(["Mayflower 1620 Voyage documentary", "verdadeira história Titanic documentário"]);
    expect(new Set(plan.map((q) => q.query.toLowerCase())).size).toBe(plan.length);
  });

  it("dá até 90 buscas por dia sem repetir termos", () => {
    const plan = huntQueries("2026-12-01", [], 200);
    expect(plan).toHaveLength(90);
    expect(new Set(plan.map((q) => q.query)).size).toBe(90);
  });
});
