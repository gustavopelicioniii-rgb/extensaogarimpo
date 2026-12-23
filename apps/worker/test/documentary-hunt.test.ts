import { DEFAULT_RULES, huntQueries, type Rules } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import type { DiscoverContext } from "../src/jobs/discover";
import { HUNT_SOURCE, huntDocumentaries } from "../src/jobs/documentary-hunt";
import { upsertNiche } from "../src/db/discovery-repo";
import { refreshChannels } from "../src/jobs/refresh";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { FreeSearchThrottled, parseSearchOutput, searchUrl } from "../src/youtube/ytdlp-search";
import { fakeYouTube, type FakeChannel, type FakeState, type FakeVideo } from "./fake-youtube";

const D = 86_400_000;
// 07h em Brasília = 02h no Pacífico do mesmo dia: o dia da cota é 2026-12-01.
const T0 = new Date("2026-12-01T10:00:00Z");
const iso = (ms: number) => new Date(T0.getTime() - ms).toISOString();
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const vid = (title: string, daysAgo: number, views: number): FakeVideo => ({ id: `h${String(++seq).padStart(10, "0")}`, title, publishedAt: iso(daysAgo * D), duration: "PT25M", views, audioLanguage: "en" });
const ch = (key: string, ageDays: number, videos: FakeVideo[]): FakeChannel => ({ id: id(key), title: `Docs ${key.toUpperCase()}`, subs: 12_000, views: 2_000_000, createdAt: iso(ageDays * D), videos });

