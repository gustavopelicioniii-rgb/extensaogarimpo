import { DEFAULT_RULES } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { runRadar } from "../src/jobs/radar";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel } from "./fake-youtube";

const T0 = new Date("2026-12-23T12:00:00Z");
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const ch = (key: string, title: string, subs: number, categoryId: string): FakeChannel => ({
  id: id(key), title, subs, views: 9_000_000, createdAt: "2020-01-01T00:00:00Z",
  videos: [1, 2, 3].map((d) => ({ id: `r${String(++seq).padStart(10, "0")}`, title: `Assunto ${key} ${d}`, views: 900_000, duration: "PT12M", audioLanguage: "pt", categoryId, publishedAt: new Date(T0.getTime() - d * 86_400_000).toISOString() })),
});

describe("radar sem emissoras nem notícias", () => {
  let db: Db;
  beforeEach(async () => { db = await openMemoryDb(); await migrate(db); });
  afterEach(async () => db.close());

  it("barra pelo nome sem gastar cota e pela categoria antes de gravar", async () => {
    const channels = [ch("n", "CNN-News18", 11_000_000, "25"), ch("p", "Grande Portal", 3_000_000, "25"), ch("d", "Docs do Mar", 50_000, "27")];
    const fake = fakeYouTube({ channels, popular: { BR: channels.map((c) => c.videos[0]!.id) } });
    const rules = { ...DEFAULT_RULES }, quota = new QuotaManager(db, rules, () => T0);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    await runRadar({ db, yt, rules, clock: () => T0 }, true);

    const { rows } = await db.query<{ title: string }>("select title from channels");
    expect(rows.map((r) => r.title)).toEqual(["Docs do Mar"]);
    expect((await db.query("select 1 from videos where channel_id <> $1", [id("d")])).rows).toHaveLength(0);
    expect(fake.urls.some((u) => u.includes("playlistItems") && u.includes("n".repeat(22)))).toBe(false);
  });
});
