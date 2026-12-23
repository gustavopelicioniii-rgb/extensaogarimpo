import { describe, expect, it } from "vitest";
import { blockedNicheReason } from "../src";

const both = ["react", "music"] as const;
const vids = (titles: string[], category: string | null = "27") => titles.map((title) => ({ title, category_id: category }));

describe("nichos recusados pela caça (react e música)", () => {
  it("recusa pelo nome do canal em vários idiomas", () => {
    expect(blockedNicheReason({ channelTitle: "Reaction Kamen", videos: [] }, both)).toMatch(/react/);
    expect(blockedNicheReason({ channelTitle: "João Reage", videos: [] }, both)).toMatch(/react/);
    expect(blockedNicheReason({ channelTitle: "Setsukin Jazz", videos: [] }, both)).toMatch(/música/);
    expect(blockedNicheReason({ channelTitle: "Лучшая Музыка", videos: [] }, both)).toMatch(/música/);
    expect(blockedNicheReason({ channelTitle: "Lofi Girl", videos: [] }, both)).toMatch(/música/);
  });

  it("recusa pela categoria Música ou pelos títulos", () => {
    expect(blockedNicheReason({ channelTitle: "Setsukin", videos: vids(["a", "b", "c", "d"], "10") }, both)).toMatch(/categoria/);
    expect(blockedNicheReason({ channelTitle: "Kamen", videos: vids(["REACT: novo clipe", "Reagindo ao trailer", "React ao jogo", "Vlog"]) }, both)).toMatch(/react/);
    expect(blockedNicheReason({ channelTitle: "Kamen", videos: vids(["Artist - Song (Official Audio)", "Lyrics video", "ft. MC", "x"]) }, both)).toMatch(/música/);
  });

  it("aceita canais de história, animação e ciência", () => {
    const docs = vids(["Chernobyl: inside the reactor", "The chain reaction that ended Rome", "A queda de Roma", "Stickman history of Egypt"]);
    expect(blockedNicheReason({ channelTitle: "História Animada 2D", videos: docs }, both)).toBeNull();
    expect(blockedNicheReason({ channelTitle: "Пыль Веков", videos: vids(["Тайны истории", "Древний Египет", "Рим"]) }, both)).toBeNull();
  });

  it("só aplica os nichos pedidos", () => {
    expect(blockedNicheReason({ channelTitle: "Setsukin Jazz", videos: [] }, ["react"])).toBeNull();
  });
});

describe("nicho recusado: filmes e minidramas completos", () => {
  const all = ["react", "music", "movies"] as const;
  it("recusa pelo nome do canal, mas não confunde Cinematics nem história", () => {
    expect(blockedNicheReason({ channelTitle: "Cinema de Ação Total", videos: [] }, all)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Películas De Madrugada", videos: [] }, all)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Бесконечное кино", videos: [] }, all)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Akhyan Cinematics", videos: [] }, all)).toBeNull();
    expect(blockedNicheReason({ channelTitle: "História Animada 2D", videos: vids(["A queda de Roma", "Egito antigo"]) }, all)).toBeNull();
  });

  it("recusa pelos títulos de filme e episódio completo", () => {
    expect(blockedNicheReason({ channelTitle: "Lumin", videos: vids(["【Full Movie】Her Stepmother", "【Full Movie】He Took the Blame", "x"]) }, all)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Roam", videos: vids(["【ENG DUB】 She Was Chosen", "【ENG DUB】 Three Spirits", "【ENG DUB】 A Poor Fisherman"]) }, all)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Plus", videos: vids(["Pânico | Filme Completo Dublado", "Cypher | Filme Completo Dublado", "a"]) }, all)).toMatch(/filmes/);
  });

  it("não recusa documentário que cita filme", () => {
    expect(blockedNicheReason({ channelTitle: "Doc", videos: vids(["How the movie was made", "Documentário completo sobre Roma", "O filme que mudou a história"]) }, all)).toBeNull();
  });
});

