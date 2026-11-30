import { DEFAULT_RULES, type LiveSimilarResponse } from "@minerador/core";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { scoreLiveChannels } from "../src/jobs/live-similar";
import { registerExtensionRoutes } from "../src/server/ext";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeState } from "./fake-youtube";

const NOW = new Date("2026-08-01T10:00:00Z");
const id = (c: string) => "UC" + c.repeat(22);

function channel(key: string, titles: string[]): FakeChannel {
  return {
    id: id(key), title: key, subs: 18000, views: 125000, createdAt: "2024-09-23T00:00:00Z",
    videos: titles.map((title, i) => ({
      id: key + String(i).padStart(10, "0"), title,
      publishedAt: new Date(NOW.getTime() - (i + 1) * 86_400_000).toISOString(),
      duration: "PT12M", views: 1000 - i, audioLanguage: "en-US", categoryId: "27",
    })),
  };
}

describe("Canais semelhantes ao vivo", () => {
  it("rejeita um score exatamente igual a 80% e aceita a evidência acima dele", () => {
    const titleTerms = ["dam", "water"];
    const feature = { titleTerms, terms: titleTerms, titleTopics: [], topics: [], audio: null, duration: 300 };
    const offTopic = { ...feature, titleTerms: [], terms: [] };
    const reference = {
      uploads: [feature, feature, feature, offTopic, offTopic],
      lexical: new Map([["dam", 0.6], ["water", 0.8]]),
      topics: new Map(), formats: [0, 1, 0, 0], audio: null,
    };
    const candidate = { ...reference, formats: [1, 0, 0, 0] };
    expect(scoreLiveChannels(reference, candidate)).toBeNull();
    expect(scoreLiveChannels(reference, candidate, true)?.similarity).toBeCloseTo(80);
    const above = scoreLiveChannels(reference, { ...candidate, formats: [0.8, 0.2, 0, 0] });
    expect(above?.similarity).toBeCloseTo(82);
  });

  it("busca com dados ao vivo e compara o catálogo, sem exigir ou importar canais na base", async () => {
    const reference = channel("r", [
      "Why China Built a Dam for Water Supply",
      "Water Supply From the Hoover Dam Construction",
      "Water Supply: Building a Dam in the Desert",
      "Dam Megaprojects for Water Supply",
    ]);
    const match = channel("p", [
      "Water Supply at a Dam in India",
      "Dam Construction and Water Supply",
      "Water Supply at the Three Gorges Dam",
      "Water Supply From Megaprojects: New Dam",
    ]);
    const incidental = channel("x", [
      "Dam and Water Supply Feature",
      "Guitar lessons with a rock band",
      "Mountain bicycle gear",
      "Best football matches",
    ]);
    reference.videos.push({
      id: "reference01", title: "Guitar lessons with a rock band",
      publishedAt: new Date(NOW.getTime() - 1_000).toISOString(), duration: "PT30S", views: 1000,
    });
    match.videos.push({
      ...reference.videos.at(-1)!, id: "similar0001", title: "Mountain bicycle gear",
    });
    const future = channel("f", ["Rocket fuel", "Spacecraft launch"]);
    const fixture: FakeState = { channels: [reference, match, incidental, future] };
    const fake = fakeYouTube(fixture);
    const db = await openMemoryDb();
    try {
      await migrate(db);
      const quota = new QuotaManager(db, DEFAULT_RULES, () => NOW);
      const yt = new YouTubeClient({ apiKey: "test", quota, fetchImpl: fake.fetchImpl });
      const app = new Hono();
      let withKey = false;
      registerExtensionRoutes(app, {
        db, clock: () => NOW,
        youtube: async () => withKey ? { db, quota, rules: DEFAULT_RULES, yt } : null,
        tasks: { enqueue: () => { throw new Error("A consulta não deve criar tarefas."); } },
      });
      const call = (channelId: string) => app.request("/api/ext/channel/similar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channelId }),
      });
      expect((await call("invalid")).status).toBe(400);
      expect((await call(reference.id)).status).toBe(503);
      withKey = true;
      expect((await call(id("z"))).status).toBe(404);
      const insufficient = await (await call(future.id)).json() as LiveSimilarResponse;
      expect(insufficient).toMatchObject({ status: "insufficient-reference", channels: [], searches: 0 });
      const [first, concurrent] = await Promise.all([call(reference.id), call(reference.id)]);
      expect(first.status).toBe(200);
      const result = await first.json() as LiveSimilarResponse;
      expect(await concurrent.json()).toEqual(result);
      expect(result).toMatchObject({ status: "complete", format: "over-three-minutes", checkedChannels: 2, reference: { channelId: reference.id, sampledVideos: 4 } });
      expect(result.channels.map((ch) => ch.channelId)).toEqual([match.id]);
      expect(result.channels[0]?.similarity).toBeGreaterThan(80);
      expect(result.channels[0]?.matchedVideos).toBe(4);
      expect(result.searches).toBeGreaterThan(0);
      expect(fake.calls.search).toBe(result.searches);
      expect((await db.query("select channel_id from channels")).rows).toEqual([]);
      expect((await call(reference.id)).status).toBe(200);
      expect(fake.calls.search).toBe(2 * result.searches);
      fixture.fail = { search: [403, "quotaExceeded"] };
      expect((await call(reference.id)).status).toBe(429);
    } finally {
      await db.close();
    }
  });
});
