import type { LookalikeResponse } from "@minerador/core";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { refreshChannelLanguages } from "../src/jobs/languages";
import { lookalikeCost, parseLookalikeExpand } from "../src/jobs/lookalike";
import { registerFinderRoutes, type FinderPage } from "../src/server/finder";
import { registerLookalikeRoutes } from "../src/server/lookalike";

const now = new Date("2026-11-19T12:00:00Z");
const id = (char: string) => "UC" + char.repeat(22);
const video = (n: number) => `v${String(n).padStart(10, "0")}`;

describe("Achar parecidos", () => {
  let db: Db;
  const app = new Hono();
  const enqueued: { kind: string; payload?: Record<string, unknown> }[] = [];
  const get = async <T>(path: string) => {
    const res = await app.request(path);
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  };
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  beforeAll(async () => {
    db = await openMemoryDb();
    await migrate(db);
    // a, b, c: história de impérios (a em pt; b e c em inglês, c é novo e rápido) · d: culinária
    await db.query(
      `insert into channels(channel_id,title,handle,status,subs,total_views,video_count,median_views_long,age_days,added_at,found_by_channel_id) values
        ($1,'Impérios Esquecidos','@imperios','active',20000,600000,40,12000,600,'2026-10-01T10:00:00Z',null),
        ($2,'Forgotten Empires','@empires','active',90000,9000000,60,90000,400,'2026-10-02T10:00:00Z',null),
        ($3,'Ancient Kingdoms','@kingdoms','active',5000,3000000,12,200000,60,'2026-11-19T11:59:00Z',$1),
        ($4,'Receitas da Vó','@receitas','active',1000,50000,10,3000,900,'2026-10-03T10:00:00Z',null)`,
      [id("a"), id("b"), id("c"), id("d")],
    );
    // Títulos em pt e en não têm palavras em comum: a categoria do YouTube (27 = Educação) liga os idiomas.
    const rows = [
      [1, "a", "A queda do império romano", "pt", "27"], [2, "a", "O fim do império persa", "pt", "27"],
      [3, "b", "The fall of the roman empire", "en", "27"], [4, "b", "Persian empire collapse explained", "en", "27"],
      [5, "c", "Roman empire: the last emperor", "en", "27"], [6, "c", "Ancient empire secrets", "en", "27"],
      [7, "d", "Bolo de cenoura da vó", "pt", "26"], [8, "d", "Pão caseiro fácil", "pt", "26"],
    ] as const;
    for (const [n, ch, title, lang, cat] of rows) {
      await db.query(
        "insert into videos(video_id,channel_id,title,published_at,views,outlier,is_short,default_audio_language,category_id) values ($1,$2,$3,'2026-11-01T10:00:00Z',100000,$5,false,$4,$6)",
        [video(n), id(ch), title, lang, n === 1 ? 9 : 3, cat],
      );
    }
    registerFinderRoutes(app, { db, clock: () => now });
    registerLookalikeRoutes(app, { db, clock: () => now, youtubeKey: true, tasks: { enqueue: (kind, opts) => (enqueued.push({ kind, payload: opts?.payload }), { id: 1, kind, label: opts?.label ?? "", status: "queued" } as never) } });
  });
  afterAll(async () => db.close());

  it("acha os parecidos da base a partir de vários canais, com idioma, idade e ritmo", async () => {
    const r = await get<LookalikeResponse>(`/api/lookalike?ids=${id("a")}`);
    expect(r.seeds.map((s) => s.channelId)).toEqual([id("a")]);
    expect(r.rows.map((x) => x.channelId)).toContain(id("b"));
    expect(r.rows.map((x) => x.channelId)).not.toContain(id("d"));
    expect(r.rows.find((x) => x.channelId === id("c"))).toMatchObject({ language: "en", pace: 50000 });
    expect(r.rows.find((x) => x.channelId === id("b"))?.sharedTerms).toContain("categoria Educação");
    const notPt = await get<LookalikeResponse>(`/api/lookalike?ids=${id("a")},${id("b")}&lang=nao-pt&sort=pace`);
    expect(notPt.rows.map((x) => x.channelId)).toEqual([id("c")]);
    const young = await get<LookalikeResponse>(`/api/lookalike?ids=${id("a")}&maxAge=90`);
    expect(young.rows.map((x) => x.channelId)).toEqual([id("c")]);
  });

  it("marca como novos os canais que a busca acabou de trazer e esconde os descartados", async () => {
    const fresh = await get<LookalikeResponse>(`/api/lookalike?ids=${id("a")}&since=2026-11-19T11:00:00Z`);
    expect(fresh.rows[0]).toMatchObject({ channelId: id("c"), fresh: true });
    expect((await post("/api/lookalike/dismiss", { channelId: id("b") })).status).toBe(200);
    const hidden = await get<LookalikeResponse>(`/api/lookalike?ids=${id("a")}`);
    expect(hidden.rows.map((x) => x.channelId)).not.toContain(id("b"));
    expect(hidden.dismissed).toBe(1);
    await app.request("/api/lookalike/dismissed", { method: "DELETE" });
    expect((await get<LookalikeResponse>(`/api/lookalike?ids=${id("a")}`)).rows.map((x) => x.channelId)).toContain(id("b"));
  });

  it("valida e enfileira a busca fora da base com estimativa de cota", async () => {
    expect((await post("/api/lookalike/expand", { ids: [] })).status).toBe(400);
    expect((await post("/api/lookalike/expand", { ids: [id("a")], searches: 0, related: false })).status).toBe(400);
    const ok = await post("/api/lookalike/expand", { ids: [id("a"), id("b")], searches: 2, language: "en", maxAgeDays: 180, minViews: 50000 });
    expect(ok.status).toBe(200);
    expect(enqueued.at(-1)).toMatchObject({ kind: "lookalike-expand", payload: { ids: [id("a"), id("b")], searches: 2, related: true, language: "en", maxAgeDays: 180 } });
    const typed = await post("/api/lookalike/expand", { ids: [id("a")], queries: ["roman empire history", " ", "roman empire history"], related: false });
    expect(typed.status).toBe(200);
    expect(enqueued.at(-1)?.payload).toMatchObject({ queries: ["roman empire history"], searches: 1 });
    const suggested = await get<{ items: { query: string; videoId: string }[] }>(`/api/lookalike/queries?ids=${id("a")}`);
    expect(suggested.items[0]).toMatchObject({ videoId: video(1) });
    expect(suggested.items[0]!.query).toContain("império");
    expect(() => parseLookalikeExpand({ ids: [id("a")], language: "xx-invalid-!" })).toThrow();
    expect(lookalikeCost({ ids: ["x", "y"], searches: 3, related: true })).toBe(3 * 121 + 2 * 11);
  });

  it("o Localizador ordena por ritmo e filtra novos com muitas views e idioma", async () => {
    const ids = async (q: string) => (await get<FinderPage>(`/api/finder/channels?list=long&${q}`)).items.map((r) => r.channelId);
    expect((await ids("sort=pace"))[0]).toBe(id("c"));
    expect(await ids("preset=novos-ritmo")).toEqual([id("c")]);
    await refreshChannelLanguages(db); // o idioma vem da rotina diária
    expect((await ids("lang=en")).sort()).toEqual([id("b"), id("c")]);
    expect((await ids("lang=nao-pt")).sort()).toEqual([id("b"), id("c")]);
  });
});
