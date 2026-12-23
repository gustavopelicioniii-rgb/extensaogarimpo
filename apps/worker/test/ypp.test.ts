import { DEFAULT_RULES } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { getYpp, listYpp, sweepPendingYpp, sweepYpp } from "../src/jobs/ypp";

const NOW = new Date("2026-12-03T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe("varredura de monetização", () => {
  let db: Db;
  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    await db.query("insert into niches (name) values ('Finanças e negócios')");
    await db.query(`insert into channels (channel_id, title, status, subs, country, niche_id, views_growth_30d)
      values ('UCaaaaaaaaaaaaaaaaaaaaaa', 'Grande', 'active', 80000, 'US', 1, 300000),
             ('UCbbbbbbbbbbbbbbbbbbbbbb', 'Pequeno', 'active', 400, 'BR', null, null),
             ('UCcccccccccccccccccccccc', 'Parado', 'paused', 90000, 'US', 1, null)`);
    const vids: [string, string, number, number, boolean, number][] = [
      ["vidgrande01", "UCaaaaaaaaaaaaaaaaaaaaaa", 600_000, 900, false, 20],
      ["vidgrande02", "UCaaaaaaaaaaaaaaaaaaaaaa", 200_000, 900, false, 100],
      ["vidpequen01", "UCbbbbbbbbbbbbbbbbbbbbbb", 3_000, 480, false, 10],
      ["vidparado01", "UCcccccccccccccccccccccc", 1_000_000, 900, false, 10],
    ];
    for (const [id, ch, views, dur, short, days] of vids)
      await db.query("insert into videos (video_id, channel_id, title, published_at, views, duration_sec, is_short) values ($1, $2, $1, $3, $4, $5, $6)", [id, ch, ago(days), views, dur, short]);
  });
  afterEach(async () => db.close());

  it("calcula só canais ativos, grava e lista do maior ganho para o menor", async () => {
    const r = await sweepYpp(db, { ...DEFAULT_RULES }, NOW);
    expect(r.map(x => x.channelId).sort()).toEqual(["UCaaaaaaaaaaaaaaaaaaaaaa", "UCbbbbbbbbbbbbbbbbbbbbbb"]);
    const grande = r.find(x => x.channelId === "UCaaaaaaaaaaaaaaaaaaaaaa")!;
    expect(grande.status).toBe("eligible");
    expect(grande.rpm).toEqual({ min: 8, max: 20, source: "reference" });
    expect(grande.earnings).toEqual({ min: 2400, max: 6000 });
    const pequeno = r.find(x => x.channelId === "UCbbbbbbbbbbbbbbbbbbbbbb")!;
    expect(pequeno.status).toBe("far");
    expect(pequeno.rpm.source).toBe("default");

    const list = await listYpp(db, { limit: 10, offset: 0 });
    expect(list.total).toBe(2);
    expect(list.items.map(i => i.title)).toEqual(["Grande", "Pequeno"]);
    expect(list.items[0]!.reasons.length).toBeGreaterThan(0);
    expect((await listYpp(db, { status: ["far"], limit: 10, offset: 0 })).items.map(i => i.title)).toEqual(["Pequeno"]);
    expect((await listYpp(db, { minRpm: 10, limit: 10, offset: 0 })).items.map(i => i.title)).toEqual(["Grande"]);

    // Rodar de novo atualiza no lugar.
    await db.query("update channels set subs = 500 where channel_id = 'UCaaaaaaaaaaaaaaaaaaaaaa'");
    await sweepYpp(db, { ...DEFAULT_RULES }, NOW);
    expect((await getYpp(db, "UCaaaaaaaaaaaaaaaaaaaaaa"))?.subs).toBe(500);
    expect(await getYpp(db, "UCcccccccccccccccccccccc")).toBeNull();
  });

  it("a varredura de pendentes calcula em blocos e só volta a quem foi coletado depois", async () => {
    const rules = { ...DEFAULT_RULES }, clock = () => NOW, deadline = () => Date.now() + 60_000;
    expect(await sweepPendingYpp(db, rules, clock, { deadline: deadline(), batch: 1 })).toEqual({ channels: 2, finished: true });
    expect(await sweepPendingYpp(db, rules, clock, { deadline: deadline() })).toEqual({ channels: 0, finished: true });
    await db.query("update channels set last_refreshed_at = $1 where channel_id = 'UCbbbbbbbbbbbbbbbbbbbbbb'", [new Date(NOW.getTime() + 1000).toISOString()]);
    const later = () => new Date(NOW.getTime() + 2000);
    expect(await sweepPendingYpp(db, rules, later, { deadline: deadline() })).toEqual({ channels: 1, finished: true });
  });

  it("a varredura de pendentes para no prazo", async () => {
    expect(await sweepPendingYpp(db, { ...DEFAULT_RULES }, () => NOW, { deadline: Date.now() - 1 })).toEqual({ channels: 0, finished: false });
    expect(await getYpp(db, "UCaaaaaaaaaaaaaaaaaaaaaa")).toBeNull();
  });
});
