import { DEFAULT_RULES } from "@minerador/core";
import type { MetaApi, SavedResponse, SimilarResponse, VideoCard, FoundGroup, AddedDay } from "@minerador/core";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createRun, finishRun, insertCandidates, type CandidateRow } from "../src/db/discovery-repo";
import { createFolder, addToFolder } from "../src/db/panel-repo";
import { discoverRelated } from "../src/jobs/discover";
import { refreshChannels } from "../src/jobs/refresh";
import { refreshSimilarCounts } from "../src/jobs/similar";
import { createApp } from "../src/server/app";
import { TaskManager } from "../src/server/tasks";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeVideo } from "./fake-youtube";

const D = 86_400_000;
const NOW = new Date();
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const vid = (title: string, daysAgo: number, views: number, duration = "PT12M"): FakeVideo => ({
  id: `r${String(++seq).padStart(10, "0")}`,
  title,
  publishedAt: new Date(NOW.getTime() - daysAgo * D).toISOString(),
  duration,
  views,
});
const ch = (key: string, title: string, subs: number, videos: FakeVideo[]): FakeChannel => ({
  id: id(key),
  title,
  handle: `@${key}`,
  subs,
  views: videos.reduce((s, v) => s + v.views, 0),
  createdAt: new Date(NOW.getTime() - 300 * D).toISOString(),
  videos,
});

const A = ch("a", "Sussurros do Além", 5_000, [
  vid("A casa assombrada do fim da rua", 20, 1000),
  vid("O fantasma da estrada velha", 15, 1100),
  vid("Lenda urbana do cemitério esquecido", 10, 900),
  vid("7 casas assombradas que ninguém quis comprar", 5, 60_000),
  vid("Fantasma aparece #shorts", 2, 99_000, "PT40S"),
  vid("Cemitério assombrado de madrugada", 40, 1200),
]);
const B = ch("b", "Contos da Meia-Noite", 80_000, [
  vid("Fantasma na casa abandonada", 20, 2000),
  vid("Cemitério assombrado à meia-noite", 15, 2100),
  vid("A lenda da noiva do cemitério", 10, 1900),
  vid("5 casas assombradas que ninguém quis visitar", 6, 30_000),
]);
const C = ch("c", "Cozinha da Vovó", 900_000, [vid("Bolo de chocolate fácil", 20, 3000), vid("Receita de pão caseiro", 15, 3100), vid("Pudim perfeito", 10, 2900)]);
const E = ch("e", "Arquivo Sombrio", 2_000, [vid("Relatos de casas assombradas reais", 8, 5000), vid("O fantasma do farol", 4, 9000), vid("Cemitério abandonado à noite", 3, 4000)]);

