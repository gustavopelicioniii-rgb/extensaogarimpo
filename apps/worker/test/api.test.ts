import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { opportunity, DEFAULT_RULES } from "@minerador/core";
import type { ChannelCard, ChannelDetail, DiscoveryVideoPage, FolderDetail, Overview, TaskApi, VideoCard } from "@minerador/core";
import type { RadarFeed } from "@minerador/core";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acquireLock, DbLockedError, openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { refreshChannelLanguages } from "../src/jobs/languages";
import { refreshChannels } from "../src/jobs/refresh";
import { createApp } from "../src/server/app";
import { toCsv } from "../src/server/csv";
import { TaskManager } from "../src/server/tasks";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeVideo } from "./fake-youtube";

const D = 86_400_000;
const NOW = new Date();
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const vid = (title: string, daysAgo: number, views: number, duration = "PT12M"): FakeVideo => ({
  id: `p${String(++seq).padStart(10, "0")}`,
  title,
  publishedAt: new Date(NOW.getTime() - daysAgo * D).toISOString(),
  duration,
  views,
});
const ch = (key: string, title: string, subs: number, ageDays: number, videos: FakeVideo[]): FakeChannel => ({
  id: id(key),
  title,
  handle: `@${key}`,
  subs,
  views: subs * 20,
  createdAt: new Date(NOW.getTime() - ageDays * D).toISOString(),
  videos,
});

const CHANNELS = [
  ch("a", "Sussurros do Além", 5_000, 60, [
    vid("A casa assombrada do fim da rua", 20, 1000),
    { ...vid("O fantasma da estrada velha", 15, 1100), audioLanguage: "de-DE" },
    vid("Lenda urbana do cemitério esquecido", 10, 900),
    vid("7 casas assombradas que ninguém quis comprar", 3, 60_000),
    vid("Fantasma aparece #shorts", 2, 9_000, "PT40S"),
  ]),
  ch("b", "Contos da Meia-Noite", 80_000, 400, [
    { ...vid("Fantasma na casa abandonada", 20, 2000), audioLanguage: "pt-BR" },
    vid("Cemitério assombrado à meia-noite", 15, 2100),
    vid("A lenda da noiva do cemitério", 10, 1900),
    vid("5 casas assombradas que ninguém quis visitar", 6, 30_000),
  ]),
  ch("c", "Cozinha da Vovó", 2_000_000, 900, [vid("Bolo de chocolate fácil", 20, 3000), vid("Receita de pão caseiro", 15, 3100), vid("Pudim perfeito", 10, 2900)]),
];

