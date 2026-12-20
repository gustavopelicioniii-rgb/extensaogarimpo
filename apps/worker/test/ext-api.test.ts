import { DEFAULT_RULES } from "@minerador/core";
import type { ExtChannelResponse, ExtLookupResponse, ExtObserveResponse, TaskApi } from "@minerador/core";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { blockChannels } from "../src/db/blocked-channels";
import { refreshChannels } from "../src/jobs/refresh";
import { createApp } from "../src/server/app";
import { LookupCache } from "../src/server/ext";
import { requestGuard } from "../src/server/guard";
import { TaskManager } from "../src/server/tasks";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeVideo } from "./fake-youtube";

const D = 86_400_000;
const NOW = new Date();
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const vid = (title: string, daysAgo: number, views: number, duration = "PT12M"): FakeVideo => ({
  id: `e${String(++seq).padStart(10, "0")}`,
  title,
  publishedAt: new Date(NOW.getTime() - daysAgo * D).toISOString(),
  duration,
  views,
});

const TRACKED: FakeChannel = {
  id: id("t"),
  title: "Canal da Base",
  handle: "@canaldabase",
  subs: 5_000,
  views: 100_000,
  createdAt: new Date(NOW.getTime() - 100 * D).toISOString(),
  videos: [vid("um", 20, 1000), vid("dois", 15, 1200), vid("três", 10, 800), vid("hit", 3, 50_000)],
};
const OUTSIDE: FakeChannel = {
  id: id("o"),
  title: "Canal de Fora",
  handle: "@canaldefora",
  subs: 2_000,
  views: 50_000,
  createdAt: new Date(NOW.getTime() - 50 * D).toISOString(),
  videos: [vid("vídeo de fora", 2, 40_000)],
};
// Vídeo do canal da base que ainda não foi coletado (a coleta só pegou os 4 primeiros).
const LATE = vid("saiu depois da coleta", 1, 9_000);

describe("proteção da API local", () => {
  it.each([
    ["GET", "127.0.0.1:5177", undefined, null],
    ["GET", "localhost:5177", "https://evil.example", null], // leitura cross-site já é barrada pelo CORS do navegador
    ["GET", "evil.example:5177", undefined, "Host"], // DNS rebinding
    ["POST", "127.0.0.1:5177", "https://evil.example", "Origem"],
    ["POST", "127.0.0.1:5177", "null", "Origem"],
    ["POST", "127.0.0.1:5177", "http://127.0.0.1:5177", null],
    ["POST", "127.0.0.1:5177", "http://localhost:5178", null], // Vite em desenvolvimento
    ["DELETE", "[::1]:5177", "chrome-extension://abcdef", null],
    ["POST", "127.0.0.1:5177", undefined, null], // CLI/curl
  ])("%s host=%s origin=%s", (method, host, origin, expected) => {
    const r = requestGuard(method, host, origin);
    if (expected === null) expect(r).toBeNull();
    else expect(r).toMatch(expected);
  });

  it("com --host na rede, aceita o host e a origem do próprio painel", () => {
    expect(requestGuard("GET", "192.168.0.10:5177", undefined, true)).toBeNull();
    expect(requestGuard("POST", "192.168.0.10:5177", "http://192.168.0.10:5177", true)).toBeNull();
    expect(requestGuard("POST", "192.168.0.10:5177", "https://evil.example", true)).toMatch(/Origem/);
  });
});

describe("LookupCache", () => {
  it("expira pelo TTL e descarta os mais antigos acima do limite", () => {
    const c = new LookupCache<number>(2);
    c.set("a", 1, 0);
    c.set("b", 2, 0);
    c.set("c", 3, 0);
    expect(c.get("a", 100, 10)).toBeUndefined();
    expect(c.get("b", 100, 10)).toEqual({ value: 2 });
    expect(c.get("b", 100, 200)).toBeUndefined();
  });
});

