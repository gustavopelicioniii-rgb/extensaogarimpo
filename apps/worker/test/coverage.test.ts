import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIO_METADATA_SOURCE, audioMetadataAssessment, currentChannelAssessments, listChannelAssessments,
  recordChannelAssessments, summarizeAudioMetadata,
  type AssessmentInput, type AudioMetadataVideo } from "../src/db/assessment-repo";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate, MIGRATIONS_DIR } from "../src/db/migrate";
import { registerCoverageRoutes, type AssessmentHistoryResponse, type CoverageReport, type ManualAssessmentResponse } from "../src/server/coverage";
import { assessStoredAudioMetadata } from "../src/jobs/metadata-assessments";

const now = new Date("2026-11-18T12:00:00Z");
const id = (char: string) => "UC" + char.repeat(22);
const video = (num: number) => `v${String(num).padStart(10, "0")}`;
const inferred = (overrides: Partial<AssessmentInput> = {}): AssessmentInput => ({
  facet: "faceless", value: true, status: "inferred", source: "channel_classifier", method: "thumbnails",
  model: "fake-model", assessedAt: now.toISOString(), confidence: 0.9, reason: "Hipótese pela amostra de capas.",
  evidence: [{ kind: "thumbnail", source: "youtube.video.thumbnail", videoId: video(1) }], ...overrides,
});