describe("caça diária de documentários", () => {
  let db: Db;
  let state: FakeState;
  let fake: ReturnType<typeof fakeYouTube>;
  const logs: string[] = [];
  const first = huntQueries("2026-12-01", [], 1)[0]!;
  const context = async (rules: Partial<Rules> = {}): Promise<DiscoverContext> => {
    const r = { ...DEFAULT_RULES, ...rules };
    const quota = new QuotaManager(db, r, () => T0);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    return { db, yt, quota, rules: r, clock: () => T0, log: (m: string) => logs.push(m) };
  };

  beforeEach(async () => {
    logs.length = 0;
    db = await openMemoryDb();
    await migrate(db);
    state = {
      channels: [
        // Novo e com dois vídeos fortes sobre o primeiro tema do dia (em inglês): entra.
        ch("a", 200, [vid(`${first.query} part 1`, 10, 90_000), vid(`${first.query} part 2`, 20, 60_000), vid("Behind the scenes", 30, 1_000)]),
        // Antigo demais: fica de fora.
        ch("o", 5_000, [vid(`${first.query} full`, 8, 400_000), vid(`${first.query} remastered`, 9, 300_000)]),
      ],
    };
    fake = fakeYouTube(state);
  });
  afterEach(async () => db.close());

  it("busca em inglês primeiro, coloca o canal novo na base e recusa o antigo", async () => {
    expect(first.language).toBe("en");
    const r = await huntDocumentaries(await context(), { maxSearches: 1, classify: false });
    expect(r.searches).toBe(1);
    expect(r.added).toEqual([id("a")]);
    expect(r.rejected).toBeGreaterThanOrEqual(1);
    expect(r.stoppedBy).toBe("limite pedido");
    expect(logs.some((l) => l.startsWith(`[1/1] Inglês · "${first.query}": `))).toBe(true);
    expect(logs).toContain("  + Docs A (12.000 inscritos)");
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from videos where channel_id = $1", [id("a")]);
    expect(rows[0]!.n).toBeGreaterThan(0);
  });

  it("recusa canais de música e de react mesmo passando nos filtros", async () => {
    state.channels.push(
      { ...ch("m", 150, [vid(`${first.query} lofi beats`, 5, 80_000), vid(`${first.query} playlist`, 6, 70_000)]), title: "Chill Music Vibes" },
      { ...ch("r", 150, [vid(`${first.query} REACT`, 5, 80_000), vid(`Reacting to ${first.query}`, 6, 70_000)]), title: "Kamen TV" },
    );
    const r = await huntDocumentaries(await context(), { maxSearches: 1, classify: false });
    expect(r.added).toEqual([id("a")]);
    const { rows } = await db.query<{ channel_id: string; reason: string }>(
      "select channel_id, reason from discovery_candidates where channel_id in ($1, $2) order by channel_id", [id("m"), id("r")]);
    expect(rows.map((x) => x.reason)).toEqual(["canal de música (nome do canal)", "canal de react (títulos dos vídeos)"]);
  });

  describe("memória de recusas", () => {
    const refuse = async (channel: string, language: string, reason: string, daysAgo: number) => {
      const { rows } = await db.query<{ id: number }>("insert into discovery_runs (kind, source, dry_run, started_at) values ('search', $1, false, $2) returning id",
        [`${HUNT_SOURCE} · ${language} · outro tema`, iso(daysAgo * D)]);
      await db.query("insert into discovery_candidates (run_id, channel_id, decision, reason) values ($1, $2, 'rejected', $3)", [rows[0]!.id, channel, reason]);
    };
    const hunt = async () => huntDocumentaries(await context(), { maxSearches: 1, classify: false });

    it("não reavalia nem gasta cota com quem foi recusado há pouco no mesmo idioma", async () => {
      await refuse(id("a"), "en", "0 de 2 vídeos atingiram o mínimo", 3);
      await refuse(id("o"), "en", "canal com 5000 dias, fora da faixa", 3);
      const r = await hunt();
      expect(r).toMatchObject({ added: [], rejected: 0, recentlyRejected: 2 });
      expect(fake.calls.playlistItems ?? 0).toBe(0);
    });

    it("reavalia depois de 7 dias ou quando a recusa foi em outro idioma", async () => {
      await refuse(id("a"), "en", "0 de 2 vídeos atingiram o mínimo", 8);
      await refuse(id("a"), "it", "idioma de áudio en diferente de it", 1);
      expect((await hunt()).added).toEqual([id("a")]);
    });

    it("a recusa por nicho vale para qualquer idioma", async () => {
      await refuse(id("a"), "it", "canal de música (nome do canal)", 1);
      expect(await hunt()).toMatchObject({ added: [], recentlyRejected: 1 });
    });
  });

  it("rodar de novo no mesmo dia continua do próximo termo", async () => {
    await huntDocumentaries(await context(), { maxSearches: 1, classify: false });
    const again = await huntDocumentaries(await context(), { maxSearches: 1, classify: false });
    expect(again.skippedDone).toBe(1);
    const { rows } = await db.query<{ source: string }>("select source from discovery_runs where source like $1 order by id", [`${HUNT_SOURCE} · %`]);
    expect(rows.map((r) => r.source.split(" · ")[1])).toEqual(["en", "pt"]);
  });

  it("termos buscados no dia anterior da cota não são pulados, mesmo há poucas horas", async () => {
    // T0 é 02:00 no Pacífico; 07:30 UTC ainda é o dia anterior por lá.
    await db.query("insert into discovery_runs (kind, source, dry_run, started_at) values ('search', $1, false, $2)",
      [`${HUNT_SOURCE} · ${first.language} · ${first.query}`, "2026-12-01T07:30:00Z"]);
    const r = await huntDocumentaries(await context(), { maxSearches: 1, classify: false });
    expect(r.skippedDone).toBe(0);
    expect(r.searches).toBe(1);
  });

  it("para na reserva da cota de buscas", async () => {
    const r = await huntDocumentaries(await context({ dailySearchQuota: 8, searchQuotaReserve: 0 }), { classify: false });
    expect(r.searches).toBe(3);
    expect(r.stoppedBy).toBe("cota de buscas");
  });

  it("sem buscas sobrando, gasta a cota geral lendo os destacados e atualizando os documentários da base", async () => {
    // Um canal de história já na base destaca um canal novo de documentário.
    state.channels.push(
      ch("d", 900, [vid("Rome rise and fall", 15, 30_000), vid("Carthage history", 25, 20_000)]),
      ch("b", 120, [vid("Byzantine empire explained", 12, 70_000), vid("Ottoman siege history", 14, 50_000)]),
    );
    state.sections = { [id("d")]: [id("b")] };
    state.channels.push(ch("z", 700, [vid("Cooking pasta at home", 5, 9_000), vid("Easy dessert", 7, 8_000)]));
    await refreshChannels(await context(), [id("d"), id("z")]);
    await db.query("update channels set last_refreshed_at = $1 where channel_id = $2", [new Date(T0.getTime() - 2 * D).toISOString(), id("z")]);
    const niche = await upsertNiche(db, "History documentaries");
    await db.query("update channels set niche_id = $1, last_refreshed_at = $2 where channel_id = $3", [niche, new Date(T0.getTime() - 2 * D).toISOString(), id("d")]);

    const r = await huntDocumentaries(await context({ dailySearchQuota: 5, searchQuotaReserve: 0 }), { classify: false });
    expect(r.searches).toBe(0);
    expect(r.relatedChecked).toBeGreaterThanOrEqual(1);
    expect(r.added).toContain(id("b"));
    expect(r.refreshed).toBeGreaterThanOrEqual(1);
    expect(logs.some((l) => l.startsWith("Destacados por 1 documentários:"))).toBe(true);
    // O resto da cota atualiza também canais que não são de documentário.
    const { rows } = await db.query<{ last_refreshed_at: string }>("select last_refreshed_at::text from channels where channel_id = $1", [id("z")]);
    expect(Date.parse(rows[0]!.last_refreshed_at)).toBe(T0.getTime());
  });

  it("a classificação respeita o limite de tempo e deixa o resto para a próxima execução", async () => {
    const ai = { db, rules: { ...DEFAULT_RULES }, llm: {} } as unknown as import("../src/jobs/classify").AiContext;
    const r = await huntDocumentaries(await context(), { maxSearches: 1, aiFactory: async () => ai, classifyBudgetMs: 0 });
    expect(r.added).toHaveLength(1);
    expect(r.classified).toBe(0);
    expect(logs.some((l) => l.startsWith("Tempo de classificação esgotado: 1 canais"))).toBe(true);
  });

  it("classifica os canais novos com a IA e segue sem ela quando não há IA", async () => {
    const r = await huntDocumentaries(await context(), { maxSearches: 1, aiFactory: async () => null });
    expect(r.added).toHaveLength(1);
    expect(r.classified).toBe(0);
    expect(logs).toContain("Classificação pulada: nenhuma IA configurada.");
  });

  it("depois da cota de buscas, segue pela busca grátis sem gastar busca da API", async () => {
    const asked: string[] = [];
    const freeSearch = async (q: string) => { asked.push(q); return state.channels.flatMap((c) => c.videos.map((v) => v.id)); };
    const r = await huntDocumentaries(await context(), { maxSearches: 0, freeSearch, maxFreeSearches: 1, sleep: async () => undefined, classify: false });
    expect(r.searches).toBe(0);
    expect(r.freeSearches).toBe(1);
    expect(r.searchCallsUsed).toBe(0);
    expect(r.added).toEqual([id("a")]);
    expect(r.freeStoppedBy).toBe("limite pedido");
    expect(asked).toEqual([first.query]);
    expect(logs.some((l) => l.startsWith(`[grátis 1/1] Inglês · "${first.query}": `))).toBe(true);
  });

  it("para a busca grátis quando o YouTube pede para ir mais devagar", async () => {
    let calls = 0;
    const freeSearch = async () => { calls++; throw new FreeSearchThrottled("HTTP Error 429: Too Many Requests"); };
    const r = await huntDocumentaries(await context(), { maxSearches: 0, freeSearch, sleep: async () => undefined, classify: false });
    expect(calls).toBe(1);
    expect(r.freeStoppedBy).toBe("YouTube pediu pausa");
    expect(r.added).toEqual([]);
  });

  it("lê os IDs de vídeo da saída do yt-dlp e monta a busca com filtro deste mês", () => {
    const out = JSON.stringify({ entries: [
      { id: "6pZbot3_GL8", ie_key: "Youtube" }, { id: "6pZbot3_GL8", ie_key: "Youtube" },
      { id: "UCxxxxxxxxxxxxxxxxxxxxxx", ie_key: "YoutubeTab" }, { id: "curto" },
    ] });
    expect(parseSearchOutput(out)).toEqual(["6pZbot3_GL8"]);
    expect(searchUrl("história antiga")).toBe("https://www.youtube.com/results?search_query=hist%C3%B3ria+antiga&sp=EgIIBA%3D%3D");
  });
});
