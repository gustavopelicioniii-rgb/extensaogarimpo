import { DEFAULT_RULES } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { searchLanguage, YouTubeApiError, YouTubeClient } from "../src/youtube/client";
import { QuotaExceededError, QuotaManager, quotaDay, type QuotaLimits } from "../src/youtube/quota";
import { parseChannelRef, resolveChannelRefs } from "../src/youtube/resolve";
import { fakeYouTube, type FakeChannel } from "./fake-youtube";

const CH = "UC" + "a".repeat(22);
const NOW = new Date("2026-11-10T12:00:00Z");

describe("parseChannelRef", () => {
  it.each([
    [CH, { kind: "id", id: CH }],
    ["@Canal.Dark", { kind: "handle", handle: "@Canal.Dark" }],
    [`https://www.youtube.com/channel/${CH}`, { kind: "id", id: CH }],
    [`youtube.com/channel/${CH}/videos`, { kind: "id", id: CH }],
    ["https://youtube.com/@canal/videos", { kind: "handle", handle: "@canal" }],
    ["https://m.youtube.com/user/fulano", { kind: "username", username: "fulano" }],
    ["https://www.youtube.com/c/MeuCanal", { kind: "custom", name: "MeuCanal" }],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", { kind: "video", videoId: "dQw4w9WgXcQ" }],
    ["https://youtu.be/dQw4w9WgXcQ?si=x", { kind: "video", videoId: "dQw4w9WgXcQ" }],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", { kind: "video", videoId: "dQw4w9WgXcQ" }],
  ])("%s", (input, expected) => expect(parseChannelRef(input)).toEqual(expected));

  it.each(["", "canal sem arroba", "https://vimeo.com/123", "https://www.youtube.com/results?search_query=x"])(
    "rejeita %j",
    (input) => expect(parseChannelRef(input)).toBeNull(),
  );
});

describe("searchLanguage", () => {
  it("só repassa idiomas que o search.list aceita", () => {
    expect(searchLanguage("en")).toBe("en");
    expect(searchLanguage("pt-BR")).toBe("pt");
    expect(searchLanguage("PT_br")).toBe("pt");
    expect(searchLanguage("zh-hant")).toBe("zh-Hant");
    expect(searchLanguage("ase")).toBeNull();
    expect(searchLanguage("")).toBeNull();
    expect(searchLanguage(null)).toBeNull();
  });
});

describe("quotaDay", () => {
  it("vira à meia-noite do Pacífico, não UTC", () => {
    expect(quotaDay(new Date("2026-11-13T07:30:00Z"))).toBe("2026-11-12");
    expect(quotaDay(new Date("2026-11-13T08:30:00Z"))).toBe("2026-11-13");
  });
});