describe("API do painel", () => {
  let db: Db;
  let app: Hono;
  let tasks: TaskManager;
  let fake: ReturnType<typeof fakeYouTube>;

  const get = async <T>(path: string) => {
    const res = await app.request(path);
    return { status: res.status, body: (await res.json()) as T };
  };
  const send = async <T>(method: string, path: string, payload?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    return { status: res.status, body: (await res.json()) as T };
  };

  it("personaliza a coleta diária em francês e preserva preferências no banco", async()=>{
    const french={...vid("Comment restaurer une voiture",1,80000),audioLanguage:"fr"};
    fake=fakeYouTube({channels:[ch("z","Voitures",500,100,[french])]});
    const preferences={topic:"Comment",languages:["fr"],format:"long",maxSubs:1000};
    expect((await send("PUT","/api/radar/settings",{enabled:true,channelLimit:2,preferences})).status).toBe(200);
    const response=await app.request("/api/cron/radar",{headers:{authorization:"Bearer test-radar"}});
    expect(response.status).toBe(200);
    const feed=(await get<RadarFeed>("/api/radar")).body;
    expect(feed.settings.preferences).toEqual(preferences);
    expect(feed.videos.map(v=>v.videoId)).toEqual([french.id]);
    expect(fake.calls.search).toBe(1);
    expect((await send("PUT","/api/radar/settings",{enabled:true,channelLimit:2,preferences:{...preferences,languages:["invalid"]}})).status).toBe(400);
  });
  const build = (hasYoutubeKey: boolean) => {
    const youtube = async () => {
      const quota = new QuotaManager(db, DEFAULT_RULES);
      return { db, rules: { ...DEFAULT_RULES }, quota, yt: new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined }) };
    };
    tasks = new TaskManager({ db, hasYoutubeKey, youtube, ai: async () => null });
    app = createApp({ db, tasks, radarCronSecret: "test-radar", youtube: hasYoutubeKey ? youtube : undefined, clock: () => NOW, meta: { youtubeKey: hasYoutubeKey, claudeKey: false, claudeModel: "claude-opus-5-5", scheduler: false } });
  };

  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    fake = fakeYouTube({ channels: CHANNELS });
    const quota = new QuotaManager(db, DEFAULT_RULES);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    await refreshChannels({ db, yt, rules: { ...DEFAULT_RULES } }, CHANNELS.map((c) => c.id));
    await db.query("update channels set is_faceless = false where channel_id = $1", [id("c")]);
    build(true);
  });
  afterEach(async () => {
    await tasks.idle();
    await db.close();
  });

  it("retira o Estúdio e a fila de renderização do painel", async () => {
    await db.query("insert into studio_projects (title, settings) values ($1, $2::jsonb)", ["Projeto preservado", JSON.stringify({})]);
    for (const path of ["/api/studio", "/api/studio/projects", "/api/render-jobs", "/api/creation/status"]) {
      expect((await app.request(path)).status).toBe(404);
    }
    expect((await app.request("/api/render-jobs/claim", { method: "POST" })).status).toBe(404);
    expect((await app.request("/api/tasks", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "studio-render" }),
    })).status).toBe(400);
    expect((await db.query("select title from studio_projects")).rows).toEqual([{ title: "Projeto preservado" }]);
    for (const path of ["/api/library", "/api/production", "/api/thumbnail-versions"]) {
      expect((await app.request(path)).status).toBe(200);
    }
  });

  it("pesquisa a base sem cota, combina filtros, separa formatos e pagina sem duplicatas", async()=>{
    await db.query("update channels set country='DE',is_faceless=true where channel_id=$1",[id("a")]);
    const calls={...fake.calls};
    const strict=await get<{items:VideoCard[];total:number}>("/api/research/videos?q=fantasma&language=de&country=DE&days=60&minViews=1000&maxSubs=6000&faceless=1");
    expect(strict.status).toBe(200);expect(strict.body.total).toBe(1);
    expect(strict.body.items[0]).toMatchObject({title:"O fantasma da estrada velha",country:"DE",audioLanguage:"de",subs:5000,isShort:false});
    expect((await get<{items:VideoCard[]}>("/api/research/videos?language=de&country=BR")).body.items).toEqual([]);
    expect((await get<{items:VideoCard[]}>("/api/research/videos?format=shorts")).body.items).toMatchObject([{title:"Fantasma aparece #shorts",isShort:true}]);
    expect((await get<{items:VideoCard[]}>("/api/research/videos?q=casas%20comprar")).body.items.map(v=>v.title)).toEqual(["7 casas assombradas que ninguém quis comprar"]);
    expect((await get<{items:VideoCard[]}>("/api/research/videos?q=fantasma%20-aparece&format=all")).body.items.every(v=>!v.title.includes("aparece"))).toBe(true);
    const first=(await get<{items:VideoCard[];total:number}>("/api/research/videos?sort=views&limit=2")).body;
    const next=(await get<{items:VideoCard[]}>("/api/research/videos?sort=views&limit=2&offset=2")).body;
    expect(first.total).toBe(11);expect(new Set([...first.items,...next.items].map(v=>v.videoId)).size).toBe(4);
    for(const bad of ["days=0","sort=unknown","minViews=-1","language=German","limit=101","minVideos=0","offset=-1"]){expect((await get("/api/research/videos?"+bad)).status).toBe(400);}
    expect((await get<{items:VideoCard[]}>("/api/research/videos?q=%25")).body.items).toEqual([]);
    expect((await get<{items:VideoCard[]}>("/api/research/videos?q="+encodeURIComponent("' OR 1=1 --"))).body.items).toEqual([]);
    expect(fake.calls).toEqual(calls);
  });

  it("ordena oportunidades como a heurística explicada na interface e limita novidades por data",async()=>{
    const response=await get<{items:VideoCard[]}>("/api/research/videos?sort=opportunity");
    expect(response.status).toBe(200);
    expect(response.body.items.map(v=>v.videoId)).toEqual(response.body.items.slice().sort((a,b)=>opportunity(b,NOW.getTime()).score-opportunity(a,NOW.getTime()).score||a.videoId.localeCompare(b.videoId)).map(v=>v.videoId));
    expect(response.body.items[0]).toHaveProperty('baselineSample');
    const latest=await get<{items:VideoCard[]}>("/api/research/videos?since="+encodeURIComponent(new Date(NOW.getTime()-7*D).toISOString()));
    expect(latest.body.items.every(v=>Date.parse(v.publishedAt)>NOW.getTime()-7*D)).toBe(true);
    expect((await get("/api/research/videos?since=invalid")).status).toBe(400);
  });

  it("filtra canais por idade, inscritos, idioma, país e atividade recente",async()=>{
    await db.query("update channels set country='DE' where channel_id=$1",[id("a")]);
    const response=await get<{items:ChannelCard[];total:number}>("/api/research/channels?language=de&country=DE&maxAge=90&maxSubs=10000&minVideos=5&days=7");
    expect(response.status).toBe(200);expect(response.body.items.map(c=>c.channelId)).toEqual([id("a")]);
    expect(response.body.total).toBe(1);
    expect((await get<{items:ChannelCard[]}>("/api/research/channels?q=fantasma")).body.items.map(c=>c.channelId).sort()).toEqual([id("a"),id("b")]);
    expect((await get<{items:ChannelCard[]}>("/api/research/channels?maxAge=90&minVideos=6")).body.items).toEqual([]);
    expect((await get<{items:ChannelCard[]}>("/api/research/channels?days=1")).body.items).toEqual([]);
  });

  it("salva palavras-chave Unicode, preserva idempotência e calcula amostra sem inventar volume",async()=>{
    const term="Restaurar carros antigos — 日本語";
    for(let n=0;n<2;n++)expect((await send("PUT","/api/research-keywords",{term})).status).toBe(200);
    expect((await get<{items:{term:string}[]}>("/api/research-keywords")).body.items).toEqual([{term}]);
    const words=await get<{items:{term:string;videos:number}[];sampleSize:number;searchVolumeAvailable:boolean;competitionAvailable:boolean}>("/api/research/keywords?days=30&format=all");
    expect(words.body.sampleSize).toBe(12);expect(words.body.searchVolumeAvailable).toBe(false);expect(words.body.competitionAvailable).toBe(false);
    expect(words.body.items.find(row=>row.term==="fantasma")?.videos).toBe(3);
    expect((await send("PUT","/api/research-keywords",{term:" "})).status).toBe(400);
    expect((await send("DELETE","/api/research-keywords",{term})).status).toBe(200);
    expect((await get<{items:unknown[]}>("/api/research-keywords")).body.items).toEqual([]);
  });

  it("enriquece a busca externa com inscritos e outliers existentes sem supor métricas",async()=>{
    const result=await get<{items:VideoCard[]}>("/api/discovery/videos?q=fantasma&language=de");
    expect(result.status).toBe(200);
    expect(result.body.items[0]).toMatchObject({subs:5000,outlier:1.05});
  });

  it("busca vídeos no YouTube por período, idioma de áudio e ritmo", async () => {
    const path = "/api/discovery/videos?q=fantasma&language=de&sort=pace";
    const strict = await get<{ items: VideoCard[] }>(path);
    expect(strict.status).toBe(200);
    expect(strict.body.items).toMatchObject([{ title: "O fantasma da estrada velha", audioLanguage: "de", vphLifetime: 1100 / 360 }]);
    const permissive = await get<{ items: VideoCard[] }>(path + "&unknown=1");
    expect(permissive.body.items.map((video) => video.audioLanguage)).toEqual([null, "de"]);
    expect((await get<{ items: VideoCard[] }>(path + "&days=7")).body.items).toEqual([]);
    expect((await get("/api/discovery/videos?q=&language=de")).status).toBe(400);
  });

  it("consulta referências Creative Commons sem limitar a data inicial", async () => {
    const old = vid("Mustang vintage de 1967", 720, 500);
    fake = fakeYouTube({ channels: [ch("x", "Arquivo", 1000, 2000, [old])] });
    const result = await get<DiscoveryVideoPage>("/api/discovery/videos?q=Mustang&license=cc&days=0");
    expect(result.status).toBe(200);
    expect(result.body.items).toMatchObject([{ videoId: old.id, title: old.title }]);
    const search = fake.urls.map((url) => new URL(url)).find((url) => url.pathname.endsWith("/search"))!;
    expect(search.searchParams.get("videoLicense")).toBe("creativeCommon");
    expect(search.searchParams.has("publishedAfter")).toBe(false);
  });

  it("cron da base atualiza os canais vencidos e exige o segredo", async () => {
    const v1 = vid("Vídeo da base", 4, 5000);
    fake = fakeYouTube({ channels: [ch("q", "Base Q", 2000, 100, [v1])] });
    await db.query("insert into channels (channel_id, title, status) values ($1, 'Base Q', 'active')", [id("q")]);
    expect((await get("/api/cron/refresh")).status).toBe(401);
    const res = await app.request("/api/cron/refresh", { headers: { authorization: "Bearer test-radar" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ due: 1, attempted: 1, refreshed: 1, quotaExhausted: false });
    const again = await app.request("/api/cron/refresh", { headers: { authorization: "Bearer test-radar" } });
    expect(await again.json()).toMatchObject({ due: 0, refreshed: 0 });
  });

  it("coleta recomendações no cron autenticado, respeita o limite e roda uma vez por dia", async () => {
    const pt = { ...vid("Como jogar hoje", 2, 40000), audioLanguage: "pt-BR", categoryId: "20" };
    const en = { ...vid("How to play today", 3, 90000), audioLanguage: "en-US", categoryId: "20" };
    const fr = { ...vid("Comment jouer", 1, 999999), audioLanguage: "fr" };
    fake = fakeYouTube({
      channels: [ch("x", "PT", 2000, 100, [pt]), ch("y", "EN", 3000, 80, [en]), ch("z", "FR", 1000, 70, [fr])],
      popular: { BR: [pt.id], US: [en.id] },
    });
    expect((await get("/api/cron/radar")).status).toBe(401);
    expect((await send("PUT", "/api/radar/settings", { enabled: true, channelLimit: 51 })).status).toBe(400);
    expect((await send("PUT", "/api/radar/settings", { enabled: false, channelLimit: 2 })).status).toBe(200);
    const cron = () => app.request("/api/cron/radar", { headers: { authorization: "Bearer test-radar" } });
    expect(await (await cron()).json()).toMatchObject({ result: null, watches: { processed: 0 } });
    expect(fake.calls.search).toBeUndefined();
    await send("PUT", "/api/radar/settings", { enabled: true, channelLimit: 2 });
    const response = await cron();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { scanned: 2, videos: 2 }, watches: { processed: 0 } });
    expect(await (await cron()).json()).toMatchObject({ result: null, watches: { processed: 0 } });
    expect(fake.calls.search).toBe(2);
    const feed = (await get<RadarFeed>("/api/radar")).body;
    expect(feed.settings).toEqual({ enabled: true, channelLimit: 2 });
    expect(feed.videos.map((v) => v.audioLanguage)).toEqual(["pt", "en"]);
    expect(feed.channels.map((item) => item.channel.title)).toEqual(["PT", "EN"]);
    expect(feed.topics).toMatchObject([{ name: "Games", count: 2, channels: 2, references: [{ videoId: pt.id }, { videoId: en.id }] }]);
    expect(feed.topics[0]?.pace).toBeGreaterThan(0);
    const filtered = await get<RadarFeed>("/api/radar?country=br&language=pt-BR&days=3");
    expect(filtered.status).toBe(200);
    expect(filtered.body.videos.map((video) => video.videoId)).toEqual([pt.id]);
    expect(filtered.body.topics).toMatchObject([{ name: "Games", count: 1, channels: 1 }]);
    expect((await get<RadarFeed>("/api/radar?country=US")).body.topics).toEqual([]);
    expect((await get<RadarFeed>("/api/radar?days=1")).body.topics).toEqual([]);
    expect((await get("/api/radar?country=invalid")).status).toBe(400);
    await db.query("update channels set is_faceless = (channel_id = $1) where channel_id in ($1, $2)", [id("y"), id("x")]);
    expect((await get<RadarFeed>("/api/radar")).body.videos.map((video) => video.videoId)).toEqual([en.id]);
    expect((await get<{ template: string }>(`/api/production/video/${pt.id}`)).body.template).toBe("Como [AÇÃO]");
  });

  it("continua uma busca de 60 dias após páginas sem vídeos longos e mantém o período", async () => {
    const videos = Array.from({ length: 150 }, (_, i) => vid("Fantasma vertical", 50, 20_000 - i, "PT3M"));
    const long = vid("Fantasma em vídeo longo", 60, 1000, "PT3M1S");
    fake = fakeYouTube({ channels: [ch("a", "Fantasma", 1000, 90, [...videos, long])] });
    const path = "/api/discovery/videos?q=fantasma&days=60&format=long";
    const first = await get<DiscoveryVideoPage>(path);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ items: [], nextPageToken: "150" });
    expect(fake.calls.search).toBe(3);
    expect((await get(path + "&pageToken=150")).status).toBe(400);
    const second = await get<DiscoveryVideoPage>(path + "&" + new URLSearchParams({
      pageToken: first.body.nextPageToken!, searchedAt: first.body.searchedAt,
    }));
    expect(second.body).toMatchObject({ items: [{ videoId: long.id, isShort: false }], nextPageToken: null });
    expect(second.body.searchedAt).toBe(first.body.searchedAt);
    const shorts = await get<DiscoveryVideoPage>(path.replace("format=long", "format=shorts"));
    expect(shorts.body.items).toHaveLength(50);
    expect(shorts.body.items.every((video) => video.isShort)).toBe(true);
    expect(shorts.body.nextPageToken).toBe("50");
  });

  it("retorna até três vídeos recentes por canal aprovado, ordenados por views", async () => {
    await db.query("insert into discovery_runs (id, kind, dry_run, started_at) values (900, 'search', false, now())");
    await db.query("insert into discovery_candidates (run_id, channel_id, decision) values (900, $1, 'known'), (900, $2, 'rejected')", [id("a"), id("b")]);
    const response = await get<{ previews: VideoCard[] }>("/api/discovery/runs/900?previewDays=30");
    expect(response.status).toBe(200);
    expect(response.body.previews.map((video) => video.views)).toEqual([60000, 9000, 1100]);
  });

  it("encontra canais coletados pelo YouTube e resume métricas sem consumir cota", async () => {
    for (const q of ["@a", "https://www.youtube.com/@a", `https://youtu.be/${CHANNELS[0]!.videos[0]!.id}`, id("a"), "Sussurros"]) {
      const response = await get<{ items: ChannelCard[] }>(`/api/channel-analysis/search?${new URLSearchParams({ q })}`);
      expect(response.status).toBe(200);
      expect(response.body.items.map((item) => item.channelId)).toEqual([id("a")]);
    }
    const { status, body } = await get<ChannelDetail>(`/api/channels/${id("a")}?analysis=1`);
    expect(status).toBe(200);
    expect(body.analysis?.keywords).toEqual([{ word: "tag", videos: 5 }]);
    expect(body.analysis?.mostViewed[0]?.views).toBe(60_000);
    expect(body.analysis?.formats).toContainEqual({ name: "12 a 25 min", videos: 4, medianViews: 1050 });
    expect(fake.calls.search).toBeUndefined();
  });

  it("visão geral: contagens, cota e TOP do dia sem Shorts nem canais com rosto", async () => {
    const { status, body } = await get<Overview>("/api/overview");
    expect(status).toBe(200);
    expect(body.counts).toMatchObject({ channels: 3, videos: 12, faceless: 0 });
    expect(body.quota.used).toBe(5); // 1 channels.list + 3 playlists + 1 videos.list (12 vídeos num lote)
    expect(body.quota).toMatchObject({ limit: 10000, reserve: 500, available: 9495, estimateOnly: true, legacyAccounting: false,
      search: { used: 0, limit: 100, reserve: 5, available: 95, exhausted: false } });
    expect(body.top[0]).toMatchObject({ title: "7 casas assombradas que ninguém quis comprar", channelTitle: "Sussurros do Além" });
    expect(body.top.every((v) => !v.isShort && v.channelId !== id("c"))).toBe(true);
    expect(body.top[0]!.score).toBeGreaterThan(body.top[1]!.score!);
    // Idade pelo 1º vídeo (histórico completo): A e B postam há 20 dias; C tem rosto e fica de fora.
    expect(body.newChannels.map((c) => c.channelId)).toEqual([id("a"), id("b")]);
  });

  it("vídeos: filtros, ordenação, busca e total", async () => {
    const all = await get<{ items: VideoCard[]; total: number }>("/api/videos?shorts=include&sort=recent&limit=3");
    expect(all.body.total).toBe(12);
    expect(all.body.items).toHaveLength(3);
    expect(all.body.items[0]!.isShort).toBe(true);
    const shorts = await get<{ total: number }>("/api/videos?shorts=only");
    expect(shorts.body.total).toBe(1);
    const q = await get<{ items: VideoCard[] }>("/api/videos?q=cemit");
    expect(q.body.items.map((v) => v.title).sort()).toEqual(["A lenda da noiva do cemitério", "Cemitério assombrado à meia-noite", "Lenda urbana do cemitério esquecido"]);
    const small = await get<{ items: VideoCard[] }>("/api/videos?maxSubs=10000&minOutlier=2");
    expect(small.body.items.map((v) => v.channelId)).toEqual([id("a")]);
    expect(small.body.items[0]!.thumbUrl).toMatch(/hqdefault\.jpg$/);
    expect((await get("/api/videos?sort=nada")).status).toBe(400);
  });

  it("vídeos e canais filtram pelo idioma do canal", async () => {
    // a fala alemão, b português e c não tem idioma nos vídeos. Antes da rotina diária, ninguém tem idioma.
    expect((await get<{ items: ChannelCard[] }>("/api/channels?lang=de")).body.items).toEqual([]);
    expect(await refreshChannelLanguages(db)).toEqual({ channels: 3, changed: 2 });
    expect((await refreshChannelLanguages(db)).changed).toBe(0);
    const videos = async (lang: string) => (await get<{ items: VideoCard[]; total: number }>(`/api/videos?shorts=include&lang=${lang}`)).body;
    expect((await videos("pt")).items.every((v) => v.channelId === id("b"))).toBe(true);
    expect((await videos("pt")).total).toBe(4);
    expect((await videos("nao-pt")).total).toBe(8);
    expect((await videos("es")).total).toBe(0);
    const channels = async (lang: string) => (await get<{ items: ChannelCard[] }>(`/api/channels?lang=${lang}`)).body.items.map((c) => c.channelId).sort();
    expect(await channels("de")).toEqual([id("a")]);
    expect(await channels("nao-pt")).toEqual([id("a"), id("c")]);
    expect(await channels("EN%20OR%201")).toHaveLength(3); // valor inválido é ignorado
  });

  it("CSV de vídeos para o Excel em português", async () => {
    const res = await app.request("/api/videos.csv?minOutlier=2");
    expect(res.headers.get("content-type")).toContain("text/csv");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM UTF-8
    const [header, first] = new TextDecoder().decode(bytes).split("\r\n");
    expect(header!.split(";")[0]).toBe("outlier");
    expect(first).toMatch(/^\d+,\d+;60000;/);
    expect(toCsv(["a"], [["=1+1"], ['x;"y"']])).toBe('﻿a\r\n\'=1+1\r\n"x;""y"""\r\n');
  });

  it("canais: selo de raridade e filtros", async () => {
    const all = await get<{ items: ChannelCard[] }>("/api/channels");
    const a = all.body.items.find((c) => c.channelId === id("a"))!;
    expect(a.rarity).toBe("lendario");
    expect(all.body.items.find((c) => c.channelId === id("c"))!.rarity).toBeNull();
    const legend = await get<{ items: ChannelCard[] }>("/api/channels?rarity=lendario");
    expect(legend.body.items.map((c) => c.channelId)).toEqual([id("a")]);
    const noFace = await get<{ items: ChannelCard[] }>("/api/channels?faceless=no");
    expect(noFace.body.items.map((c) => c.channelId)).toEqual([id("c")]);
  });

  it("ficha do canal com série, vídeos e parecidos; correções e notas", async () => {
    const { body } = await get<ChannelDetail>(`/api/channels/${id("a")}`);
    expect(body.series).toHaveLength(1);
    expect(body.topVideos[0]!.title).toBe("7 casas assombradas que ninguém quis comprar");
    expect(body.recentVideos[0]!.isShort).toBe(true);
    expect(body.similar[0]!.channelId).toBe(id("b"));
    // A tela do canal dispensa os parecidos (cálculo pesado); o resto vem igual.
    const light = (await get<ChannelDetail>(`/api/channels/${id("a")}?similar=0`)).body;
    expect(light).toEqual({ ...body, similar: [] });
    expect((await get(`/api/channels/UCnaoexiste`)).status).toBe(404);

    await send("POST", `/api/channels/${id("a")}/faceless`, { value: true });
    await send("POST", `/api/channels/${id("a")}/niche`, { name: "Histórias de terror" });
    const note = await send<{ id: number }>("POST", `/api/channels/${id("a")}/notes`, { text: "  Modelar o formato de lista  " });
    const after = await get<ChannelDetail>(`/api/channels/${id("a")}`);
    expect(after.body.channel).toMatchObject({ isFaceless: true, facelessSource: "manual", nicheName: "Histórias de terror" });
    expect(after.body.notes.map((n) => n.text)).toEqual(["Modelar o formato de lista"]);
    await send("DELETE", `/api/notes/${note.body.id}`);
    expect((await get<ChannelDetail>(`/api/channels/${id("a")}`)).body.notes).toEqual([]);
    expect((await send("POST", `/api/channels/${id("a")}/faceless`, { value: "talvez" })).status).toBe(400);
  });

  it("pastas: criar, adicionar e 'parecidos com os meus'", async () => {
    const folder = await send<{ id: number }>("POST", "/api/folders", { name: "Para modelar" });
    await send("POST", `/api/folders/${folder.body.id}/channels`, { channelId: id("a") });
    const detail = await get<FolderDetail>(`/api/folders/${folder.body.id}`);
    expect(detail.body.folder).toMatchObject({ name: "Para modelar", channels: 1 });
    expect(detail.body.channels.map((c) => c.channelId)).toEqual([id("a")]);
    expect(detail.body.similar[0]!.channelId).toBe(id("b"));
    const ch = await get<ChannelDetail>(`/api/channels/${id("a")}`);
    expect(ch.body.folders).toEqual([{ id: folder.body.id, name: "Para modelar", member: true }]);
    await send("DELETE", `/api/folders/${folder.body.id}/channels/${id("a")}`);
    expect((await get<FolderDetail>(`/api/folders/${folder.body.id}`)).body.channels).toEqual([]);
  });

  it("nichos e descoberta", async () => {
    await send("POST", "/api/discovery/queries", { query: "lendas urbanas", niche: "Terror", lang: "pt", duration: "long" });
    const disc = await get<{ queries: { query: string; nicheName: string; videoDuration: string }[] }>("/api/discovery");
    expect(disc.body.queries).toMatchObject([{ query: "lendas urbanas", nicheName: "Terror", videoDuration: "long" }]);
    const niches = await get<{ items: { name: string; phase: string; queries: number }[] }>("/api/niches");
    expect(niches.body.items).toMatchObject([{ name: "Terror", phase: "poucos_dados", queries: 1 }]);
    expect((await send("POST", "/api/discovery/queries", { query: " " })).status).toBe(400);
  });

  it("tarefas: roda em segundo plano, não duplica e falha sem chave", async () => {
    const t1 = await send<TaskApi>("POST", `/api/channels/${id("a")}/refresh`);
    const t2 = await send<TaskApi>("POST", `/api/channels/${id("a")}/refresh`);
    expect(t2.body.id).toBe(t1.body.id);
    await tasks.idle();
    const done = await get<TaskApi>(`/api/tasks/${t1.body.id}`);
    expect(done.body).toMatchObject({ status: "done", kind: "refresh-channel" });
    expect(done.body.log.join("\n")).toMatch(/Atualizado: 5 vídeos/);

    build(false);
    const t3 = await send<TaskApi>("POST", "/api/tasks", { kind: "refresh-due" });
    await tasks.idle();
    expect((await get<TaskApi>(`/api/tasks/${t3.body.id}`)).body).toMatchObject({ status: "error", error: expect.stringMatching(/YOUTUBE_API_KEY/) });
    expect((await send("POST", "/api/tasks", { kind: "apagar-tudo" })).status).toBe(400);
  });

  it("regras: lê, altera, valida e volta ao padrão", async () => {
    expect((await send("PUT", "/api/rules/shortMaxSec", { value: 60 })).status).toBe(200);
    const rules = await get<{ items: { key: string; value: number; changed: boolean }[] }>("/api/rules");
    expect(rules.body.items.find((r) => r.key === "shortMaxSec")).toMatchObject({ value: 60, changed: true });
    expect((await send("PUT", "/api/rules/shortMaxSec", { value: -1 })).status).toBe(400);
    expect((await send("PUT", "/api/rules/naoExiste", { value: 1 })).status).toBe(400);
    await send("PUT", "/api/rules/shortMaxSec", { value: null });
    expect((await get<{ items: { key: string; changed: boolean }[] }>("/api/rules")).body.items.find((r) => r.key === "shortMaxSec")!.changed).toBe(false);
  });
});

describe("trava do banco embutido", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "minerador-lock-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("recusa quando outro processo vivo tem a trava", () => {
    const lock = join(dir, "pglite.lock");
    writeFileSync(lock, String(process.ppid)); // o processo pai está vivo
    expect(() => acquireLock(lock)).toThrow(DbLockedError);
  });

  it("descarta trava órfã e libera ao fechar", () => {
    const lock = join(dir, "pglite.lock");
    writeFileSync(lock, "99999999");
    const release = acquireLock(lock);
    expect(existsSync(lock)).toBe(true);
    release();
    expect(existsSync(lock)).toBe(false);
  });
});

