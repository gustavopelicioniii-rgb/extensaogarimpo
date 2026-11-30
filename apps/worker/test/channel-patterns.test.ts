import { expect, it } from "vitest";
import { detectChannelPattern, hasRecurringTopic, patternEvidence, patternQuery } from "../src/jobs/channel-patterns";
import { pilotQueries } from "../src/jobs/discovery-pilot";

it("reutiliza a embalagem do canal de referência na busca", () => {
  expect(detectChannelPattern("Documentário em animação 2D")).toBe("animation");
  expect(patternQuery("Civilizações antigas", "documentary", "pt")).toBe("Civilizações antigas documentário");
  const rows = pilotQueries("2026-11-30", [{
    language: "en", title: "The rise of ancient empires", channelId: "sample", topic: null, format: "Animated documentary",
  }]);
  expect(rows.find(row => row.seedId === "sample")).toMatchObject({ pattern: "animation", query: expect.stringContaining("animated explainer") });
});

it("exige recorrência e distingue formato de assunto", () => {
  const titles = ["How Britain was built: animated history", "The rise and fall of Rome", "National borders explained"];
  const videos = titles.map((title, i) => ({ id: String(i), title, tags: i === 1 ? ["map animation"] : [] }));
  expect(patternEvidence("animation", "Animated history", videos).matched).toHaveLength(2);
  expect(patternEvidence("animation", "Animated history", videos.slice(1)).recurring).toBe(false);
  expect(hasRecurringTopic("engineering megaprojects documentary", ["Top 10 vacation destinations", "The world's most famous museums"])).toBe(false);
  expect(hasRecurringTopic("engineering megaprojects documentary", ["The tunnel under the Alps", "America's highest bridge"])).toBe(true);
});
