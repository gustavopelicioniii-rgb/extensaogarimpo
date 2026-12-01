import { DEFAULT_RULES } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import type { DiscoverContext } from "../src/jobs/discover";
import { ageWords, expandLookalike, parseLookalikeExpand, plainReason, suggestQueries } from "../src/jobs/lookalike";
import { refreshChannels } from "../src/jobs/refresh";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeState, type FakeVideo } from "./fake-youtube";

const D = 86_400_000;
const T0 = new Date("2026-12-01T12:00:00Z");
const iso = (ms: number) => new Date(T0.getTime() - ms).toISOString();
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const vid = (title: string, daysAgo: number, views: number): FakeVideo => ({ id: `w${String(++seq).padStart(10, "0")}`, title, publishedAt: iso(daysAgo * D), duration: "PT14M", views, audioLanguage: "en" });
const ch = (key: string, ageDays: number, videos: FakeVideo[]): FakeChannel => ({ id: id(key), title: `Canal ${key.toUpperCase()}`, subs: 5_000, views: 1_000_000, createdAt: iso(ageDays * D), videos });

describe("Achar parecidos no YouTube: termos de assunto e motivos", () => {
  let db: Db;
  let state: FakeState;
  let fake: ReturnType<typeof fakeYouTube>;
  const logs: string[] = [];
  const context = async (): Promise<DiscoverContext> => {
    const quota = new QuotaManager(db, { ...DEFAULT_RULES }, () => T0);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    return { db, yt, quota, rules: { ...DEFAULT_RULES }, clock: () => T0, log: (m: string) => logs.push(m) };
  };

  beforeEach(async () => {
    logs.length = 0;
    db = await openMemoryDb();
    await migrate(db);
    state = {
      channels: [
        // Canal escolhido: o vídeo que mais estourou tem um título longo, em forma de isca.
        ch("s", 300, [vid("The Dark Truth Behind the Mayflower's 1620 Voyage", 20, 900_000), vid("A calm night on the ocean", 30, 20_000), vid("Ancient ships explained", 40, 25_000)]),
        // Novo e com dois vídeos fortes: deve entrar.
        ch("a", 60, [vid("Mayflower Voyage hidden diary", 10, 80_000), vid("Mayflower 1620 crossing", 12, 70_000)]),
        // Antigo demais: fica de fora com a idade em palavras.
        ch("o", 3_000, [vid("Mayflower Voyage full documentary", 8, 300_000), vid("Mayflower pilgrims", 9, 200_000)]),
      ],
    };
    fake = fakeYouTube(state);
    await refreshChannels(await context(), [id("s")]);
  });
  afterEach(async () => db.close());

  it("sugere um termo curto de assunto em vez do título inteiro", async () => {
    const [first] = await suggestQueries(db, [id("s")], 3);
    expect(first?.query).toBe("Mayflower 1620 Voyage");
  });

  it("acha o canal novo, tenta um termo mais amplo quando vem pouco e explica cada recusa", async () => {
    const req = parseLookalikeExpand({ ids: [id("s")], searches: 1, related: false, maxAgeDays: 180, minViews: 50_000, days: 90, minVideos: 2 });
    const r = await expandLookalike(await context(), req);
    expect(r.added).toContain(id("a"));
    expect(r.added).not.toContain(id("o"));
    expect(logs.some((l) => l.includes('tentando o termo mais amplo "Mayflower 1620"'))).toBe(true);
    expect(fake.calls.search).toBe(2);
    expect(r.rejections).toContainEqual({ title: "Canal O", reason: "criado há 8 anos; o limite é 6 meses" });
    // Aparecem no andamento logo depois de cada termo, para a tela mostrar em tempo real.
    const added = logs.findIndex((l) => l.startsWith(`Novo na base · Canal A · 5.000 inscritos · ${id("a")}`));
    const rejected = logs.findIndex((l) => l === "Fora dos filtros · Canal O: criado há 8 anos; o limite é 6 meses");
    expect(added).toBeGreaterThan(-1);
    expect(rejected).toBeGreaterThan(-1);
    expect(logs.filter((l) => l.startsWith("Fora dos filtros · Canal O")).length).toBe(1);
  });

  it("uma falha num termo é registrada e a busca segue sem derrubar a tarefa", async () => {
    state.fail = { search: [500, "backendError"] };
    const req = parseLookalikeExpand({ ids: [id("s")], queries: ["Mayflower Voyage", "Pilgrims 1620"], related: false, maxAgeDays: 180, minViews: 50_000, days: 90, minVideos: 2 });
    const r = await expandLookalike(await context(), req);
    expect(r.failures).toBe(2);
    expect(r.added).toEqual([]);
    expect(logs.filter((l) => l.startsWith('Falha na busca "')).length).toBe(2);
  });

  it("escreve os motivos em linguagem simples", () => {
    const req = { minViews: 50_000, days: 90 };
    expect(plainReason("canal com 201 dias, fora da faixa de 0 a 180 dias", req)).toBe("criado há 201 dias; o limite é 180 dias");
    expect(plainReason("0 de 2 vídeos atingiram o mínimo", req)).toBe("nenhum vídeo dos últimos 90 dias com 50.000 views ou mais; o mínimo é 2");
    expect(plainReason("1 de 2 vídeos em inglês atingiram o mínimo", req)).toBe("só 1 vídeo em inglês dos últimos 90 dias com 50.000 views ou mais; o mínimo é 2");
    expect(plainReason("outro motivo", req)).toBe("outro motivo");
    expect([ageWords(1), ageWords(45), ageWords(200), ageWords(400), ageWords(3464)]).toEqual(["1 dia", "45 dias", "6 meses", "1 ano", "9 anos"]);
  });
});
