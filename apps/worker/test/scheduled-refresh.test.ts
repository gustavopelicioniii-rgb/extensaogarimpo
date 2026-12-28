import { DEFAULT_RULES } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { json } from "../src/db/json";
import { migrate } from "../src/db/migrate";
import { topOfDay } from "../src/db/panel-repo";
import { listDueChannels } from "../src/db/repo";
import { DAYTIME_QUOTA_FLOOR, scheduledRefresh } from "../src/jobs/scheduled-refresh";
import { recalcChannel } from "../src/jobs/recalc";
import { mapLimit } from "../src/parallel";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel } from "./fake-youtube";

const DAY = new Date("2026-12-28T20:00:00Z");
const id = (c: string) => "UC" + c.repeat(22);
const ago = (now: Date, d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const ch = (key: string, description?: string): FakeChannel => ({
  id: id(key), title: `Canal ${key}`, subs: 1000, views: 5000, createdAt: "2024-01-01T00:00:00Z",
  videos: [1, 2].map((n) => ({ id: `video${key}0000${n}`, title: `Vídeo ${n}`, views: 100 * n, duration: "PT10M", publishedAt: ago(DAY, n), description })),
});

describe("coleta agendada", () => {
  let db: Db;
  beforeEach(async () => { db = await openMemoryDb(); await migrate(db); });
  afterEach(async () => { vi.restoreAllMocks(); await db.close(); });

  const setup = async (channels: FakeChannel[], now = DAY) => {
    for (const c of channels) await db.query("insert into channels (channel_id, title, status) values ($1, $2, 'active')", [c.id, c.title]);
    const fake = fakeYouTube({ channels }), rules = { ...DEFAULT_RULES }, clock = () => now;
    const quota = new QuotaManager(db, rules, clock);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    return { ctx: { db, yt, rules, clock }, quota, fake };
  };

  it("grava descrição cortada no meio de um emoji", async () => {
    const text = "Texto cortado \ud835";
    expect(JSON.parse(json({ t: "x\ud835y\0z😀" }))).toEqual({ t: "xyz😀" });
    const { ctx } = await setup([ch("a", text)]);
    expect(await scheduledRefresh(ctx, Date.now() + 60_000)).toMatchObject({ due: 1, refreshed: 1, videos: 2, failed: [] });
  });

  it("grava as métricas junto com os vídeos, iguais às do recálculo", async () => {
    const { ctx, fake } = await setup([ch("a"), ch("b")]);
    const old = "insert into videos (video_id, channel_id, title, published_at, views, duration_sec, is_short) values ($1, $2, $1, $3, $4, 600, false)";
    for (let n = 0; n < 12; n++) await db.query(old, [`antigo${n}`, id("a"), ago(DAY, 20 + n), 50 + n]);
    await scheduledRefresh(ctx, Date.now() + 60_000);
    expect(fake.calls.playlistItems).toBe(2);
    const later = new Date(DAY.getTime() + 3 * 86_400_000);
    await scheduledRefresh({ ...ctx, clock: () => later }, Date.now() + 60_000);
    const read = async () => ({
      videos: (await db.query("select video_id, is_short, outlier, vph, vph_lifetime from videos order by 1")).rows,
      channels: (await db.query("select channel_id, median_views_long, max_outlier_30d, refresh_interval_hours, uploads_last_30d from channels order by 1")).rows,
    });
    const saved = await read();
    expect(saved.videos).toHaveLength(16);
    expect(saved.videos.some((v) => v.outlier !== null)).toBe(true);
    for (const c of ["a", "b"]) await recalcChannel(db, id(c), ctx.rules, later);
    expect(await read()).toEqual(saved);
  });

  it("um canal com defeito não derruba os outros da rodada", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { ctx } = await setup([ch("a"), ch("b"), ch("c")]);
    const broken = { ...db, kind: db.kind, query: async <T,>(sql: string, params?: unknown[]) => {
      if (/insert into videos/.test(sql) && String(params?.[0]).includes("videob")) throw new Error("texto inválido");
      return db.query<T>(sql, params);
    } } as Db;
    const r = await scheduledRefresh({ ...ctx, db: broken }, Date.now() + 60_000);
    expect(r).toMatchObject({ due: 3, attempted: 3, refreshed: 2, failed: [id("b")] });
  });

  it("de dia respeita o piso de cota; na última rodada antes da virada usa o resto", async () => {
    const { ctx, quota, fake } = await setup([ch("a")]);
    const spend = DEFAULT_RULES.dailyQuota - DEFAULT_RULES.quotaReserve - DAYTIME_QUOTA_FLOOR;
    await quota.spend(spend);
    expect(await scheduledRefresh(ctx, Date.now() + 60_000)).toMatchObject({ attempted: 0, quotaExhausted: true });
    expect(fake.calls).toEqual({});
    const night = new Date("2026-12-29T06:30:00Z"); // mesmo dia no Pacífico, 1h30 antes da virada
    expect(await scheduledRefresh({ ...ctx, clock: () => night }, Date.now() + 60_000)).toMatchObject({ refreshed: 1, quotaExhausted: false });
  });

  it("a fila começa por quem mais estourou o próprio intervalo", async () => {
    await db.query(`insert into channels (channel_id, title, status, last_refreshed_at, refresh_interval_hours) values
      ($1, 'quente', 'active', $4, 12), ($2, 'frio', 'active', $5, 72), ($3, 'novo', 'active', null, null)`,
      [id("q"), id("f"), id("n"), ago(DAY, 2), ago(DAY, 5)]);
    expect(await listDueChannels(db, DAY, 24, 10)).toEqual([id("n"), id("q"), id("f")]);
  });

  it("mapLimit mantém a ordem, respeita o limite e espera o que já começou", async () => {
    let running = 0, peak = 0;
    const work = async (n: number) => { peak = Math.max(peak, ++running); await new Promise((r) => setTimeout(r, 5)); running--; if (n < 0) throw new Error("falhou"); return n * 2; };
    expect(await mapLimit([1, 2, 3, 4, 5], 2, work)).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
    await expect(mapLimit([-1, 2, 3, 4], 2, work)).rejects.toThrow("falhou");
    expect(running).toBe(0);
  });
});

describe("Outliers de hoje", () => {
  it("mostra primeiro os dos últimos 3 dias, um por canal, e a lista gira com o tempo", async () => {
    const db = await openMemoryDb();
    try {
      await migrate(db);
      for (const k of ["a", "b", "c"]) await db.query("insert into channels (channel_id, title, status) values ($1, $2, 'active')", [id(k), k]);
      const add = (v: string, k: string, outlier: number, days: number) => db.query(
        "insert into videos (video_id, channel_id, title, published_at, views, duration_sec, is_short, outlier) values ($1, $2, $1, $3, 1000, 600, false, $4)", [v, id(k), ago(DAY, days), outlier]);
      await add("antigo", "a", 3000, 10);
      await add("novo-b1", "b", 40, 1);
      await add("novo-b2", "b", 30, 1);
      await add("novo-c", "c", 5, 2);
      expect((await topOfDay(db, DAY, 10)).map((v) => v.title)).toEqual(["novo-b1", "novo-c", "antigo"]);
      expect((await topOfDay(db, DAY, 1)).map((v) => v.title)).toEqual(["novo-b1"]);
      await add("mais-novo", "a", 8, -1);
      expect((await topOfDay(db, new Date(DAY.getTime() + 1.5 * 86_400_000), 10)).map((v) => v.title)[1]).toBe("mais-novo");
    } finally { await db.close(); }
  });
});