describe("cobertura e diário de evidências", () => {
  let db: Db;
  let app: Hono;
  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    await db.query(`insert into channels(channel_id,title,added_at,last_refreshed_at) values
      ($1,'História sem apresentador','2026-11-17T10:00:00Z','2026-11-18T10:00:00Z'),
      ($2,'Carros e máquinas','2026-11-16T10:00:00Z',null),
      ($3,'Canal sem amostra','2026-10-01T10:00:00Z','2026-10-01T10:00:00Z')`, [id("a"), id("b"), id("c")]);
    await db.query(`insert into videos(video_id,channel_id,title,published_at,default_audio_language,live_status) values
      ($1,$5,'Empire','2026-11-17T10:00:00Z','en-US','none'),
      ($2,$5,'Forgotten empire','2026-11-16T10:00:00Z','en-GB','none'),
      ($3,$6,'English title about cars','2026-11-17T10:00:00Z',null,'none'),
      ($4,$6,'Car archive','2026-11-16T10:00:00Z',null,null)`, [video(1), video(2), video(3), video(4), id("a"), id("b")]);
    app = new Hono();
    registerCoverageRoutes(app, db, () => now);
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Chamada externa proibida no teste."); }));
  });
  afterEach(async () => { vi.unstubAllGlobals(); await db.close(); });
  const post = (body: unknown) => app.request("/api/assessments/manual", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  it("aproveita metadados existentes sem custo e repete sem duplicar avaliações", async()=>{
    expect(await assessStoredAudioMetadata(db,()=>now)).toMatchObject({channels:3,recorded:3,externalCalls:0,audioAnalyzed:false,withDeclaredAudioConsensus:1});
    expect(await assessStoredAudioMetadata(db,()=>now)).toMatchObject({recorded:0,unchanged:3});
    expect((await currentChannelAssessments(db,id("a"))).find(a=>a.facet==="language")).toMatchObject({value:"en",status:"inferred",method:"audio_metadata"});
  });
  const manual = (extra: Record<string, unknown> = {}) => ({ channelId: id("a"), facet: "faceless", value: false,
    reason: "Conferi a presença de apresentador no vídeo salvo.", reviewedBy: "revisor-local", confidence: 0.95,
    evidence: [{ kind: "video", source: "manual.video_review", videoId: video(1), startSec: 10, endSec: 50 }], ...extra });

  it("retorna cards reais e contadores conciliáveis com a população, sem gasto nem IA", async () => {
    await recordChannelAssessments(db, id("a"), [inferred()]);
    await db.query("update channels set ai_language='en',default_language='en',country='US' where channel_id=$1", [id("b")]);
    const response = await app.request("/api/coverage?limit=1");
    expect(response.status).toBe(200);
    const report = await response.json() as CoverageReport;
    expect(report.totals).toMatchObject({ channels: 3, videos: 4, channelsWithAssessments: 1,
      channelsWithKnownAudioMetadata: 1, videosWithAudioMetadata: 2, channelsWithVideoEvidence: 0, audioAnalyzed: 0 });
    expect(report.byFaceless).toEqual({ verifiedFaceless: 0, verifiedWithPresenter: 0, inferredFaceless: 1, inferredWithPresenter: 0, unknown: 2 });
    expect(report.byLanguage).toEqual([
      { language: "en", channels: 1, videos: 2, source: AUDIO_METADATA_SOURCE },
      { language: "unknown", channels: 2, videos: 2, source: AUDIO_METADATA_SOURCE },
    ]);
    expect(report.channels[0]).toMatchObject({ channelId: id("a"), title: "História sem apresentador",
      faceless: { value: true, status: "inferred", method: "thumbnails", confidence: 0.9 },
      audioLanguage: { value: "en", sampleSize: 2, knownSamples: 2, source: AUDIO_METADATA_SOURCE, audioVerified: false } });
    expect(report.channels[0]!.gaps).toContain("missing_video_evidence");
    expect(report.pagination).toEqual({ offset: 0, limit: 1, total: 3, nextOffset: 1 });
    expect(report.gaps.find(g => g.code === "missing_audio_metadata")!.channels).toBe(2);
    expect(report.dates.oldestDiscoveredAt).toBe("2026-10-01T10:00:00.000Z");
    const next = await (await app.request("/api/coverage?limit=1&offset=1")).json() as CoverageReport;
    expect(next.channels[0]!.audioLanguage.value).toBeNull(); // país, título e IA não viram áudio
    expect(globalThis.fetch).not.toHaveBeenCalled();
    for (const table of ["quota_ledger", "youtube_quota_buckets", "ai_usage"])
      expect((await db.query(`select count(*)::int as n from ${table}`)).rows[0]).toEqual({ n: 0 });
  });

  it("mantém revisão manual efetiva após IA, preserva trilha e libera para a última hipótese automática", async () => {
    const [first] = await recordChannelAssessments(db, id("a"), [inferred()]);
    const response = await post(manual());
    expect(response.status).toBe(201);
    const body = await response.json() as ManualAssessmentResponse;
    expect(body.item).toMatchObject({ facet: "faceless", value: false, status: "verified", method: "manual_review", model: null,
      reason: "Conferi a presença de apresentador no vídeo salvo.", reviewedBy: "revisor-local", assessedAt: now.toISOString() });
    await recordChannelAssessments(db, id("a"), [inferred({ value: true, assessedAt: "2026-10-01T00:00:00Z" })]);
    expect((await currentChannelAssessments(db, id("a")))[0]!.id).toBe(body.item.id);
    const stored = await listChannelAssessments(db, id("a"));
    expect(stored.at(-1)!.id).toBe(first!.id);
    expect(stored).toHaveLength(3);
    const release = await post(manual({ value: null, action: "release", evidence: [], reason: "Liberei a decisão para a avaliação automática." }));
    expect(release.status).toBe(201);
    expect(await release.json()).toMatchObject({ item: { status: "released", method: "manual_release", value: null }, current: { value: true, method: "thumbnails" } });
    const cached = (await db.query("select is_faceless,faceless_source from channels where channel_id=$1", [id("a")])).rows[0];
    expect(cached).toEqual({ is_faceless: true, faceless_source: "ai" });
    expect(await listChannelAssessments(db, id("a"))).toHaveLength(4);
  });

  it("nota/capa manual não vira vídeo analisado; revisão nula mantém indeterminação até liberação", async () => {
    const r = await post(manual({ evidence: [], value: true }));
    expect(await r.json()).toMatchObject({ item: { value: true, status: "inferred", confidence: 0.95 } });
    const unknown = await post(manual({ value: null, evidence: [] }));
    expect(await unknown.json()).toMatchObject({ item: { value: null, status: "unknown", confidence: null } });
    await recordChannelAssessments(db, id("a"), [inferred()]);
    expect((await currentChannelAssessments(db, id("a")))[0]!.value).toBeNull();
    const report = await (await app.request("/api/coverage")).json() as CoverageReport;
    expect(report.byFaceless.unknown).toBe(3);
    expect(report.totals.channelsWithVideoEvidence).toBe(0);
  });

  it("valida motivo, responsável, atributos, JSON, intervalo, canal e vídeo pertencente", async () => {
    for (const body of [manual({ reason: " " }), manual({ reviewedBy: "" }), manual({ value: "true" }),
      manual({ field: "extra" }), manual({ value: true, action: "release" }),
      manual({ evidence: [{ kind: "video", source: "manual", videoId: video(3), startSec: 0 }] }),
      manual({ evidence: [{ kind: "video", source: "manual", videoId: video(1) }] })]) {
      expect((await post(body)).status).toBe(400);
    }
    expect((await post(manual({ channelId: id("z") }))).status).toBe(404);
    expect((await app.request("/api/assessments/manual", { method: "POST", body: "{" })).status).toBe(400);
    for (const url of ["/api/coverage?limit=0", "/api/coverage?since=bad", "/api/coverage?since=2026-11-18T00:00:00Z&until=2026-11-01T00:00:00Z", "/api/assessments?channelId=bad", "/api/assessments?channelId=" + id("a") + "&beforeId=-1"])
      expect((await app.request(url)).status).toBe(400);
    expect((await app.request("/api/assessments?channelId=" + id("z"))).status).toBe(404);
    expect(await listChannelAssessments(db, id("a"))).toHaveLength(0);
  });

  it("revisão de idioma exige metadado correspondente, com fonte explícita, sem promover para áudio analisado", async () => {
    expect((await post(manual({ facet: "language", value: "en", evidence: [] }))).status).toBe(400);
    expect((await post(manual({ facet: "language", value: "de", evidence: [{ kind: "video_metadata", source: AUDIO_METADATA_SOURCE,
      field: "default_audio_language", videoId: video(1) }] }))).status).toBe(400);
    const r = await post(manual({ facet: "language", value: "en", evidence: [{ kind: "video_metadata", source: AUDIO_METADATA_SOURCE,
      field: "default_audio_language", videoId: video(1), value: "en-US" }] }));
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ item: { facet: "language", value: "en", status: "inferred", source: AUDIO_METADATA_SOURCE } });
  });

  it("nicho manual atualiza a projeção e pagina histórico sem mudar o valor efetivo", async () => {
    await recordChannelAssessments(db, id("a"), [inferred()]);
    expect((await post(manual({ facet: "niche", value: "História antiga", evidence: [] }))).status).toBe(201);
    const r = await (await app.request("/api/assessments?channelId=" + id("a") + "&limit=1")).json() as AssessmentHistoryResponse;
    expect(r.current.faceless!.value).toBe(true);
    expect(r.current.niche!.value).toBe("História antiga");
    expect(r.items).toHaveLength(1);
    expect(r.nextBeforeId).toBe(r.items[0]!.id);
    const next = await (await app.request(`/api/assessments?channelId=${id("a")}&limit=1&beforeId=${r.nextBeforeId}`)).json() as AssessmentHistoryResponse;
    expect(next.items[0]!.facet).toBe("faceless");
    expect(next.nextBeforeId).toBeNull();
    expect(next.current.niche!.value).toBe("História antiga");
    expect((await db.query("select n.name from channels c join niches n on n.id=c.niche_id where c.channel_id=$1", [id("a")])).rows[0]).toEqual({ name: "História antiga" });
  });

  it("recorte por descoberta, datas, conhecidos/desconhecidos e catálogo vazio mantém os denominadores", async () => {
    const response = await app.request("/api/coverage?since=2026-11-17T00:00:00Z");
    const report = await response.json() as CoverageReport;
    expect(report.totals.channels).toBe(1);
    expect(report.totals.videos).toBe(2);
    expect(report.byLanguage.reduce((sum, g) => sum + g.channels, 0)).toBe(1);
    expect(report.byLanguage.reduce((sum, g) => sum + g.videos, 0)).toBe(2);
    const empty = await (await app.request("/api/coverage?until=2000-01-01T00:00:00Z")).json() as CoverageReport;
    expect(empty.totals.channels).toBe(0);
    expect(empty.channels).toEqual([]);
    expect(empty.pagination.nextOffset).toBeNull();
    expect(empty.dates.oldestAssessmentAt).toBeNull();
  });

  it("não aceita confirmação por texto/capa nem idioma inferido por títulos no repositório", async () => {
    await expect(recordChannelAssessments(db, id("a"), [inferred({ method: "titles_only" })])).rejects.toThrow();
    await expect(recordChannelAssessments(db, id("a"), [inferred({ status: "verified" })])).rejects.toThrow();
    await expect(recordChannelAssessments(db, id("a"), [inferred({ facet: "language", value: "en" })])).rejects.toThrow();
    expect(await listChannelAssessments(db, id("a"))).toHaveLength(0);
  });

  it("migration conserva todas as colunas legadas e importa apenas inferência/indeterminação", async () => {
    // Simula instalação anterior: remove somente a nova tabela no banco descartável deste teste.
    await db.exec("drop table channel_assessments");
    await db.query(`update channels set is_faceless=true,faceless_confidence=0.95,faceless_source='manual',
      ai_language='en',ai_model='legacy-model',ai_classified_at='2026-10-10T00:00:00Z' where channel_id=$1`, [id("b")]);
    const before = (await db.query("select * from channels order by channel_id")).rows;
    const migration = readFileSync(join(MIGRATIONS_DIR, "20261124000004_channel_assessments.sql"), "utf8");
    await db.exec(migration);
    await db.exec(migration); // retry não duplica o histórico legado
    expect((await db.query("select * from channels order by channel_id")).rows).toEqual(before);
    const history = await listChannelAssessments(db, id("b"));
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ facet: "faceless", value: true, method: "legacy_import", status: "inferred", model: "legacy-model" }),
      expect.objectContaining({ facet: "language", value: null, method: "legacy_import", status: "unknown" }),
    ]));
    expect(history).toHaveLength(2);
    await recordChannelAssessments(db, id("b"), [inferred({ value: false, evidence: [] })]);
    expect((await currentChannelAssessments(db, id("b"))).find(a => a.facet === "faceless")).toMatchObject({ value: true, method: "legacy_import" });
    const report = await (await app.request("/api/coverage")).json() as CoverageReport;
    expect(report.byFaceless.verifiedFaceless).toBe(0);
    expect(report.channels.find(c => c.channelId === id("b"))!.gaps).toContain("legacy_faceless");
    expect(report.channels.find(c => c.channelId === id("b"))!.audioLanguage.value).toBeNull();
  });
});