describe("linhas de canal: salvos, parecidos, acharam, entraram", () => {
  let db: Db;
  let app: Hono;
  let tasks: TaskManager;
  let fake: ReturnType<typeof fakeYouTube>;

  const youtube = async () => {
    const quota = new QuotaManager(db, DEFAULT_RULES);
    return { db, rules: { ...DEFAULT_RULES }, quota, yt: new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined }) };
  };
  const get = async <T>(path: string) => {
    const res = await app.request(path);
    return { status: res.status, body: (await res.json()) as T };
  };

  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    fake = fakeYouTube({ channels: [A, B, C, E], sections: { [A.id]: [E.id] } });
    await refreshChannels(await youtube(), [A.id, B.id, C.id]);
    const folder = await createFolder(db, "Para modelar");
    await addToFolder(db, folder.id, A.id);
    tasks = new TaskManager({ db, hasYoutubeKey: true, youtube, ai: async () => null });
    app = createApp({ db, tasks, meta: { youtubeKey: true, claudeKey: false, claudeModel: "x", scheduler: false } });
  });
  afterEach(async () => {
    await tasks.idle();
    await db.close();
  });

  it("salvos: linha com 4 vídeos (longos primeiro), pastas, '+N parecidos' e média por vídeo", async () => {
    await db.query("update channels set views_growth_7d = 100, total_views = 1100 where channel_id = $1", [A.id]);
    expect((await get<SavedResponse>("/api/saved")).body.rows[0]!.similarCount).toBeNull(); // ainda não contado
    await refreshSimilarCounts(db, DEFAULT_RULES.similarMinScore, new Date());
    const { body } = await get<SavedResponse>("/api/saved");
    expect(body.folders.map((f) => f.name)).toEqual(["Para modelar"]);
    const [row] = body.rows;
    expect(body.rows).toHaveLength(1);
    expect(row).toMatchObject({ channelId: A.id, folders: [{ name: "Para modelar" }], views7dPct: 10, hot: true });
    expect(row!.videos).toHaveLength(4);
    expect(row!.videos.every((v) => !v.isShort)).toBe(true); // o Short tem mais views, mas longos vêm antes
    expect(row!.videos[0]!.title).toBe("7 casas assombradas que ninguém quis comprar");
    expect(row!.similarCount).toBeGreaterThanOrEqual(1);
    expect(row!.avgViews).toBe(Math.round(1100 / 6));
  });

  it("parecidos: ordena por semelhança, filtra por atividade e mesmo nicho", async () => {
    const r = await get<SimilarResponse>(`/api/channels/${A.id}/similar`);
    expect(r.body.source.channelId).toBe(A.id);
    expect(r.body.rows[0]).toMatchObject({ channelId: B.id });
    expect(r.body.rows[0]!.similarity).toBeGreaterThan(0);
    expect(r.body.rows.map((x) => x.channelId)).not.toContain(C.id);
    const bySubs = await get<SimilarResponse>(`/api/channels/${A.id}/similar?sort=subs`);
    expect(bySubs.body.rows[0]!.channelId).toBe(B.id);
    const recent = await get<SimilarResponse>(`/api/channels/${A.id}/similar?days=1`);
    expect(recent.body.rows).toEqual([]); // ninguém postou nas últimas 24 h
    expect((await get(`/api/channels/${A.id}/similar?sort=nada`)).status).toBe(400);
    expect((await get(`/api/channels/UCnaoexiste/similar`)).status).toBe(404);
  });

  it("ranqueia vídeos recentes apenas dos canais da pasta, inclusive Shorts", async () => {
    const folder = (await get<SavedResponse>("/api/saved")).body.folders[0]!;
    await db.query("update videos set vph = 100000 where video_id = $1", [A.videos[0]!.id]);
    const views = await get<{ items: VideoCard[]; total: number }>(`/api/video-highlights?folder=${folder.id}&sort=views&days=30&limit=2`);
    expect(views.body.total).toBe(5);
    expect(views.body.items.map((v) => v.videoId)).toEqual([A.videos[4]!.id, A.videos[3]!.id]);
    expect(views.body.items[0]).toMatchObject({ channelId: A.id, isShort: true, thumbUrl: expect.stringContaining(A.videos[4]!.id) });
    const pace = await get<{ items: VideoCard[] }>(`/api/video-highlights?folder=${folder.id}&sort=vph&limit=1`);
    expect(pace.body.items[0]?.videoId).toBe(A.videos[0]!.id);
    expect((await get<{ items: VideoCard[] }>("/api/video-highlights?folder=999999")).body.items).toEqual([]);
  });

  it("separa aprovados de rejeitados e recupera a última busca por filtros concluída", async () => {
    const source = "Busca de canais · todos os idiomas · teste";
    const run = await createRun(db, { kind: "search", source, dryRun: false, startedAt: NOW });
    const candidate = (channelId: string, decision: CandidateRow["decision"]): CandidateRow => ({
      channel_id: channelId, decision, channel_title: null, channel_subs: null, channel_created_at: null,
      video_id: null, video_title: null, video_views: null, video_published_at: null, reason: null, score: null,
    });
    await insertCandidates(db, run, [candidate(A.id, "known"), candidate(B.id, "rejected")]);
    await finishRun(db, run, NOW, { unitsUsed: 0, channelsAdded: 0, channelsSeen: 2, videosSeen: 4 });
    await createRun(db, { kind: "search", source, dryRun: false, startedAt: NOW }); // ainda em andamento
    for (const selector of [run, "latest"]) {
      const { body } = await get<{ items: VideoCard[]; total: number }>(`/api/video-highlights?run=${selector}`);
      expect(body.total).toBe(5);
      expect(new Set(body.items.map((v) => v.channelId))).toEqual(new Set([A.id]));
    }
  });

  it("seus canais acharam: relacionado registra quem achou", async () => {
    const r = await discoverRelated(await youtube(), 10);
    expect(r.added).toEqual([E.id]);
    const { body } = await get<{ groups: FoundGroup[] }>("/api/found");
    expect(body.groups).toHaveLength(1);
    expect(body.groups[0]!.finder.channelId).toBe(A.id);
    expect(body.groups[0]!.found.map((f) => f.channelId)).toEqual([E.id]);
    expect(body.groups[0]!.found[0]!.foundBy).toMatchObject({ channelId: A.id, title: "Sussurros do Além" });
    const meta = await get<MetaApi>("/api/meta");
    expect(meta.body.counts).toEqual({ saved: 1, found7d: 1, addedToday: 4 });
  });

  it("entraram: agrupado por dia; meus outliers: só canais salvos", async () => {
    const added = await get<{ days: AddedDay[] }>("/api/added");
    expect(added.body.days).toHaveLength(1);
    expect(added.body.days[0]!.rows.map((r) => r.channelId).sort()).toEqual([A.id, B.id, C.id]);
    const mine = await get<{ items: VideoCard[] }>("/api/videos?saved=1&shorts=include&days=90");
    expect(new Set(mine.body.items.map((v) => v.channelId))).toEqual(new Set([A.id]));
  });
});
