import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { registerFinderRoutes, type FinderOverview, type FinderPage } from "../src/server/finder";

const now = new Date("2026-11-18T12:00:00Z");
const id = (char: string) => "UC" + char.repeat(22);
const video = (n: number) => `v${String(n).padStart(10, "0")}`;

describe("Localizador de Nicho (listas de canais)", () => {
  let db: Db;
  const app = new Hono();
  const get = async <T>(path: string) => {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  };

  beforeAll(async () => {
    db = await openMemoryDb();
    await migrate(db);
    await db.query("insert into niches(name) values ('História'), ('Música')");
    // a: longo, sem rosto, novo, outlier alto, entrou ontem · b: longo, antigo, poucos inscritos e muitas views
    // c: Shorts · d: saiu do YouTube
    await db.query(
      `insert into channels(channel_id,title,handle,status,subs,total_views,video_count,median_views_long,max_outlier_30d,age_days,
                            baseline_sample_long,baseline_sample_short,is_faceless,niche_id,added_at,last_video_at) values
        ($1,'Impérios Esquecidos','@imperios','active',20000,6000000,40,120000,12,60,30,0,true,1,'2026-11-17T20:00:00Z','2026-11-17T10:00:00Z'),
        ($2,'Canal Antigo','@antigo','active',500,900000,10,1000,1.2,900,10,2,null,1,'2026-09-01T10:00:00Z','2026-08-01T10:00:00Z'),
        ($3,'Cortes Rápidos','@cortes','active',90000,4000000,200,null,2,120,2,40,false,2,'2026-11-10T10:00:00Z','2026-11-16T10:00:00Z'),
        ($4,'Canal Removido','@removido','gone',1000,10000,5,100,null,400,5,0,null,null,'2026-01-01T10:00:00Z',null)`,
      [id("a"), id("b"), id("c"), id("d")],
    );
    await db.query(
      `insert into videos(video_id,channel_id,title,published_at,views,outlier,is_short) values
        ($1,$4,'O fim de Roma','2026-11-17T10:00:00Z',1400000,12,false),
        ($2,$4,'Cartago','2026-10-01T10:00:00Z',90000,0.8,false),
        ($3,$4,'Babilônia','2026-09-01T10:00:00Z',300000,2.5,false)`,
      [video(1), video(2), video(3), id("a")],
    );
    registerFinderRoutes(app, { db, clock: () => now });
  });
  afterAll(async () => db.close());

  it("separa formato longo, curto, tempo real e encerrados", async () => {
    const long = await get<FinderPage>("/api/finder/channels?list=long");
    expect(long.items.map((r) => r.channelId)).toEqual([id("a"), id("b")]);
    expect(long.total).toBe(2);
    expect(long.items[0]).toMatchObject({ title: "Impérios Esquecidos", avgViews: 150000, nicheName: "História" });
    expect(long.items[0]!.videos.length).toBeGreaterThan(0);
    expect((await get<FinderPage>("/api/finder/channels?list=short")).items.map((r) => r.channelId)).toEqual([id("c")]);
    expect((await get<FinderPage>("/api/finder/channels?list=real-time")).items.map((r) => r.channelId)).toEqual([id("a"), id("c")]);
    expect((await get<FinderPage>("/api/finder/channels?list=terminated")).items.map((r) => r.channelId)).toEqual([id("d")]);
  });

  it("aplica filtros rápidos, busca, nicho e ordenação", async () => {
    const ids = async (qs: string) => (await get<FinderPage>(`/api/finder/channels?list=long&${qs}`)).items.map((r) => r.channelId);
    expect(await ids("preset=sem-rosto")).toEqual([id("a")]);
    expect(await ids("preset=poucos-inscritos")).toEqual([id("a"), id("b")]);
    expect(await ids("preset=recentes")).toEqual([id("a")]);
    expect(await ids("preset=novos")).toEqual([id("a")]);
    expect(await ids("preset=em-alta")).toEqual([id("a")]);
    expect(await ids("preset=50-mil")).toEqual([id("a"), id("b")]);
    expect(await ids("q=antigo")).toEqual([id("b")]);
    expect(await ids("q=hist%C3%B3ria")).toEqual([id("a"), id("b")]);
    expect(await ids("sort=subs&dir=asc")).toEqual([id("b"), id("a")]);
    expect(await ids("sort=age&dir=desc")).toEqual([id("b"), id("a")]);
    expect(await ids("niche=2")).toEqual([]);
    expect(await ids("preset=inventado&sort=inventado")).toEqual([id("a"), id("b")]);
    const page = await get<FinderPage>("/api/finder/channels?list=long&limit=1&offset=1");
    expect(page).toMatchObject({ total: 2, offset: 1, limit: 1 });
    expect(page.items.map((r) => r.channelId)).toEqual([id("b")]);
  });

  it("lista os vídeos de um canal por popularidade ou data", async () => {
    const order = async (o: string) => (await get<{ items: { videoId: string }[] }>(`/api/finder/channels/${id("a")}/videos?order=${o}`)).items.map((v) => v.videoId);
    expect(await order("popular")).toEqual([video(1), video(3), video(2)]);
    expect(await order("recent")).toEqual([video(1), video(2), video(3)]);
    expect(await order("oldest")).toEqual([video(3), video(2), video(1)]);
  });

  it("monta a visão geral com outliers recentes e nichos", async () => {
    const ov = await get<FinderOverview>("/api/finder/overview?outliers=24h");
    expect(ov).toMatchObject({ totalChannels: 3, added24h: 1, outliers: { period: "24h" } });
    expect(ov.outliers.items.map((r) => r.channelId)).toEqual([id("a")]);
    expect(ov.niches.map((n) => n.name)).toEqual(["História", "Música"]);
    expect(ov.niches[0]).toMatchObject({ channels: 2, videos: 50, maxOutlier: 12, lead: { channelId: id("a") } });
    const niches = await get<{ items: { name: string }[] }>("/api/finder/niches?period=7d");
    expect(niches.items.map((n) => n.name)).toEqual(["História"]);
  });

  it("traz as capas dos decks em um pedido só, por nicho", async () => {
    await db.query("update videos set thumb_url = 'https://i.ytimg.com/' || video_id where video_id in ($1, $2)", [video(2), video(3)]);
    const covers = async (query = "") => (await get<{ covers: Record<string, string[]> }>(`/api/finder/niche-covers${query}`)).covers;
    // Do canal que mais estourou, a capa do vídeo com maior outlier entre os que têm capa.
    expect(await covers()).toEqual({ 1: [`https://i.ytimg.com/${video(3)}`] });
    expect(await covers("?period=24h")).toEqual({ 1: [`https://i.ytimg.com/${video(3)}`] });
    expect(await covers("?period=99x")).toEqual(await covers());
  });
});
