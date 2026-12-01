import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, evaluateCandidate, refreshIntervalFor, titleToQuery, titleToTopicQuery } from "../src";

const NOW = new Date("2026-11-10T12:00:00Z");
const D = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * D);
const rules = { ...DEFAULT_RULES };
const channel = (subs: number | null, ageDays: number, subsHidden = false) => ({ subs, subsHidden, createdAt: ago(ageDays) });
const long = (views: number | null) => ({ views, durationSec: 900 });

describe("evaluateCandidate", () => {
  it("aceita canal pequeno e novo com vídeo estourado, score = views/inscrito", () => {
    expect(evaluateCandidate(channel(2_000, 60), long(80_000), rules, NOW)).toEqual({ accept: true, reason: null, score: 40 });
  });

  it.each([
    ["inscritos demais", channel(2_000_000, 60), long(5_000_000), /inscritos/],
    ["canal velho", channel(3_000, 3_000), long(80_000), /dias/],
    ["poucas views", channel(100, 60), long(500), /views </],
    ["views/inscrito baixo", channel(90_000, 60), long(100_000), /views\/inscrito/],
    ["Short", channel(1_000, 60), { views: 200_000, durationSec: 40 }, /Short/],
  ])("rejeita: %s", (_label, ch, video, reason) => {
    const d = evaluateCandidate(ch, video, rules, NOW);
    expect(d.accept).toBe(false);
    expect(d.reason).toMatch(reason);
  });

  it("limites zerados desligam o filtro", () => {
    const open = { ...rules, discoverMaxSubs: 0, discoverMaxChannelAgeDays: 0 };
    expect(evaluateCandidate(channel(9_000_000, 5_000), long(20_000_000), open, NOW).accept).toBe(true);
  });

  it("inscritos ocultos: não aplica filtros de inscritos e o score vira as views", () => {
    const d = evaluateCandidate(channel(null, 60, true), long(30_000), rules, NOW);
    expect(d).toMatchObject({ accept: true, score: 30_000 });
  });

  it("sem vídeo (relacionados): só os filtros do canal", () => {
    expect(evaluateCandidate(channel(500, 30), null, rules, NOW).accept).toBe(true);
    expect(evaluateCandidate(channel(500, 3_000), null, rules, NOW).accept).toBe(false);
  });

  it("aceita Shorts quando a regra permite", () => {
    const d = evaluateCandidate(channel(1_000, 60), { views: 200_000, durationSec: 40 }, { ...rules, discoverIncludeShorts: 1 }, NOW);
    expect(d.accept).toBe(true);
  });
});

describe("titleToQuery", () => {
  it.each([
    ["😱 A CASA que NINGUÉM quis comprar | História Real #terror #shorts", "A CASA que NINGUÉM quis comprar História Real"],
    ["O Mistério do Lago (PARTE 2) — o final", "O Mistério do Lago o final"],
    ["“Não abra essa porta”: relatos de 3 vigias…", "Não abra essa porta relatos de 3 vigias"],
    ["um dois três quatro cinco seis sete oito nove dez", "um dois três quatro cinco seis sete oito"],
    ["🔥🔥🔥", ""],
  ])("%s", (title, expected) => expect(titleToQuery(title)).toBe(expected));
});

describe("titleToTopicQuery", () => {
  it.each([
    ["The Dark Truth Behind the Mayflower's 1620 Voyage", "Mayflower 1620 Voyage"],
    ["What Titanic’s Survivors Really Saw That Night", "Titanic Survivors"],
    ["The Hindenburg's Last Voyage Was Stranger Than Fiction", "Hindenburg Voyage Fiction"],
    ["The ENTIRE History of the Mossad in 10 Minutes", "History Mossad"],
    ["The Hindenburg's Last Voyage Was Stranger Than You Think 1937 | History Documentary", "Hindenburg Voyage 1937 History"],
    ["😱 A CASA que NINGUÉM quis comprar | História Real #terror", "CASA quis comprar História"],
    // Sobram menos de duas palavras de assunto: usa o começo do título.
    ["The Truth They Didn't Tell You", "The Truth They Didnt Tell"],
  ])("%s", (title, expected) => expect(titleToTopicQuery(title)).toBe(expected));
});

describe("refreshIntervalFor", () => {
  const recent = ago(2);
  it("quente: canal novo ou com outlier alto", () => {
    expect(refreshIntervalFor({ ageDays: 30, maxOutlier30d: 1, lastVideoAt: recent }, NOW, rules)).toEqual({ hours: 12, tier: "hot" });
    expect(refreshIntervalFor({ ageDays: 900, maxOutlier30d: 8, lastVideoAt: recent }, NOW, rules)).toEqual({ hours: 12, tier: "hot" });
  });
  it("normal", () => {
    expect(refreshIntervalFor({ ageDays: 900, maxOutlier30d: 2, lastVideoAt: recent }, NOW, rules)).toEqual({ hours: 24, tier: "normal" });
  });
  it("frio: parado há mais de 60 dias ou sem vídeos, mesmo sendo novo", () => {
    expect(refreshIntervalFor({ ageDays: 900, maxOutlier30d: null, lastVideoAt: ago(90) }, NOW, rules)).toEqual({ hours: 96, tier: "cold" });
    expect(refreshIntervalFor({ ageDays: 10, maxOutlier30d: null, lastVideoAt: null }, NOW, rules).tier).toBe("cold");
  });
});
