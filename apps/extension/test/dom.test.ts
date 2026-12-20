// @vitest-environment happy-dom
import type { ExtVideo } from "@minerador/core";
import { beforeEach, describe, expect, it } from "vitest";
import { badgeContent, cardViewsFromDom, findCards } from "../src/content/dom";
import { applyFilters, DEFAULT_FILTERS, keepOpenCards, pageRows, sliderToValue, syncChildren, valueToSlider, type Row } from "../src/content/filters";
import { state } from "../src/content/state";

/**
 * Marcação parecida com a do YouTube (versões antiga e nova dos cartões). Serve para garantir
 * que a lógica não quebra; os seletores contra o YouTube real só se conferem no navegador.
 */
const FIXTURE = `
<ytd-rich-item-renderer>
  <a id="thumbnail" href="/watch?v=AAAAAAAAAAA"><yt-image><img src="x.jpg"></yt-image><span>12:34</span></a>
  <a id="video-title-link" href="/watch?v=AAAAAAAAAAA" title="7 casas assombradas">7 casas assombradas</a>
  <div id="metadata-line"><span>1,2 mi de visualizações</span><span>há 3 dias</span></div>
</ytd-rich-item-renderer>
<yt-lockup-view-model>
  <a class="yt-lockup-view-model__content-image" href="https://www.youtube.com/watch?v=BBBBBBBBBBB&pp=x"><yt-thumbnail-view-model></yt-thumbnail-view-model></a>
  <h3>Outro vídeo</h3>
  <div><span class="yt-content-metadata-view-model__metadata-text">845K views</span></div>
</yt-lockup-view-model>
<ytm-shorts-lockup-view-model>
  <a class="shortsLockupViewModelHostEndpoint" href="/shorts/CCCCCCCCCCC"><img></a>
</ytm-shorts-lockup-view-model>
<ytd-video-renderer>
  <a href="/watch?v=DDDDDDDDDDD">só texto, sem miniatura</a>
</ytd-video-renderer>
<div id="movie_player"><a href="/watch?v=EEEEEEEEEEE"><img></a></div>
<a href="/playlist?list=PL1"><img></a>`;

const video = (over: Partial<ExtVideo>): ExtVideo => ({
  videoId: "AAAAAAAAAAA",
  channelId: "UC" + "a".repeat(22),
  channelTitle: "Canal",
  title: "t",
  views: 50_000,
  publishedAt: null,
  durationSec: 600,
  isShort: false,
  outlier: null,
  vph: null,
  vphLifetime: 120,
  subs: 10_000,
  viewsPerSub: 5,
  tracked: false,
  rarity: null,
  channelMedian: null,
  tags: [],
  source: "api",
  ...over,
});

describe("cartões de vídeo no DOM", () => {
  beforeEach(() => {
    document.body.innerHTML = FIXTURE;
    state.data.clear();
  });

  it("acha um cartão por vídeo com miniatura e ignora player, playlist e links sem capa", () => {
    const cards = findCards(document);
    expect(cards.map((c) => [c.id, c.isShort, c.card.tagName.toLowerCase()])).toEqual([
      ["AAAAAAAAAAA", false, "ytd-rich-item-renderer"],
      ["BBBBBBBBBBB", false, "yt-lockup-view-model"],
      ["CCCCCCCCCCC", true, "ytm-shorts-lockup-view-model"],
    ]);
    expect(cards[0]!.anchor.id).toBe("thumbnail");
  });

  it("lê as views escritas no cartão (pt e en)", () => {
    const [a, b, c] = findCards(document);
    expect(cardViewsFromDom(a!.card)).toBe(1_200_000);
    expect(cardViewsFromDom(b!.card)).toBe(845_000);
    expect(cardViewsFromDom(c!.card)).toBeNull();
  });

  it("linhas da janela de filtros juntam servidor e texto da página", () => {
    state.data.set("BBBBBBBBBBB", video({ videoId: "BBBBBBBBBBB", title: "Do servidor", outlier: 12, tracked: true }));
    const rows = pageRows(findCards(document));
    expect(rows.map((r) => [r.id, r.title, r.views, r.outlier])).toEqual([
      ["AAAAAAAAAAA", "7 casas assombradas", 1_200_000, null],
      ["BBBBBBBBBBB", "Do servidor", 50_000, 12],
      ["CCCCCCCCCCC", "CCCCCCCCCCC", null, null],
    ]);
  });
});

describe("conteúdo do selo", () => {
  it("canal da base: outlier com faixa de cor", () => {
    const top = badgeContent(video({ outlier: 47.62, tracked: true, channelMedian: 1050, vph: 1000 }))!;
    expect(top).toMatchObject({ main: "47,6×", tier: "ox3" });
    expect(top.sub!.replace(/\s/g, " ")).toBe("1 mil/h"); // Intl usa espaço não separável
    expect(badgeContent(video({ outlier: 6, tracked: true }))!.tier).toBe("ox2");
    expect(badgeContent(video({ outlier: 2.5, tracked: true }))!.tier).toBe("ox1");
    expect(badgeContent(video({ outlier: 0.8, tracked: true }))!.tier).toBe("ox0");
    expect(badgeContent(video({ outlier: 2107.9, tracked: true }))!.tier).toBe("ox5");
  });
  it("canal de fora: views ÷ inscritos, com dica para medir", () => {
    const b = badgeContent(video({ viewsPerSub: 5 }))!;
    expect(b).toMatchObject({ main: "5,0× insc.", tier: "vps" });
    expect(b.title).toMatch(/meça para ver o outlier/);
  });
  it("sem dados suficientes: sem selo", () => {
    expect(badgeContent(video({ viewsPerSub: null, outlier: null }))).toBeNull();
  });
});