describe("idioma por metadados locais", () => {
  const row = (num: number, language: string | null, live_status: string | null = "none"): AudioMetadataVideo => ({
    video_id: video(num), published_at: "2026-11-17T00:00:00Z", default_audio_language: language, description: null, live_status,
  });
  it("aceita live_status none e null, exclui live/upcoming/futuro, normaliza regiões e preserva fonte", () => {
    const rows = [row(1, "de-DE"), row(2, "de-AT", null), row(3, "ru", "live"), row(4, "pt", "upcoming"),
      { ...row(5, "es"), published_at: "2026-12-01T00:00:00Z" }];
    expect(summarizeAudioMetadata(rows, now)).toMatchObject({ value: "de", sampleSize: 2, knownSamples: 2,
      source: AUDIO_METADATA_SOURCE, method: "audio_metadata", status: "inferred", audioVerified: false, counts: { de: 2 } });
    expect(audioMetadataAssessment(rows, now)).toMatchObject({ value: "de", model: null, method: "audio_metadata" });
  });
  it("não decide com um único metadado, códigos inválidos ou idiomas divergentes", () => {
    expect(summarizeAudioMetadata([row(1, "en")], now).value).toBeNull();
    expect(summarizeAudioMetadata([row(1, "en"), row(2, "de")], now).value).toBeNull();
    expect(summarizeAudioMetadata([row(1, "english"), row(2, "und"), row(3, null)], now).knownSamples).toBe(0);
    expect(summarizeAudioMetadata([row(1, "en"), row(2, "en"), row(3, null), row(4, null), row(5, null)], now).value).toBeNull();
  });
});
