import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RULES } from "@minerador/core";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { registerResearchRoutes } from "../src/server/research";
import { registerWatchRoutes } from "../src/server/watches";
import { claimWatchJob, enqueueDueWatchSearches, enqueueWatchSearch, parseWatchCriteria,
  processWatchQueue, type WatchJob, type WatchYoutubeContext, type WatchYoutubeFactory } from "../src/jobs/watch-searches";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";

// One isolated PostgreSQL engine; all YouTube calls below use fetchImpl mocks.
// No env files, production connections, schedulers or external network calls.
let db: Db, app: Hono, current: Date;
const clock = () => new Date(current);
const C = "UC" + "w".repeat(22), C2 = "UC" + "z".repeat(22);
const V = "abcdefghijk", V2 = "lmnopqrstuv", V3 = "qwertyuiopa";
type Json = Record<string, unknown>;
const request = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => app.request(path, {
  method, headers: { "content-type": "application/json", ...headers }, ...(body == null ? {} : { body: JSON.stringify(body) }),
});
async function createWatch(criteria: Record<string, string> = {}, options: Json = {}) {
  const savedSearchId = randomUUID();
  await db.query("insert into research_saved_searches(id,name,criteria) values($1,$2,$3::jsonb)",
    [savedSearchId, "Carros em inglês", JSON.stringify({ aba: "videos", q: "classic car", language: "en", days: "30", ...criteria })]);
  const res = await request("/api/watch-searches", "POST", { savedSearchId, ...options });
  expect(res.status).toBe(201);
  const { watch } = await res.json() as { watch: { id: string; mode: string } };
  return { id: watch.id, savedSearchId, watch };
}
async function seedChannel(channelId = C, patch: Json = {}) {
  const p = { title: "Classic cars", country: "US", subs: 1000, age: 40, faceless: true, views: 400000, ...patch };
  await db.query(`insert into channels(channel_id,title,country,subs,video_count,total_views,age_days,is_faceless,
    last_video_at,created_at_yt,median_views_long,baseline_sample_long,max_outlier_30d)
    values($1,$2,$3,$4,10,$5,$6,$7,'2026-11-17','2026-10-01',1000,10,12)`,
  [channelId, p.title, p.country, p.subs, p.views, p.age, p.faceless]);
}
async function seedVideo(videoId = V, patch: Json = {}) {
  const p = { channel: C, title: "Classic car restoration", language: "en-US", views: 12000, short: false,
    published: "2026-11-17T10:00:00Z", outlier: 12, pace: 100, ...patch };
  await db.query(`insert into videos(video_id,channel_id,title,default_audio_language,views,is_short,duration_sec,
    published_at,outlier,vph_lifetime,last_refreshed_at) values($1,$2,$3,$4,$5,$6,600,$7,$8,$9,'2026-11-18')`,
  [videoId, p.channel, p.title, p.language, p.views, p.short, p.published, p.outlier, p.pace]);
}
function video(videoId = V, channelId = C, patch: Json = {}) {
  return { id: videoId, snippet: { channelId, title: "Classic car restoration", publishedAt: "2026-11-17T10:00:00Z", defaultAudioLanguage: "en-US", ...patch },
    contentDetails: { duration: "PT10M" }, statistics: { viewCount: "15000", likeCount: "200" } };
}
function channel(channelId = C, country = "US") {
  return { id: channelId, snippet: { title: "Classic cars", country, publishedAt: "2026-10-01T00:00:00Z" },
    statistics: { subscriberCount: "1000", videoCount: "10", viewCount: "400000" } };
}
function mockContext(handler?: (url: URL) => Response | Promise<Response>) {
  const quota = new QuotaManager(db, { ...DEFAULT_RULES, dailyQuota: 100, quotaReserve: 0, dailySearchQuota: 20, searchQuotaReserve: 0 }, clock);
  const fetchMock = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    if (handler) return handler(url);
    if (url.pathname.endsWith("/search")) return Response.json({ items: [{ id: { videoId: V }, snippet: { channelId: C } }] });
    if (url.pathname.endsWith("/videos")) return Response.json({ items: [video()] });
    if (url.pathname.endsWith("/channels")) return Response.json({ items: [channel()] });
    throw new Error("Unexpected mocked endpoint");
  });
  const yt = new YouTubeClient({ apiKey: "test-only-not-a-real-key", quota, fetchImpl: fetchMock as typeof fetch, maxRetries: 0 });
  const ctx: WatchYoutubeContext = { yt, quota, rules: DEFAULT_RULES };
  return { ctx, fetchMock, factory: vi.fn(() => ctx) };
}
const jobs = async () => (await db.query<Json>("select * from research_jobs order by created_at,id")).rows;