describe("emissoras e notícias", () => {
  const vids = (n: number, category: string | null = null) => Array.from({ length: n }, (_, i) => ({ title: `Vídeo ${i}`, category_id: category }));
  it("recusa emissoras e grandes veículos pelo nome", () => {
    for (const name of ["CazéTV", "ge tv", "g1", "CNN", "CNN Brasil", "HISTORY", "The Daily Show", "SWR Aktuell", "Rede Globo", "Jovem Pan News", "SBT", "Record TV"])
      expect(blockedNicheReason({ channelTitle: name, videos: vids(3) }, ["tv"]), name).toMatch(/emissora/);
  });
  it("reconhece a emissora com sufixo numerado (CNN-News18)", () => {
    for (const name of ["CNN-News18", "News18", "News18 Brasil"]) expect(blockedNicheReason({ channelTitle: name, videos: [] }, ["tv"]), name).toMatch(/emissora/);
    expect(blockedNicheReason({ channelTitle: "Discovery 18", videos: vids(3) }, ["tv"])).toBeNull();
  });
  it("recusa canais de notícias pela categoria com nome de notícia ou tamanho de veículo", () => {
    expect(blockedNicheReason({ channelTitle: "A2Z News", videos: vids(10, "25") }, ["tv"])).toMatch(/notícias/);
    expect(blockedNicheReason({ channelTitle: "Aaj Ki Report", videos: vids(10, "25") }, ["tv"])).toMatch(/notícias/);
    expect(blockedNicheReason({ channelTitle: "Grande Portal", subs: 3_000_000, videos: vids(10, "25") }, ["tv"])).toMatch(/notícias/);
  });
  it("deixa passar canais comuns com TV no nome e documentários na categoria Notícias", () => {
    for (const name of ["Mini Mello TV", "Vida Animal TV", "Chintu Pintu TV", "GTA6 daily news", "Bandeiras do Mundo", "History in Minutes"])
      expect(blockedNicheReason({ channelTitle: name, videos: vids(3) }, ["tv"]), name).toBeNull();
    expect(blockedNicheReason({ channelTitle: "Советские Хроники", subs: 28_000, videos: vids(10, "25") }, ["tv"])).toBeNull();
    expect(blockedNicheReason({ channelTitle: "World View - Reportage", subs: 60_000, videos: vids(10, "25") }, ["tv"])).toBeNull();
    expect(blockedNicheReason({ channelTitle: "CNN", videos: vids(3) }, ["music"])).toBeNull();
  });

  it("recusa novelas e dramas narrados, sem pegar documentário nem true crime", () => {
    const d = ["drama"] as const;
    const tv = (titles: string[]) => titles.map((title) => ({ title, category_id: "27" }));
    expect(blockedNicheReason({ channelTitle: "WILL NOVELAS PREMIUM OFICIAL", videos: [] }, d)).toMatch(/novelas/);
    expect(blockedNicheReason({ channelTitle: "Vozes do Destino", videos: tv(["Ela Riu do Ex-Namorado Pedreiro… Sem Saber Que Ele Era o Dono", "Bilionário Foi Humilhado na Loja… Sem Saber Que Ele", "Ela Acolheu um Estranho… Sem Saber Que Ele"]) }, d)).toMatch(/novelas/);
    expect(blockedNicheReason({ channelTitle: "Lágrimas y Verdades", videos: tv(["Sin saber que era heredera", "Me susurró al oído", "Mi nuera me echó de casa", "Vlog"]) }, d)).toMatch(/novelas/);
    expect(blockedNicheReason({ channelTitle: "Casos Reais", videos: tv(["O crime de Suzane von Richthofen", "Caso Isabella Nardoni", "O assassino do tarot"]) }, d)).toBeNull();
    expect(blockedNicheReason({ channelTitle: "História Animada 2D", videos: tv(["A queda de Roma", "Egito antigo"]) }, d)).toBeNull();
    expect(blockedNicheReason({ channelTitle: "Vozes do Destino", videos: [] }, ["react", "music"])).toBeNull();
  });

  it("pega dramas de sogra e marido em russo e italiano, sem pegar true crime de família nem documentário de fábrica", () => {
    const d = ["drama"] as const;
    const tv = (titles: string[]) => titles.map((title) => ({ title, category_id: "24" }));
    expect(blockedNicheReason({ channelTitle: "Свекровь решила", videos: tv(["«Твои накопления - на квартиру моей матери!» - заявил муж", "Золовка оформила кредит на моё имя", "Муж выгнал нас в метель"]) }, d)).toMatch(/novelas/);
    expect(blockedNicheReason({ channelTitle: "Radio Bontà", videos: tv(["Mia nuora ha sposato mio figlio solo per la casa", "Mio figlio mi esclude dalle nozze", "Mia nuora mi ha umiliata davanti a tutti", "Mio marito mi ha lasciata con sua madre", "Il pranzo di Natale"]) }, d)).toMatch(/novelas/);
    expect(blockedNicheReason({ channelTitle: "Voces Ausentes Podcast", videos: tv(["Mi hija desapareció saliendo de la escuela", "Mi hijo nunca volvió a casa", "Mi hija y el caso sin resolver"]) }, d)).toBeNull();
    expect(blockedNicheReason({ channelTitle: "Linha de Produção", videos: tv(["A indústria milionária do porco", "Por dentro da fábrica bilionária", "A empresa milionária do café"]) }, d)).toBeNull();
  });

  it("pega canais de filmes completos dublados pelo nome e pelos títulos", () => {
    const m = ["movies"] as const;
    const v = (titles: string[]) => titles.map((title) => ({ title }));
    expect(blockedNicheReason({ channelTitle: "Cinéxito", videos: v(["La chica confió en su profesor / pelicula completa en español", "Un hombre queda varado", "Él quería una familia"]) }, m)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Мир Комедий", videos: v(["НОВАЯ КОМЕДИЯ 2026! Довезу всех", "УБОЙНАЯ КОМЕДИЯ! ФИЛЬМ 2026", "Смотреть фильм онлайн бесплатно"]) }, m)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "Cinematic History", videos: v(["A queda de Roma", "A batalha de Waterloo (1815)"]) }, m)).toBeNull();
    expect(blockedNicheReason({ channelTitle: "DRACO - Filmes de Ação", videos: v(["Icarus | Descobriram quem ele era", "Iron Invader | Um satélite caiu"]) }, m)).toMatch(/filmes/);
    expect(blockedNicheReason({ channelTitle: "MintMovie", videos: v(["Cinderella Tries to Kiss the Dominant CEO", "Her CEO Husband Woos Her", "Gangsters on the street"]) }, m)).toMatch(/filmes/);
  });
});
