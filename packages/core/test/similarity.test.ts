import { describe, expect, it } from "vitest";
import { buildIdf, centroid, cosine, estimateCostUsd, rankSimilar, tfidfVector, tokenize } from "../src";

describe("tokenize", () => {
  it("tira acentos, caixa, números soltos, palavras curtas e stopwords", () => {
    expect(tokenize("O FANTASMA da Estrada — 7 histórias REAIS que você não sabia (2024)")).toEqual([
      "fantasma",
      "estrada",
      "historias",
      "reais",
      "sabia",
    ]);
  });
});

describe("TF-IDF e similaridade", () => {
  const docs = {
    terrorA: tokenize("casa assombrada fantasma cemitério lenda urbana fantasma assombração"),
    terrorB: tokenize("fantasma cemitério assombrado lenda casa abandonada"),
    culinaria: tokenize("bolo chocolate receita fácil pão caseiro receita"),
  };
  const idf = buildIdf(Object.values(docs));
  const vec = Object.fromEntries(Object.entries(docs).map(([k, t]) => [k, tfidfVector(t, idf)]));

  it("vetor normalizado: cosseno consigo mesmo = 1, sem termos em comum = 0", () => {
    expect(cosine(vec.terrorA!, vec.terrorA!)).toBeCloseTo(1, 6);
    expect(cosine(vec.terrorA!, vec.culinaria!)).toBe(0);
  });

  it("ranqueia o canal do mesmo nicho primeiro e explica pelos termos", () => {
    const hits = rankSimilar(vec.terrorA!, new Map(Object.entries(vec)), new Set(["terrorA"]), 5);
    expect(hits.map((h) => h.id)).toEqual(["terrorB"]);
    expect(hits[0]!.sharedTerms).toContain("fantasma");
  });

  it("centroide de vários canais", () => {
    const c = centroid([vec.terrorA!, vec.culinaria!]);
    expect(cosine(c, vec.terrorB!)).toBeGreaterThan(0);
    expect(cosine(c, vec.culinaria!)).toBeGreaterThan(0);
  });
});

describe("estimateCostUsd", () => {
  it("usa a tabela de preços por milhão de tokens", () => {
    expect(estimateCostUsd("claude-opus-5-5", 1_000_000, 100_000)).toBeCloseTo(4 + 2, 6);
    expect(estimateCostUsd("claude-haiku-5-5", 2_000_000, 0)).toBeCloseTo(0.2, 6);
    expect(estimateCostUsd("modelo-desconhecido", 10, 10)).toBeNull();
  });
});