beforeAll(async () => { db = await openMemoryDb(); await migrate(db); }, 45000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  current = new Date("2026-11-18T12:00:00Z");
  await db.exec(`delete from research_watch_searches; delete from research_jobs; delete from research_saved_searches;
    delete from channels; delete from youtube_quota_buckets; delete from quota_ledger;`);
  app = new Hono(); registerResearchRoutes(app, db, clock); registerWatchRoutes(app, db, clock);
});

describe("durable watch HTTP contracts", () => {
  it("creates base-only by default; POST run only enqueues, freezes complete criteria, and deduplicates", async () => {
    const criteria = { q: "classic car -toy", country: "US", faceless: "1", maxSubs: "10000", maxAge: "90", minViews: "1000", minPace: "20", gems: "1", unknown: "1", minVideos: "3", sort: "pace" };
    const watch = await createWatch(criteria);
    expect(watch.watch.mode).toBe("base");
    const original = { aba: "videos", language: "en", days: "30", ...criteria };
    const [a, b] = await Promise.all([
      request(`/api/watch-searches/${watch.id}/run`, "POST", { idempotencyKey: "button-1" }),
      request(`/api/watch-searches/${watch.id}/run`, "POST", { idempotencyKey: "button-2" }),
    ]);
    expect(a.status).toBe(202); expect(b.status).toBe(202);
    const first = await a.json() as { job: WatchJob };
    expect(first.job).toMatchObject({ state: "queued", criteria: original, attempts: 0, searchCallsUsed: 0 });
    expect(await jobs()).toHaveLength(1);
    expect((await db.query("select * from research_watch_results")).rows).toHaveLength(0);
    expect((await db.query("select * from youtube_quota_buckets")).rows).toHaveLength(0);
    await db.query("update research_saved_searches set criteria='{}'::jsonb where id=$1", [watch.savedSearchId]);
    expect((await jobs())[0]?.criteria).toEqual(original);
    expect(JSON.stringify(first.job)).not.toMatch(/leaseToken|lease_token|idempotency_key|cursor/);
    const list = await (await request(`/api/research-jobs?watchId=${watch.id}&state=queued`)).json() as { total: number; items: WatchJob[] };
    expect(list.total).toBe(1); expect(list.items[0]?.state).toBe("queued");
  });

  it("validates filters, page budgets, IDs, pagination and explicit config without silently dropping criteria", async () => {
    expect(() => parseWatchCriteria({ aba: "videos", semantic: "car" })).toThrow(/nenhum filtro/);
    expect(() => parseWatchCriteria({ maxSubs: "10", minSubs: "11" })).toThrow();
    expect(() => parseWatchCriteria({ days: "0" })).toThrow();
    expect(() => parseWatchCriteria({ maxAge: "", minViews: "", language: "de-DE" })).not.toThrow();
    const w = await createWatch();
    expect((await request("/api/watch-searches", "POST", { savedSearchId: w.savedSearchId })).status).toBe(409);
    expect((await request(`/api/watch-searches/${w.id}`, "PATCH", { maxPages: 100 })).status).toBe(400);
    expect((await request(`/api/watch-searches/${w.id}/results?limit=101`)).status).toBe(400);
    expect((await request("/api/research-jobs?state=bogus")).status).toBe(400);
    expect((await request("/api/watch-searches", "PATCH", { id: w.id, mode: "youtube", maxPages: 2 })).status).toBe(200);
    expect((await request(`/api/watch-searches/${w.id}/run`, "POST", { idempotencyKey: "a" }, { "Idempotency-Key": "x".repeat(201) })).status).toBe(409);
  });

  it("retains idempotency after completion, marks seen with cutoff and keeps published/discovery dates separate", async () => {
    await seedChannel(); await seedVideo();
    const w = await createWatch();
    const run = await enqueueWatchSearch(db, clock, w.id, "same-request");
    const processed = await processWatchQueue(db, clock, undefined, { enqueueDue: false });
    expect(processed.jobs[0]).toMatchObject({ state: "done", resultCount: 1, newResultCount: 1, mode: "base" });
    expect((await enqueueWatchSearch(db, clock, w.id, "same-request")).job.id).toBe(run.job.id);
    const first = await (await request(`/api/watch-searches/${w.id}/results?unseen=1`)).json() as { total: number; items: Json[] };
    expect(first.total).toBe(1);
    expect(first.items[0]).toMatchObject({ source: "base", publishedAt: "2026-11-17T10:00:00.000Z", firstDiscoveredAt: "2026-11-18T12:00:00.000Z" });
    const before = current.toISOString(); current = new Date(current.getTime() + 60000);
    await seedVideo(V2);
    await enqueueWatchSearch(db, clock, w.id);
    expect((await processWatchQueue(db, clock, undefined, { enqueueDue: false })).jobs[0]).toMatchObject({ resultCount: 2, newResultCount: 1 });
    expect((await request(`/api/watch-searches/${w.id}/seen`, "POST", { before })).status).toBe(200);
    const unseen = await (await request(`/api/watch-searches/${w.id}/results?unseen=1`)).json() as { total: number; items: Json[] };
    expect(unseen.total).toBe(1); expect(unseen.items[0]?.entityId).toBe(V2);
    expect((await request(`/api/watch-searches/${w.id}/seen`, "POST", { before: "2099-01-01T00:00:00Z" })).status).toBe(400);
    await request(`/api/watch-searches/${w.id}/seen`, "POST", { ids: [{ kind: "video", entityId: V2 }] });
    expect((await (await request(`/api/watch-searches/${w.id}/results?unseen=1`)).json() as { total: number }).total).toBe(0);
    const listed = await (await request("/api/watch-searches")).json() as { items: Json[]; notifications: Json[] };
    expect(listed.items[0]?.unseenCount).toBe(0); expect(listed.notifications.length).toBeGreaterThan(0);
    await request(`/api/watch-searches/${w.id}/seen`, "POST", {});
    expect((await (await request("/api/watch-searches")).json() as { notifications: Json[] }).notifications).toHaveLength(0);
  });
});

