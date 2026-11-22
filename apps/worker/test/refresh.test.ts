import { DEFAULT_RULES, type Rules } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { getRules, setRule, topVideos } from "../src/db/repo";
import { recalcAll } from "../src/jobs/recalc";
import { refreshChannels } from "../src/jobs/refresh";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeState } from "./fake-youtube";

const H = 3_600_000;
const D = 86_400_000;
const T0 = new Date("2026-11-10T12:00:00Z");
const iso = (ms: number) => new Date(T0.getTime() - ms).toISOString();
const CH = "UC" + "d".repeat(22);

function darkChannel(): FakeChannel {
  return {
    id: CH,
    title: "Histórias Sombrias",
    handle: "@historiassombrias",
    subs: 10_000,
    views: 500_000,
    createdAt: iso(400 * D),
    videos: [
      { id: "long0000001", title: "Vídeo 1", publishedAt: iso(30 * D), duration: "PT12M", views: 1000 },
      { id: "long0000002", title: "Vídeo 2", publishedAt: iso(25 * D), duration: "PT12M", views: 1200 },
      { id: "long0000003", title: "Vídeo 3", publishedAt: iso(20 * D), duration: "PT12M", views: 800 },
      { id: "long0000004", title: "Vídeo 4", publishedAt: iso(15 * D), duration: "PT12M", views: 1100 },
      { id: "long0000005", title: "Vídeo 5", publishedAt: iso(10 * D), duration: "PT12M", views: 900 },
      { id: "hit00000006", title: "O vídeo que estourou", publishedAt: iso(5 * D), duration: "PT15M", views: 50_000 },
      { id: "new00000007", title: "Acabou de sair", publishedAt: iso(1 * H), duration: "PT11M", views: 300 },
      { id: "short000001", title: "Short 1", publishedAt: iso(12 * D), duration: "PT45S", views: 10_000 },
      { id: "short000002", title: "Short 2", publishedAt: iso(8 * D), duration: "PT45S", views: 20_000 },
      { id: "short000003", title: "Short 3", publishedAt: iso(6 * D), duration: "PT45S", views: 30_000 },
    ],
  };
}

describe("refreshChannels (integração com Postgres embutido)", () => {
  let db: Db;
  let state: FakeState;
  let now: Date;
  let fake: ReturnType<typeof fakeYouTube>;

  const run = async (ids: string[], rules?: Rules) => {
    const r = rules ?? (await getRules(db));
    const quota = new QuotaManager(db, r, () => now);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    return { result: await refreshChannels({ db, yt, rules: r, clock: () => now }, ids, { discoveredVia: "manual" }), quota };
  };
  const channelRow = async () =>
    (await db.query<Record<string, unknown>>("select * from channels where channel_id = $1", [CH])).rows[0]!;
  const videoRow = async (id: string) =>
    (await db.query<Record<string, unknown>>("select * from videos where video_id = $1", [id])).rows[0]!;

  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    state = { channels: [darkChannel()] };
    fake = fakeYouTube(state);
    now = T0;
  });
  afterEach(async () => db.close());

  it("migrations são idempotentes", async () => {
    expect(await migrate(db)).toEqual([]);
  });

  it("primeira coleta: grava canal, vídeos e métricas gastando 3 unidades", async () => {
    const { result, quota } = await run([CH]);
    expect(result).toMatchObject({ refreshed: 1, videos: 10, gone: [], quotaExhausted: false, playlistsSkipped: 0 });
    expect((await quota.status()).used).toBe(3);

    const c = await channelRow();
    expect(c).toMatchObject({
      title: "Histórias Sombrias",
      handle: "@historiassombrias",
      subs: 10_000,
      video_count: 10,
      status: "active",
      discovered_via: "manual",
      median_views_long: 1050,
      median_views_short: 20_000,
      baseline_sample_long: 6,
      age_source: "first_video",
      age_days: 30,
      uploads_last_30d: 10,
      max_outlier_30d: 47.62,
    });
    expect(c.last_refreshed_at).toEqual(T0);

    const hit = await videoRow("hit00000006");
    expect(hit).toMatchObject({ outlier: 47.62, is_short: false, vph: null, duration_sec: 900, tags: ["tag"] });
    expect(hit.vph_lifetime).toBeCloseTo(50_000 / 120, 0);
    expect(await videoRow("short000003")).toMatchObject({ is_short: true, outlier: 1.5 });
  });

  it("segunda coleta: mede VPH pelos snapshots e reaproveita a playlist", async () => {
    await run([CH]);
    now = new Date(T0.getTime() + 24 * H);
    const ch = state.channels[0]!;
    ch.subs = 10_500;
    ch.videos.find((v) => v.id === "hit00000006")!.views = 74_000;
    ch.videos.find((v) => v.id === "new00000007")!.views = 2_700;

    const { result, quota } = await run([CH]);
    expect(result.playlistsSkipped).toBe(1);
    expect(fake.calls.playlistItems).toBe(1);
    // 24 h depois já é outro dia de cota: só channels.list + videos.list (playlist pulada).
    expect((await quota.status()).used).toBe(2);
    expect(await videoRow("hit00000006")).toMatchObject({ vph: 1000 });
    expect(await videoRow("new00000007")).toMatchObject({ vph: 100 });

    const snaps = await db.query("select * from channel_snapshots where channel_id = $1", [CH]);
    expect(snaps.rows).toHaveLength(2);
  });

  it("vídeo novo no canal faz reler a playlist", async () => {
    await run([CH]);
    now = new Date(T0.getTime() + 24 * H);
    state.channels[0]!.videos.push({ id: "fresh000008", title: "Novo", publishedAt: now.toISOString(), duration: "PT10M", views: 5 });
    const { result } = await run([CH]);
    expect(result.playlistsSkipped).toBe(0);
    expect(result.videos).toBe(11);
    expect(fake.calls.playlistItems).toBe(2);
  });

  it("canal que sumiu do YouTube vira gone", async () => {
    await run([CH]);
    state.channels = [];
    now = new Date(T0.getTime() + 24 * H);
    const { result } = await run([CH]);
    expect(result.gone).toEqual([CH]);
    expect(await channelRow()).toMatchObject({ status: "gone" });
  });

  it("para sem erro quando a cota acaba e não marca o canal como atualizado", async () => {
    const tight = { ...DEFAULT_RULES, dailyQuota: 2, quotaReserve: 0 };
    const { result } = await run([CH], tight);
    expect(result.quotaExhausted).toBe(true);
    expect(result.refreshed).toBe(0);
    expect((await channelRow()).last_refreshed_at).toBeNull();
  });

  it("recalc aplica regra nova sem chamar a API", async () => {
    await run([CH]);
    const callsBefore = { ...fake.calls };
    await setRule(db, "baselineWindow", 2);
    await recalcAll(db, await getRules(db), now);
    expect(fake.calls).toEqual(callsBefore);
    // 2 longos mais recentes com 48 h+: hit (50.000) e vídeo 5 (900)
    expect(await channelRow()).toMatchObject({ median_views_long: 25_450 });
  });

  it("top lista os maiores outliers excluindo Shorts", async () => {
    await run([CH]);
    const top = await topVideos(db, { since: new Date(T0.getTime() - 30 * D), limit: 3, minOutlier: 1.2, shorts: "exclude" });
    expect(top.map((v) => v.video_id)).toEqual(["hit00000006"]);
    const withShorts = await topVideos(db, { since: new Date(T0.getTime() - 30 * D), limit: 5, minOutlier: 1.2, shorts: "include" });
    expect(withShorts.map((v) => v.video_id)).toEqual(["hit00000006", "short000003"]);
  });
});