describe("rotas da extensão", () => {
  let db: Db;
  let app: Hono;
  let tasks: TaskManager;
  let fake: ReturnType<typeof fakeYouTube>;
  let withKey = true;

  const youtube = async () => {
    const quota = new QuotaManager(db, DEFAULT_RULES);
    return { db, rules: { ...DEFAULT_RULES }, quota, yt: new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined }) };
  };
  const call = async <T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T };
  };
  const quotaUsed = async () => (await new QuotaManager(db, DEFAULT_RULES).status()).used;

  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    fake = fakeYouTube({ channels: [TRACKED, OUTSIDE] });
    await refreshChannels(await youtube(), [TRACKED.id]);
    TRACKED.videos.push(LATE); // aparece no YouTube depois da coleta
    withKey = true;
    tasks = new TaskManager({ db, hasYoutubeKey: true, youtube, ai: async () => null });
    app = createApp({
      db,
      tasks,
      meta: { youtubeKey: true, claudeKey: false, claudeModel: "x", scheduler: false },
      youtube: async () => (withKey ? youtube() : null),
      // 30 min à frente: o snapshot da coleta do beforeEach não conta como "recente".
      clock: () => new Date(Date.now() + 30 * 60_000),
    });
  });
  afterEach(async () => {
    TRACKED.videos = TRACKED.videos.filter((v) => v !== LATE);
    await tasks.idle();
    await db.close();
  });

  it("estima ganhos e grava a conferência de anúncios só para canais da base", async () => {
    const before = await call<ExtChannelResponse>("GET", `/api/ext/channel?id=${TRACKED.id}`);
    expect(before.body.earnings?.monetization.status).toBe("unknown");
    expect(before.body.earnings?.estimate).toMatchObject({ source: "recent-uploads", monthlyViews: 53_000, rpmSource: "default", min: 13, max: 212 });

    const saved = await call<{ saved: boolean; earnings: ExtChannelResponse["earnings"] }>("POST", "/api/ext/channel/monetization", { channelId: TRACKED.id, videosChecked: 3, videosWithAds: 2, membership: false });
    expect(saved.body.saved).toBe(true);
    expect(saved.body.earnings?.monetization).toMatchObject({ status: "likely", check: { videosChecked: 3, videosWithAds: 2 } });

    const outside = await call<{ saved: boolean }>("POST", "/api/ext/channel/monetization", { channelId: OUTSIDE.id, videosChecked: 1, videosWithAds: 1 });
    expect(outside.body.saved).toBe(false);
    expect((await call("POST", "/api/ext/channel/monetization", { channelId: TRACKED.id, videosChecked: 1, videosWithAds: 2 })).status).toBe(400);
  });

  it("RPM por nicho entra na estimativa do canal", async () => {
    const { rows } = await db.query<{ id: number }>("insert into niches (name) values ('Teste RPM') returning id");
    await db.query("update channels set niche_id = $1 where channel_id = $2", [rows[0]!.id, TRACKED.id]);
    expect((await call("PUT", `/api/earnings/niches/${rows[0]!.id}`, { rpmMin: 2, rpmMax: null })).status).toBe(400);
    expect((await call("PUT", `/api/earnings/niches/${rows[0]!.id}`, { rpmMin: 10, rpmMax: 5 })).status).toBe(200);
    const list = await call<{ items: { id: number; rpmMin: number; rpmMax: number; channels: number }[] }>("GET", "/api/earnings/niches");
    expect(list.body.items.find((n) => n.id === rows[0]!.id)).toMatchObject({ rpmMin: 10, rpmMax: 5, channels: 1 });
    const detail = await call<ExtChannelResponse>("GET", `/api/ext/channel?id=${TRACKED.id}`);
    expect(detail.body.earnings?.estimate).toMatchObject({ rpmSource: "niche", min: 265, max: 530 });
  });

  it("guarda os interruptores dos recursos da extensão", async () => {
    const first = await call<{ features: Record<string, boolean>; updatedAt: string | null }>("GET", "/api/ext/features");
    expect(first.body.updatedAt).toBeNull();
    expect(first.body.features).toMatchObject({ outlierScore: true, autoMeasure: false, monetization: true });
    const saved = await call<{ features: Record<string, boolean>; updatedAt: string }>("PUT", "/api/ext/features", { features: { outlierScore: false, monetization: false } });
    expect(saved.status).toBe(200);
    expect(saved.body.features).toMatchObject({ outlierScore: false, monetization: false, transcript: true });
    const again = await call<{ features: Record<string, boolean>; updatedAt: string }>("GET", "/api/ext/features");
    expect(again.body.features.outlierScore).toBe(false);
    expect(again.body.updatedAt).toBe(saved.body.updatedAt);
    expect((await call("PUT", "/api/ext/features", { features: { inventado: true } })).status).toBe(400);
    expect((await call("PUT", "/api/ext/features", { features: [] })).status).toBe(400);
  });

  it("escrita vinda de outro site é recusada (403)", async () => {
    const r = await call("POST", "/api/folders", { name: "x" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
    const ok = await call("POST", "/api/folders", { name: "x" }, { origin: "chrome-extension://abc" });
    expect(ok.status).toBe(200);
  });

  it("destaca canais que estão em pastas ou na Biblioteca, sem consultar a API externa", async () => {
    const videoId = TRACKED.videos[0]!.id;
    const lookup = () => call<ExtLookupResponse>("POST", "/api/ext/lookup", { videoIds: [videoId], includeSavedChannels: true });
    const before = await quotaUsed();
    expect((await lookup()).body.savedChannelIds).toEqual([]);
    await db.query("insert into discovery_bookmarks(kind,id,data) values('channel',$1,'{}')", [TRACKED.id]);
    expect((await lookup()).body.savedChannelIds).toEqual([TRACKED.id]);
    await db.query("delete from discovery_bookmarks where kind='channel' and id=$1", [TRACKED.id]);
    const folder = (await db.query<{ id: number }>("insert into folders(name) values('QA') returning id")).rows[0]!;
    await db.query("insert into folder_channels(folder_id,channel_id) values($1,$2)", [folder.id, TRACKED.id]);
    const lookupWithFolder = await lookup();
    expect(lookupWithFolder.body.savedChannelIds).toEqual([TRACKED.id]);
    expect(await quotaUsed()).toBe(before);
  });

  it("lookup: base primeiro, API para o resto, com cache", async () => {
    const hit = TRACKED.videos[3]!.id;
    const ids = [hit, LATE.id, OUTSIDE.videos[0]!.id, "naoexiste01", "lixo"];
    const before = await quotaUsed();
    const r = await call<ExtLookupResponse>("POST", "/api/ext/lookup", { videoIds: ids });
    expect(r.status).toBe(200);
    const v = r.body.videos;
    expect(v[hit]).toMatchObject({ source: "db", tracked: true, channelMedian: 1100 });
    expect(v[hit]!.outlier).toBeCloseTo(45.45, 2); // mediana de 1.000, 1.200, 800 e 50.000
    // Canal da base, vídeo ainda não coletado: outlier calculado com a mediana guardada.
    expect(v[LATE.id]).toMatchObject({ source: "api", tracked: true, outlier: 8.18, channelMedian: 1100 });
    // Canal de fora: sem outlier, mas com views ÷ inscritos.
    expect(v[OUTSIDE.videos[0]!.id]).toMatchObject({ source: "api", tracked: false, outlier: null, viewsPerSub: 20, subs: 2000 });
    expect(r.body.missing).toEqual(["naoexiste01"]);
    expect(await quotaUsed()).toBe(before + 2); // videos.list + channels.list (só o canal de fora)

    const again = await call<ExtLookupResponse>("POST", "/api/ext/lookup", { videoIds: ids });
    expect(Object.keys(again.body.videos).sort()).toEqual(Object.keys(v).sort());
    expect(await quotaUsed()).toBe(before + 2); // tudo do cache
  });

  it("lookup sem chave ou com consultas desligadas: só a base", async () => {
    withKey = false;
    const r = await call<ExtLookupResponse>("POST", "/api/ext/lookup", { videoIds: [TRACKED.videos[0]!.id, OUTSIDE.videos[0]!.id] });
    expect(Object.keys(r.body.videos)).toEqual([TRACKED.videos[0]!.id]);
    expect(r.body).toMatchObject({ apiUsed: false, missing: [OUTSIDE.videos[0]!.id] });
    expect((await call("POST", "/api/ext/lookup", { videoIds: "x" })).status).toBe(400);
  });

  it("canal por handle: da base, de fora (1 unidade, com cache) e medir", async () => {
    const inBase = await call<ExtChannelResponse>("GET", "/api/ext/channel?handle=@CanalDaBase");
    expect(inBase.body).toMatchObject({ tracked: true, channelId: TRACKED.id, panelUrl: `/#/canal/${TRACKED.id}` });
    expect(inBase.body.card!.medianViewsLong).toBe(1100);

    const before = await quotaUsed();
    const out = await call<ExtChannelResponse>("GET", "/api/ext/channel?handle=canaldefora");
    expect(out.body).toMatchObject({ tracked: false, channelId: OUTSIDE.id, card: null });
    await call("GET", "/api/ext/channel?handle=canaldefora");
    expect(await quotaUsed()).toBe(before + 1);

    const task = await call<TaskApi>("POST", "/api/ext/channel/track", { channelId: OUTSIDE.id });
    expect(task.body.kind).toBe("refresh-channel");
    await tasks.idle();
    const after = await call<ExtChannelResponse>("GET", `/api/ext/channel?id=${OUTSIDE.id}`);
    expect(after.body.tracked).toBe(true);
    const via = await db.query<{ discovered_via: string }>("select discovered_via from channels where channel_id = $1", [OUTSIDE.id]);
    expect(via.rows[0]!.discovered_via).toBe("extension");
    expect((await call("POST", "/api/ext/channel/track", { channelId: "x" })).status).toBe(400);
  });

  it("canal bloqueado não volta à base pela extensão nem por outra coleta", async () => {
    await blockChannels(db, [OUTSIDE.id], "a pedido");
    const seen = await call<ExtChannelResponse>("GET", `/api/ext/channel?id=${OUTSIDE.id}`);
    expect(seen.body).toMatchObject({ tracked: false, blocked: true });
    expect((await call("POST", "/api/ext/channel/track", { channelId: OUTSIDE.id })).status).toBe(409);
    const before = await quotaUsed();
    await refreshChannels(await youtube(), [OUTSIDE.id], { discoveredVia: "extension" });
    expect(await quotaUsed()).toBe(before);
    expect((await db.query("select 1 from channels where channel_id = $1", [OUTSIDE.id])).rows).toHaveLength(0);
  });

  it("captura passiva: snapshot sem cota, vídeo novo entra, recarga não duplica", async () => {
    const hit = TRACKED.videos[3]!;
    const before = await quotaUsed();
    const r = await call<ExtObserveResponse>("POST", "/api/ext/observe", { videoId: hit.id, channelId: TRACKED.id, views: 61_000 });
    expect(r.body).toMatchObject({ stored: true, outlier: 55.45 });
    const again = await call<ExtObserveResponse>("POST", "/api/ext/observe", { videoId: hit.id, channelId: TRACKED.id, views: 61_500 });
    expect(again.body).toMatchObject({ stored: false, reason: "snapshot recente" });

    const fresh = await call<ExtObserveResponse>("POST", "/api/ext/observe", {
      videoId: LATE.id,
      channelId: TRACKED.id,
      views: 9_500,
      title: LATE.title,
      publishedAt: LATE.publishedAt,
      durationSec: 600,
      tags: ["tag a", 3],
    });
    expect(fresh.body).toMatchObject({ stored: true, outlier: 8.64 });
    const row = await db.query<{ tags: string[]; is_short: boolean }>("select tags, is_short from videos where video_id = $1", [LATE.id]);
    expect(row.rows[0]).toEqual({ tags: ["tag a"], is_short: false });
    expect(await quotaUsed()).toBe(before);

    const outside = await call<ExtObserveResponse>("POST", "/api/ext/observe", { videoId: OUTSIDE.videos[0]!.id, channelId: OUTSIDE.id, views: 1 });
    expect(outside.body).toMatchObject({ stored: false, reason: "canal fora da base" });
    expect((await call("POST", "/api/ext/observe", { videoId: hit.id, channelId: OUTSIDE.id, views: 5 })).body).toMatchObject({ stored: false });
    expect((await call("POST", "/api/ext/observe", { videoId: hit.id, channelId: TRACKED.id, views: -1 })).status).toBe(400);
  });
});
