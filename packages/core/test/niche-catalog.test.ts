import { describe, expect, it } from "vitest";
import { catalogNiche, NICHE_CATALOG } from "../src";

describe("catálogo de nichos-mãe", () => {
  it("mantém nomes do catálogo, sem diferença de maiúsculas", () => {
    for (const n of NICHE_CATALOG) expect(catalogNiche(n.toUpperCase())).toBe(n);
  });

  it("junta duplicados e agrupa nichos pequenos", () => {
    expect(catalogNiche("gta6")).toBe("Games");
    expect(catalogNiche("GTA 6")).toBe("Games");
    expect(catalogNiche("Louvores Gospel")).toBe("Música");
    expect(catalogNiche("90's Bollywood Songs")).toBe("Música");
    expect(catalogNiche("Gangster Music")).toBe("Música");
    expect(catalogNiche("Músicas Infantis")).toBe("Infantil");
    expect(catalogNiche("Histórias de guerra")).toBe("Guerras e militar");
    expect(catalogNiche("Histórias de civilizações antigas")).toBe("História e civilizações");
    expect(catalogNiche("creepypasta")).toBe("Histórias de terror");
    expect(catalogNiche("Reações")).toBe("React e entretenimento");
    expect(catalogNiche("Documentários de natureza")).toBe("Natureza e animais");
    expect(catalogNiche("Curiosidades")).toBe("Documentários e ciência");
  });

  it("usa o subnicho quando o nome não diz nada e cai em Outros por último", () => {
    expect(catalogNiche("Canal X", "Histórias de terror narradas")).toBe("Histórias de terror");
    expect(catalogNiche("Assunto sem pista")).toBe("Outros");
    expect(catalogNiche(null)).toBe("Outros");
  });
});
