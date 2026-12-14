import { describe, expect, it } from "vitest";
import { activeSideItem, globalSearchTarget, locate, MAIN_SECTIONS, SECTIONS } from "../src/nx/sections";

const at = (hash: string) => {
  const [path, query = ""] = hash.split("?");
  return { path: path!, params: new URLSearchParams(query) };
};
const where = (hash: string) => {
  const hit = locate(at(hash));
  return hit ? `${hit.section.id}/${hit.tab.id}/${hit.view.label}` : null;
};

describe("mapa de navegação do redesign", () => {
  it("tem quatro seções na barra lateral e no máximo cinco abas por seção", () => {
    expect(MAIN_SECTIONS.map((s) => s.label)).toEqual(["Início", "Descobrir", "Minha base", "Criar"]);
    for (const s of SECTIONS) expect(s.tabs.length).toBeLessThanOrEqual(5);
  });

  it("toda rota que o painel conhece pertence a uma seção", () => {
    const routes = [
      "/", "/hoje", "/nicho", "/nicho/canais/longo", "/nicho/canais/curto", "/nicho/canais/tempo-real", "/nicho/canais/encerrados",
      "/nicho/decks", "/nicho/rastreador", "/nicho/parecidos", "/extensao", "/extensao/testador", "/extensao/recursos", "/ferramentas",
      "/oportunidades", "/cobertura", "/comparar-canais", "/referencias", "/biblioteca", "/acompanhar", "/configuracoes", "/analise",
      "/buscar", "/videos", "/canais", "/canal/UC123/parecidos", "/canal/UC123", "/salvos", "/favoritos", "/acharam", "/entraram",
      "/meus-outliers", "/sem-rosto", "/nichos", "/moldes", "/thumbs", "/transcricao", "/pastas", "/pastas/3", "/descoberta/historico",
      "/descoberta", "/regras", "/bloqueados", "/capas-parecidas", "/monetizacao",
    ];
    for (const r of routes) expect(where(r), r).not.toBeNull();
  });

  it("acende a visão certa dentro de cada aba", () => {
    expect(where("/descoberta")).toBe("descobrir/videos/Para você");
    expect(where("/descoberta?q=lofi")).toBe("descobrir/videos/Pesquisar");
    expect(where("/descoberta?aba=canais")).toBe("descobrir/canais/Pesquisar");
    expect(where("/descoberta?modo=canais")).toBe("descobrir/canais/Pesquisar");
    expect(where("/descoberta?aba=palavras-chave")).toBe("descobrir/nichos/Palavras-chave");
    expect(where("/descoberta?run=12")).toBe("base/historico/Buscas");
    expect(where("/sem-rosto")).toBe("descobrir/videos/Sem rosto");
    expect(where("/canal/UC1")).toBe("base/canais/Analisar canal");
    expect(where("/canal/UC1/parecidos")).toBe("descobrir/parecidos/Canais parecidos");
    expect(where("/capas-parecidas")).toBe("descobrir/parecidos/Capas parecidas");
    expect(where("/bloqueados")).toBe("base/historico/Bloqueados");
    expect(where("/acompanhar")).toBe("base/salvos/Pesquisas acompanhadas");
    expect(where("/pastas/7")).toBe("base/salvos/Pastas");
    expect(where("/extensao/testador")).toBe("criar/miniaturas/Testador");
  });
});

describe("menu lateral", () => {
  it("toda aba tem ícone e o atalho Novos hoje vence a aba Histórico", () => {
    for (const s of SECTIONS) for (const t of s.tabs) expect(t.icon, `${s.id}/${t.id}`).toBeTruthy();
    expect(activeSideItem(at("/entraram?days=1"))).toBe("pin:novos-hoje");
    expect(activeSideItem(at("/entraram"))).toBe("base/historico");
    expect(activeSideItem(at("/salvos"))).toBe("base/salvos");
    expect(activeSideItem(at("/nao-existe"))).toBeNull();
  });
});

describe("busca global", () => {
  it("abre o vídeo, o canal ou o tema", () => {
    expect(globalSearchTarget("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3")).toEqual({ path: "/transcricao", params: { video: "dQw4w9WgXcQ" } });
    expect(globalSearchTarget("https://youtu.be/dQw4w9WgXcQ")?.params.video).toBe("dQw4w9WgXcQ");
    expect(globalSearchTarget("youtube.com/shorts/abcdefghijk")?.path).toBe("/transcricao");
    expect(globalSearchTarget("https://www.youtube.com/@canal")?.path).toBe("/analise");
    expect(globalSearchTarget("@canal")?.path).toBe("/analise");
    expect(globalSearchTarget("UC1234567890123456789012")?.path).toBe("/analise");
    expect(globalSearchTarget("historia antiga")).toEqual({ path: "/descoberta", params: { aba: "videos", q: "historia antiga" } });
    expect(globalSearchTarget("videogames1")?.path).toBe("/descoberta");
    expect(globalSearchTarget("   ")).toBeNull();
  });
});