describe("janela de filtros: regras", () => {
  const now = new Date("2026-11-10T12:00:00Z");
  const row = (over: Partial<Row>): Row => ({
    id: "x",
    order: 0,
    title: "t",
    channel: "c",
    isShort: false,
    durationSec: 600,
    vph: 10,
    tracked: false,
    views: 1000,
    publishedAt: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
    subs: 1000,
    outlier: null,
    viewsPerSub: null,
    ...over,
  });
  const rows = [
    row({ id: "a", order: 0, views: 500, subs: 200_000, outlier: 3, vph: 50 }),
    row({ id: "b", order: 1, views: 90_000, subs: 8_000, viewsPerSub: 11.25, vph: 900, publishedAt: new Date(now.getTime() - 20 * 86_400_000).toISOString() }),
    row({ id: "c", order: 2, views: 40_000, subs: 4_000, outlier: 12, vph: 300, isShort: true }),
    row({ id: "d", order: 3, views: null, subs: null, publishedAt: null }),
  ];
  const ids = (r: Row[]) => r.map((x) => x.id);

  it("ordenações: outlier (base antes de views÷insc.), YouTube, views/h, mais novos", () => {
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS }, false, now))).toEqual(["c", "a", "b", "d"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, sort: "youtube" }, false, now))).toEqual(["a", "b", "c", "d"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, sort: "vph" }, false, now))).toEqual(["b", "c", "a", "d"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, sort: "recent" }, false, now))[3]).toBe("d");
  });

  it("filtros: faixas, publicado, Shorts e canal pequeno que estourou", () => {
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, subsMax: 10_000 }, false, now))).toEqual(["c", "b", "d"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, viewsMin: 10_000 }, false, now))).toEqual(["c", "b"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, published: "7d" }, false, now))).toEqual(["c", "a"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS }, true, now))).toEqual(["a", "b", "d"]);
    expect(ids(applyFilters(rows, { ...DEFAULT_FILTERS, onlySmallHits: true }, false, now))).toEqual(["c", "b"]);
  });

  it("combina palavras do título e do canal sem distinguir acentos ou caixa", () => {
    const videos = [
      { ...rows[0]!, title: "Mistérios de Berlim", channel: "História Urbana" },
      { ...rows[1]!, title: "История Москвы", channel: "Архив" },
    ];
    expect(ids(applyFilters(videos, { ...DEFAULT_FILTERS, query: "MISTERIOS urbana" }, false, now))).toEqual(["a"]);
    expect(ids(applyFilters(videos, { ...DEFAULT_FILTERS, query: "МОСКВЫ архив" }, false, now))).toEqual(["b"]);
  });

  it("controle deslizante em escala log com teto = sem limite", () => {
    expect(sliderToValue(0, 5_000_000)).toBe(0);
    expect(sliderToValue(1000, 5_000_000)).toBe(Infinity);
    expect(valueToSlider(Infinity, 5_000_000)).toBe(1000);
    const mid = sliderToValue(500, 5_000_000);
    expect(mid).toBeGreaterThan(1_000);
    expect(mid).toBeLessThan(5_000);
    expect(Math.abs(valueToSlider(mid, 5_000_000) - 500)).toBeLessThanOrEqual(5);
  });
});

describe("grade dos filtros", () => {
  it("mantém o cartão que está salvando mesmo se o vídeo sair da lista", () => {
    document.body.innerHTML = '<div id="g"><article id="a"><div class="grm-card-save"></div></article><article id="b"><div class="grm-card-save"><input></div></article></div>';
    const novo = document.createElement("article");
    expect(keepOpenCards(document.querySelector("#g")!, [novo]).map((n) => n.id)).toEqual(["", "b"]);
    expect(keepOpenCards(document.querySelector("#g")!, []).map((n) => n.id)).toEqual(["b"]);
  });

  it("atualiza a lista sem tirar o foco nem recriar o cartão em uso", () => {
    document.body.innerHTML = '<div id="g"></div>';
    const grid = document.querySelector("#g")!;
    const node = () => { const el = document.createElement("article"); el.append(document.createElement("input")); return el; };
    const [a, b, c] = [node(), node(), node()];
    syncChildren(grid, [a, b]);
    const input = b.querySelector("input")!;
    input.value = "Guerra";
    input.focus();
    syncChildren(grid, [c, b, a]);
    expect([...grid.children]).toEqual([c, b, a]);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Guerra");
    syncChildren(grid, [b]);
    expect([...grid.children]).toEqual([b]);
  });
});
