import { DEFAULT_RULES } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { deliverAlerts, listAlerts, markAlertsSeen, runAlerts, scanOutlierAlerts, sendTestAlert, weeklySummary } from "../src/jobs/alerts";

const NOW = new Date("2026-11-22T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const rules = { ...DEFAULT_RULES };

describe("alertas", () => {
  let db: Db;
  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    for (const [id, title] of [["UCaaaaaaaaaaaaaaaaaaaaaa", "Salvo"], ["UCbbbbbbbbbbbbbbbbbbbbbb", "Solto"]])
      await db.query("insert into channels (channel_id, title, status, subs_growth_7d, added_at) values ($1, $2, 'active', 50, $3)", [id, title, ago(2)]);
    await db.query("insert into folders (name) values ('Favoritos')");
    await db.query("insert into folder_channels (folder_id, channel_id) select id, 'UCaaaaaaaaaaaaaaaaaaaaaa' from folders");
    const vids: [string, string, number, number][] = [
      ["vid0000000a", "UCaaaaaaaaaaaaaaaaaaaaaa", 9, 1], ["vid0000000b", "UCaaaaaaaaaaaaaaaaaaaaaa", 2, 1],
      ["vid0000000c", "UCaaaaaaaaaaaaaaaaaaaaaa", 12, 20], ["vid0000000d", "UCbbbbbbbbbbbbbbbbbbbbbb", 30, 1],
    ];
    for (const [v, c, outlier, days] of vids)
      await db.query("insert into videos (video_id, channel_id, title, published_at, outlier, views) values ($1, $2, $3, $4, $5, 1000)", [v, c, `Vídeo ${v}`, ago(days), outlier]);
  });
  afterEach(async () => db.close());

  it("alerta só outliers recentes de canais salvos, sem repetir", async () => {
    expect(await scanOutlierAlerts(db, rules, NOW)).toBe(1);
    expect(await scanOutlierAlerts(db, rules, NOW)).toBe(0);
    expect(await scanOutlierAlerts(db, { ...rules, alertAllChannels: 1 }, NOW)).toBe(1);
    expect(await scanOutlierAlerts(db, { ...rules, alertsEnabled: 0, alertAllChannels: 1, alertMinOutlier: 1 }, NOW)).toBe(0);
    const list = await listAlerts(db);
    expect(list.unseen).toBe(2);
    expect(list.items.map((a) => a.title)).toEqual(expect.arrayContaining([expect.stringMatching(/^9× o normal · Salvo/), expect.stringMatching(/^30× o normal · Solto/)]));
    await markAlertsSeen(db, NOW);
    expect((await listAlerts(db)).unseen).toBe(0);
  });

  it("resumo semanal no máximo uma vez por semana", async () => {
    expect(await weeklySummary(db, rules, NOW)).toBe(true);
    expect(await weeklySummary(db, rules, new Date(NOW.getTime() + 86_400_000))).toBe(false);
    expect(await weeklySummary(db, rules, new Date(NOW.getTime() + 7 * 86_400_000))).toBe(true);
    const body = (await listAlerts(db)).items.filter((a) => a.kind === "weekly").at(-1)!.body;
    expect(body).toMatch(/Canais novos na base: 2/);
  });

  it("envia pelo Telegram e pelo webhook só com configuração, e marca o envio", async () => {
    await runAlerts(db, rules, NOW, {});
    expect((await listAlerts(db)).items.every((a) => a.sentAt === null)).toBe(true);
    const calls: string[] = [];
    const fetcher = (async (url: string) => { calls.push(String(url)); return new Response("{}"); }) as typeof fetch;
    const r = await deliverAlerts(db, NOW, { telegramToken: "t", telegramChatId: "1", webhookUrl: "https://hooks.example/x" }, fetcher);
    expect(r).toEqual({ sent: 2, failed: 0 });
    expect(calls.filter((u) => u.startsWith("https://api.telegram.org/bott/sendMessage"))).toHaveLength(2);
    expect(calls.filter((u) => u === "https://hooks.example/x")).toHaveLength(2);
    expect((await deliverAlerts(db, NOW, { telegramToken: "t", telegramChatId: "1" }, fetcher)).sent).toBe(0);
    await expect(sendTestAlert({})).rejects.toThrow(/TELEGRAM_BOT_TOKEN/);
    const failing = (async () => new Response("no", { status: 403 })) as unknown as typeof fetch;
    await db.query("update alerts set sent_at = null");
    expect(await deliverAlerts(db, NOW, { webhookUrl: "https://hooks.example/x" }, failing)).toEqual({ sent: 0, failed: 2 });
    expect((await listAlerts(db)).items[0]!.sendError).toMatch(/403/);
  });
});
