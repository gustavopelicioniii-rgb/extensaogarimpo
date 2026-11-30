import { DEFAULT_RULES } from "@minerador/core";
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { claimPilotDay, readDiscoveryPilot, recordPilotSimilar, startDiscoveryPilot } from "../src/db/discovery-pilot-repo";
import { pilotQueries, retryPilotClassification, runDiscoveryPilot } from "../src/jobs/discovery-pilot";
import { rescueCandidates } from "../src/jobs/discover";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube } from "./fake-youtube";

const day = "2026-11-30";
const now = new Date(day + "T15:00:00Z");
const channelId = "UC" + "a".repeat(22);

describe("piloto de descoberta", () => {
  it("planeja 10 buscas por idioma, sem duplicar termos, e dá prioridade a referências", () => {
    const seeds = ["pt", "en"].flatMap(language => Array.from({ length: 7 }, (_, i) => ({
      channelId: channelId + i, language: language as "pt" | "en", title: `Search example ${i}`, topic: "Teste",
    })));
    const queries = pilotQueries(day, seeds);
    expect(queries).toHaveLength(20);
    for (const language of ["pt", "en"]) {
      const lane = queries.filter(q => q.language === language);
      expect(lane).toHaveLength(10);
      expect(lane.filter(q => q.seedId)).toHaveLength(5);
      expect(new Set(lane.map(q => q.query)).size).toBe(10);
    }
    expect(pilotQueries(day, [])).toHaveLength(20);
    expect(pilotQueries("2026-12-01", [])).not.toEqual(pilotQueries(day, []));
  });

  it("usa a reserva, registra repetidos, promove só uma vez e permite repescar similares", async () => {
    const db = await openMemoryDb();
    try {
      await migrate(db);
      const fake = fakeYouTube({ channels: [{
        id: channelId, title: "Documentários de engenharia", subs: 1000, views: 60_000,
        createdAt: "2026-11-20T15:00:00Z",
        videos: [{ id: "pilotvid001", title: pilotQueries(day, []).map(row => row.query).join(" "), publishedAt: "2026-11-25T15:00:00Z", duration: "PT15M", views: 45_000, audioLanguage: "pt" }],
      }] });
      const quota = new QuotaManager(db, { ...DEFAULT_RULES, dailySearchQuota: 31 }, () => now);
      const yt = new YouTubeClient({ apiKey: "test", quota, fetchImpl: fake.fetchImpl });
      const context = { db, yt, quota, rules: DEFAULT_RULES, clock: () => now };
      expect(await runDiscoveryPilot(context)).toBe(false);
      await startDiscoveryPilot(db, day);
      await startDiscoveryPilot(db, "2026-12-01");
      const outcomes = await Promise.all([
        runDiscoveryPilot(context),
        runDiscoveryPilot(context),
      ]);
      expect(outcomes.filter(Boolean)).toHaveLength(1);
      expect(fake.calls.search).toBe(6);
      expect(await claimPilotDay(db, "2026-12-07", now)).toBe(false);

      const similar = "UC" + "b".repeat(22);
      await recordPilotSimilar(db, day, now, channelId, [{
        channel_id: similar, channel_title: "Canal próximo", channel_subs: 1200,
        channel_created_at: "2026-11-21T15:00:00Z", video_id: "pilotvid002", video_title: "Exemplo",
        video_views: 15_000, video_published_at: "2026-11-25T15:00:00Z",
        decision: "skipped", reason: "Similaridade de 75%", score: 0.75,
      }]);
      expect(await rescueCandidates(db, { now, minSeenViews: 10_000, limit: 5, maxAgeDays: 365 }))
        .toContainEqual({ channel_id: similar, niche_id: null });
      const read = await readDiscoveryPilot(db, day, true, now);
      expect(read).toMatchObject({ startedDay: day, endsBefore: "2026-12-07" });
      expect(read.rounds[0]).toMatchObject({ searches: 6, status: "partial", candidates: 1, approved: 1, added: 1 });
      expect(read.rounds[0]?.duplicates).toBeGreaterThan(0);
      expect(read.segments.map(s => s.language)).toEqual(expect.arrayContaining(["pt", "en"]));
      expect(read.queue.map(item => item.channelId)).toContain(similar);
      expect(read.rounds[0]?.classificationNote).toBeNull();
      expect(await retryPilotClassification(db, () => now, async () => null)).toBe(false);
      await db.query("update discovery_pilot_rounds set classification_note=$1 where day=$2", ["Falha anterior", day]);
      const retried = await retryPilotClassification(db, () => now, async () => null);
      expect(retried).toBe(true);
      expect(fake.calls.search).toBe(6);
      expect((await readDiscoveryPilot(db, day, true, now)).rounds[0]?.classifying).toBe(false);
    } finally {
      await db.close();
    }
  });
});