describe("QuotaManager e YouTubeClient", () => {
  let db: Db;
  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
  });
  afterEach(async () => db.close());

  const channel = (n: number): FakeChannel => ({
    id: "UC" + String(n).padStart(22, "0"),
    title: `Canal ${n}`,
    handle: `@canal${n}`,
    subs: n,
    views: n * 10,
    createdAt: "2025-01-01T00:00:00Z",
    videos: [],
  });

  const client = (fetchImpl: typeof fetch, limits:QuotaLimits = { dailyQuota: 10_000, quotaReserve: 0 }) => {
    const quota = new QuotaManager(db, limits, () => NOW);
    return { quota, yt: new YouTubeClient({ apiKey: "SEGREDO123", quota, fetchImpl, sleep: async () => undefined }) };
  };

  it("busca canais em lotes de 50 e contabiliza 1 unidade por lote", async () => {
    const fake = fakeYouTube({ channels: Array.from({ length: 120 }, (_, i) => channel(i)) });
    const { yt, quota } = client(fake.fetchImpl);
    const items = await yt.channelsByIds(Array.from({ length: 120 }, (_, i) => channel(i).id));
    expect(items).toHaveLength(120);
    expect(fake.calls.channels).toBe(3);
    expect((await quota.status()).used).toBe(3);
  });

  it("bloqueia antes de passar do limite menos a reserva", async () => {
    const fake = fakeYouTube({ channels: [channel(1)] });
    const { yt } = client(fake.fetchImpl, { dailyQuota: 101, quotaReserve: 2, dailySearchQuota: 5, searchQuotaReserve: 5 });
    await expect(yt.searchChannelId("x")).rejects.toBeInstanceOf(QuotaExceededError);
    expect(fake.calls.search).toBeUndefined();
  });

  it("quotaExceeded da API trava o dia", async () => {
    const fake = fakeYouTube({ channels: [], fail: { channels: [403, "quotaExceeded"] } });
    const { yt, quota } = client(fake.fetchImpl);
    await expect(yt.channelsByIds([CH])).rejects.toBeInstanceOf(QuotaExceededError);
    const s = await quota.status();
    expect(s.exhausted).toBe(true);
    expect(s.available).toBe(0);
    await expect(yt.channelsByIds([CH])).rejects.toBeInstanceOf(QuotaExceededError);
    expect(fake.calls.channels).toBe(1);
  });

  it("tenta de novo em erro 5xx", async () => {
    const real = fakeYouTube({ channels: [channel(1)] });
    let failures = 1;
    const flaky = (async (input: string | URL | Request, init?: RequestInit) => {
      if (failures-- > 0) return new Response("{}", { status: 503 });
      return real.fetchImpl(input, init);
    }) as typeof fetch;
    const { yt, quota } = client(flaky);
    expect(await yt.channelsByIds([channel(1).id])).toHaveLength(1);
    expect((await quota.status()).used).toBe(2);
  });

  it("erro não vaza a chave da API", async () => {
    const fake = fakeYouTube({ channels: [], fail: { videos: [400, "badRequest"] } });
    const { yt } = client(fake.fetchImpl);
    const error = await yt.videosByIds(["abc"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(YouTubeApiError);
    expect((error as Error).message).not.toContain("SEGREDO123");
  });

  it("playlist inexistente vira lista vazia", async () => {
    const fake = fakeYouTube({ channels: [] });
    const { yt } = client(fake.fetchImpl);
    expect(await yt.playlistVideoIds("UUnaoexiste", 50)).toEqual([]);
  });

  it("pagina a playlist até o máximo pedido", async () => {
    const ch = channel(1);
    ch.videos = Array.from({ length: 120 }, (_, i) => ({
      id: `vid${String(i).padStart(8, "0")}`,
      title: `V${i}`,
      publishedAt: new Date(NOW.getTime() - i * 3_600_000).toISOString(),
      duration: "PT10M",
      views: 1,
    }));
    const fake = fakeYouTube({ channels: [ch] });
    const { yt } = client(fake.fetchImpl);
    const ids = await yt.playlistVideoIds(`UU${ch.id.slice(2)}`, 75);
    expect(ids).toHaveLength(75);
    expect(ids[0]).toBe("vid00000000");
    expect(fake.calls.playlistItems).toBe(2);
  });

  it("resolve handle, ID e vídeo mantendo a ordem de entrada", async () => {
    const ch = channel(7);
    ch.videos = [{ id: "dQw4w9WgXcQ", title: "x", publishedAt: NOW.toISOString(), duration: "PT1M", views: 1 }];
    const fake = fakeYouTube({ channels: [ch] });
    const { yt } = client(fake.fetchImpl);
    const res = await resolveChannelRefs(yt, ["https://youtu.be/dQw4w9WgXcQ", "@canal7", CH, "@ninguem", "lixo qualquer"]);
    expect(res.map((r) => r.channelId)).toEqual([ch.id, ch.id, CH, null, null]);
    expect(res[3]?.error).toMatch(/handle/);
  });
});

describe("regras padrão", () => {
  it("reserva menor que a cota", () => {
    expect(DEFAULT_RULES.quotaReserve).toBeLessThan(DEFAULT_RULES.dailyQuota);
  });
});