describe("base matching and persistent queue", () => {
  const restrictiveCriteria: Record<string, string>[] = [
    { language: "de" }, { country: "DE" }, { maxAge: "10" }, { maxSubs: "100" }, { minSubs: "2000" },
    { minViews: "50000" }, { minPace: "200" }, { minVideos: "11" }, { minOutlier: "20" },
    { faceless: "0" }, { since: "2026-11-18T00:00:00Z" }, { q: "classic -car" },
  ];
  it.each(restrictiveCriteria)("retains and enforces each restrictive criterion %j", async criteria => {
    await seedChannel(); await seedVideo();
    await createWatch(criteria);
    expect((await processWatchQueue(db, clock)).jobs[0]).toMatchObject({ state: "done", resultCount: 0 });
  });

  it("uses literal wildcard characters, full text terms and publication windows", async () => {
    await seedChannel(); await seedVideo(V, { title: "Classic 100% car_under" });
    await seedVideo(V2, { title: "Classic 1000 car under" });
    await seedVideo(V3, { title: "Classic 100% car_under", published: "2026-01-01" });
    await seedVideo("future12345", { title: "Classic 100% car_under", published: "2027-01-01" });
    await createWatch({ q: "100% car_under" });
    expect((await processWatchQueue(db, clock)).jobs[0]?.resultCount).toBe(1);
  });

  it("applies every saved filter and literal negative terms without inferring language or facelessness", async () => {
    await seedChannel(); await seedChannel(C2, { faceless: null });
    await seedVideo(); await seedVideo(V2, { title: "Classic car toy", language: "en-US" });
    await seedVideo(V3, { channel: C2, title: "Classic car" });
    await seedVideo("another1234", { language: "de" });
    await seedVideo("short123456", { short: true });
    const w = await createWatch({ q: "classic car -toy", country: "US", faceless: "1", maxSubs: "2000", minSubs: "500", maxAge: "60", minVideos: "5", minViews: "10000", minPace: "50", gems: "1" });
    const unusedFactory = vi.fn(() => null);
    const result = await processWatchQueue(db, clock, unusedFactory);
    expect(result.enqueued).toBe(1); expect(result.jobs[0]).toMatchObject({ state: "done", resultCount: 1 });
    expect(unusedFactory).not.toHaveBeenCalled();
    expect((await (await request(`/api/watch-searches/${w.id}/results`)).json() as { items: Json[] }).items[0]?.entityId).toBe(V);
    expect((await db.query("select * from youtube_quota_buckets")).rows).toHaveLength(0);
    expect(await enqueueDueWatchSearches(db, clock)).toBe(0);
    current = new Date(current.getTime() + 2 * 86400000);
    const schedules = await Promise.all([enqueueDueWatchSearches(db, clock), enqueueDueWatchSearches(db, clock)]);
    expect(schedules.reduce((a, b) => a + b, 0)).toBe(1);
    expect((await jobs()).filter(j => j.state === "queued")).toHaveLength(1);
  });

  it("filters Shorts, unknown audio opt-in, channels with qualifying uploads and caps results visibly", async () => {
    await seedChannel(); await seedVideo(V, { short: true, language: null }); await seedVideo(V2);
    const a = await createWatch({ aba: "shorts", unknown: "1" });
    const b = await createWatch({ aba: "canais", format: "shorts", unknown: "1", minPace: "90", minViews: "300000", minVideos: "5" });
    await processWatchQueue(db, clock, undefined, { maxJobs: 2 });
    expect((await (await request(`/api/watch-searches/${a.id}/results`)).json() as { items: Json[] }).items[0]?.entityId).toBe(V);
    expect((await (await request(`/api/watch-searches/${b.id}/results`)).json() as { items: Json[] }).items[0]?.entityId).toBe(C);
    const c = await createWatch({ language: "", format: "all" }, { maxResults: 1 });
    const r = await processWatchQueue(db, clock);
    expect(r.jobs[0]).toMatchObject({ watchId: c.id, state: "partial", resultCount: 1, warnings: [{ code: "result_limit" }] });
  });

  it("claims atomically, recovers expired leases and terminalizes exhausted attempts", async () => {
    const w = await createWatch({}, { maxAttempts: 2 });
    await enqueueWatchSearch(db, clock, w.id);
    const claims = await Promise.all(Array.from({ length: 8 }, () => claimWatchJob(db, clock)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    const first = claims.find(Boolean)!;
    expect(first.attempts).toBe(1);
    expect(await claimWatchJob(db, clock)).toBeNull();
    current = new Date(current.getTime() + 40000);
    const reclaimed = await claimWatchJob(db, clock);
    expect(reclaimed?.id).toBe(first.id); expect(reclaimed?.leaseToken).not.toBe(first.leaseToken); expect(reclaimed?.attempts).toBe(2);
    current = new Date(current.getTime() + 40000);
    await processWatchQueue(db, clock, undefined, { enqueueDue: false });
    expect((await jobs())[0]).toMatchObject({ state: "failed", error_code: "attempt_limit", lease_token: null });
    expect((await (await request("/api/watch-searches")).json() as { notifications: Json[] }).notifications[0]?.state).toBe("failed");
  });

  it("recovers a checkpointed page, skips another search call and fences the expired owner", async () => {
    const w = await createWatch({}, { mode: "youtube", maxAttempts: 3, maxPages: 1 });
    await enqueueWatchSearch(db, clock, w.id);
    const abandoned = (await claimWatchJob(db, clock))!;
    await db.query(`update research_jobs set cursor=$2::jsonb,pages_used=1,search_calls_used=1 where id=$1`,
      [abandoned.id, JSON.stringify({ pending: [{ videoId: V, channelId: C }] })]);
    current = new Date(current.getTime() + 40000);
    const mock = mockContext();
    const result = await processWatchQueue(db, clock, mock.factory, { enqueueDue: false });
    expect(result.jobs[0]).toMatchObject({ id: abandoned.id, state: "done", attempts: 2, pagesUsed: 1, resultCount: 1, searchCallsUsed: 1, generalUnitsUsed: 2 });
    expect(mock.fetchMock.mock.calls.some(call => String(call[0]).includes("/search?"))).toBe(false);
    expect((await db.query("update research_jobs set state='failed' where id=$1 and lease_token=$2 returning id", [abandoned.id, abandoned.leaseToken])).rows).toHaveLength(0);
    expect(result.jobs[0]?.warnings.map(warning => warning.code)).toContain("lease_recovered");
  });

  it("bounds the number of claimed jobs and prevents cross-upload channel filter matches", async () => {
    await seedChannel(); await seedVideo(); await seedVideo(V2, { short: true, language: "de" });
    await createWatch({ aba: "canais", format: "shorts", language: "en" });
    await createWatch();
    expect((await processWatchQueue(db, clock, undefined, { maxJobs: 1 })).processed).toBe(1);
    expect((await jobs()).filter(j => j.state === "queued")).toHaveLength(1);
    await processWatchQueue(db, clock, undefined, { enqueueDue: false });
    expect((await jobs()).find(j => (j.criteria as Json).aba === "canais")?.result_count).toBe(0);
    await expect(processWatchQueue(db, clock, undefined, { maxJobs: 0 })).rejects.toThrow();
  });

  it("survives tab closure, cancels explicitly, pauses and cascades saved-search deletion with job history", async () => {
    await seedChannel(); await seedVideo();
    const w = await createWatch();
    const a = await enqueueWatchSearch(db, clock, w.id);
    expect((await request(`/api/research-jobs/${a.job.id}/cancel`, "POST")).status).toBe(200);
    expect((await processWatchQueue(db, clock, undefined, { enqueueDue: false })).processed).toBe(0);
    await enqueueWatchSearch(db, clock, w.id);
    expect((await request(`/api/watch-searches/${w.id}`, "PATCH", { enabled: false })).status).toBe(200);
    expect((await jobs()).every(j => j.state === "cancelled")).toBe(true);
    expect((await request(`/api/watch-searches/${w.id}/run`, "POST")).status).toBe(409);
    await request(`/api/watch-searches/${w.id}`, "PATCH", { enabled: true });
    const last = await enqueueWatchSearch(db, clock, w.id);
    // No HTTP session/polling is retained by the queue.
    app = new Hono(); registerResearchRoutes(app, db, clock); registerWatchRoutes(app, db, clock);
    expect((await processWatchQueue(db, clock, undefined, { enqueueDue: false })).jobs[0]?.state).toBe("done");
    await enqueueWatchSearch(db, clock, w.id);
    await request(`/api/research-saved/${w.savedSearchId}`, "DELETE");
    const remaining = await jobs();
    expect(remaining.find(j => j.id === last.job.id)?.state).toBe("done");
    expect(remaining.some(j => j.state === "cancelled")).toBe(true);
    expect(remaining.every(j => j.watch_id == null)).toBe(true);
    expect((await db.query("select * from research_watch_results")).rows).toHaveLength(0);
  });
});

describe("explicit mock-only external collection", () => {
  it("refuses missing authorized context and never uses saved fonte as authorization", async () => {
    const w = await createWatch({ fonte: "youtube" }, { mode: "youtube" });
    const r = await processWatchQueue(db, clock);
    expect(r.jobs[0]).toMatchObject({ watchId: w.id, state: "failed", errorCode: "external_context_required", searchCallsUsed: 0 });
    expect((await db.query("select * from youtube_quota_buckets")).rows).toHaveLength(0);
  });

  it("pages within budget, records costs/origin and deduplicates hits and repeated jobs", async () => {
    const w = await createWatch({}, { mode: "youtube", maxPages: 2 });
    const mock = mockContext(url => {
      if (url.pathname.endsWith("/search")) return Response.json({ items: [{ id: { videoId: V }, snippet: { channelId: C } }, { id: { videoId: V }, snippet: { channelId: C } }], nextPageToken: url.searchParams.has("pageToken") ? undefined : "next" });
      if (url.pathname.endsWith("/videos")) return Response.json({ items: [video()] });
      return Response.json({ items: [channel()] });
    });
    const result = await processWatchQueue(db, clock, mock.factory);
    expect(result.jobs[0]).toMatchObject({ state: "done", pagesUsed: 2, resultCount: 1, newResultCount: 1, searchCallsUsed: 2, generalUnitsUsed: 4 });
    expect(mock.fetchMock).toHaveBeenCalledTimes(6);
    const results = await (await request(`/api/watch-searches/${w.id}/results`)).json() as { items: Json[] };
    expect(results.items[0]).toMatchObject({ source: "youtube", latestSource: "youtube", publishedAt: "2026-11-17T10:00:00.000Z" });
    await enqueueWatchSearch(db, clock, w.id);
    expect((await processWatchQueue(db, clock, mock.factory, { enqueueDue: false })).jobs[0]?.newResultCount).toBe(0);
    expect((await db.query("select * from channels")).rows).toHaveLength(0);
  });

  it("preserves partial results/cursor and emits in-app warnings on quota exhaustion", async () => {
    const w = await createWatch({}, { mode: "youtube", maxPages: 3 });
    const mock = mockContext(url => {
      if (url.pathname.endsWith("/search")) return url.searchParams.has("pageToken")
        ? Response.json({ error: { message: "do not persist key=secret", errors: [{ reason: "quotaExceeded" }] } }, { status: 403 })
        : Response.json({ items: [{ id: { videoId: V }, snippet: { channelId: C } }], nextPageToken: "next" });
      if (url.pathname.endsWith("/videos")) return Response.json({ items: [video()] });
      return Response.json({ items: [channel()] });
    });
    const result = await processWatchQueue(db, clock, mock.factory);
    expect(result.jobs[0]).toMatchObject({ state: "partial", errorCode: "quota_exceeded", resultCount: 1, searchCallsUsed: 2 });
    expect((await jobs())[0]?.cursor).toMatchObject({ pageToken: "next", reservedPage: true });
    const notices = await (await request("/api/watch-searches")).json() as { notifications: Json[] };
    expect(notices.notifications[0]).toMatchObject({ watchId: w.id, state: "partial", newResults: 1 });
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("applies language/country/format/age/faceless metrics after hydration instead of trusting search relevance", async () => {
    await seedChannel();
    await createWatch({ q: "classic car -toy", country: "US", maxAge: "60", minSubs: "500", maxSubs: "2000", faceless: "1", minOutlier: "5", minPace: "10", minVideos: "5" }, { mode: "youtube" });
    const mock = mockContext(url => {
      if (url.pathname.endsWith("/search")) return Response.json({ items: [V, V2, V3].map(videoId => ({ id: { videoId }, snippet: { channelId: C } })) });
      if (url.pathname.endsWith("/videos")) return Response.json({ items: [video(), video(V2, C, { defaultAudioLanguage: "de" }), video(V3, C, { title: "Classic car toy" })] });
      return Response.json({ items: [channel()] });
    });
    const result = await processWatchQueue(db, clock, mock.factory);
    expect(result.jobs[0]).toMatchObject({ state: "done", resultCount: 1 });
    expect(result.jobs[0]?.warnings.map(w => w.code)).toContain("faceless_known_only");
    const searchUrl = new URL(String(mock.fetchMock.mock.calls[0]![0]));
    expect(searchUrl.searchParams.get("videoDuration")).toBeNull();
  });

  it("stops at page cap and retries an interrupted page without spending another distinct-page slot", async () => {
    const w = await createWatch({}, { mode: "youtube", maxPages: 1 });
    let failed = false;
    const mock = mockContext(url => {
      if (url.pathname.endsWith("/search")) {
        if (!failed) { failed = true; return Response.json({}, { status: 503 }); }
        return Response.json({ items: [{ id: { videoId: V }, snippet: { channelId: C } }], nextPageToken: "next" });
      }
      if (url.pathname.endsWith("/videos")) return Response.json({ items: [video()] });
      return Response.json({ items: [channel()] });
    });
    expect((await processWatchQueue(db, clock, mock.factory)).jobs[0]).toMatchObject({ state: "queued", attempts: 1, pagesUsed: 1 });
    current = new Date(current.getTime() + 16000);
    const result = await processWatchQueue(db, clock, mock.factory, { enqueueDue: false });
    expect(result.jobs[0]).toMatchObject({ state: "partial", attempts: 2, pagesUsed: 1, resultCount: 1, searchCallsUsed: 2 });
    expect(result.jobs[0]?.warnings.map(warning => warning.code)).toContain("page_limit");
    expect((await (await request(`/api/watch-searches/${w.id}/results`)).json() as { total: number }).total).toBe(1);
  });

  it("bounds worker runtime and persists timeouts without leaving unhandled reads or leases", async () => {
    await createWatch({}, { mode: "youtube", maxAttempts: 1, timeoutSeconds: 1 });
    const factory: WatchYoutubeFactory = () => new Promise(() => undefined);
    const started = performance.now();
    const result = await processWatchQueue(db, clock, factory, { maxRuntimeMs: 350 });
    expect(performance.now() - started).toBeLessThan(1500);
    expect(result.jobs[0]).toMatchObject({ state: "failed", errorCode: "timeout", leaseUntil: null });
    expect((await jobs())[0]?.lease_token).toBeNull();
  });

  it("fences a cancelled running worker before any late hydration or result write", async () => {
    const w = await createWatch({}, { mode: "youtube" });
    let release!: (value: Response) => void;
    let entered!: () => void;
    const called = new Promise<void>(r => { entered = r; });
    const pending = new Promise<Response>(r => { release = r; });
    const mock = mockContext(() => { entered(); return pending; });
    const processing = processWatchQueue(db, clock, mock.factory);
    await called;
    const j = (await jobs())[0]!;
    await request(`/api/research-jobs/${String(j.id)}/cancel`, "POST");
    release(Response.json({ items: [{ id: { videoId: V }, snippet: { channelId: C } }] }));
    await processing;
    expect(mock.fetchMock).toHaveBeenCalledTimes(1);
    expect((await jobs())[0]?.state).toBe("cancelled");
    expect((await db.query("select * from research_watch_results where watch_id=$1", [w.id])).rows).toHaveLength(0);
  });
});
