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
