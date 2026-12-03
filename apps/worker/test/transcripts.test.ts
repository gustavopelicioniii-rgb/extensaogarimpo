import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { json3ToText, pickCaptionTrack, runTranscripts, videosWithoutTranscript, type CaptionSource, type Fetcher } from "../src/jobs/transcripts";

const NOW = new Date("2026-12-03T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const track = (tag: string) => [{ ext: "vtt", url: `https://x/${tag}.vtt` }, { ext: "json3", url: `https://x/${tag}.json3` }];

describe("escolha da legenda", () => {
  it("prefere a manual no idioma do áudio", () => {
    expect(pickCaptionTrack({ "pt-BR": track("pt-man") }, { "pt-orig": track("pt-auto") }, "pt-BR"))
      .toEqual({ language: "pt-BR", kind: "manual", url: "https://x/pt-man.json3" });
  });
  it("em vídeo dublado pega a automática original do idioma do áudio, não a primeira -orig", () => {
    const auto = { "ar-orig": track("ar"), "en-orig": track("en"), en: track("en-tr"), pt: track("pt-tr") };
    expect(pickCaptionTrack({}, auto, "en-US")).toMatchObject({ language: "en", kind: "auto", url: "https://x/en.json3" });
  });
  it("sem idioma conhecido só aceita uma -orig única; tradução automática nunca", () => {
    expect(pickCaptionTrack({}, { "es-orig": track("es"), en: track("en") }, null)).toMatchObject({ language: "es" });
    expect(pickCaptionTrack({}, { "es-orig": track("es"), "ar-orig": track("ar") }, null)).toBeNull();
    expect(pickCaptionTrack({}, { en: track("en"), fr: track("fr") }, "pt")).toBeNull();
    expect(pickCaptionTrack({ live_chat: track("chat") }, {}, "pt")).toBeNull();
  });
  it("cai na legenda manual de outro idioma quando não há nada no idioma do áudio", () => {
    expect(pickCaptionTrack({ en: track("en") }, {}, "pt")).toMatchObject({ language: "en", kind: "manual" });
  });
});

describe("texto da legenda", () => {
  it("junta os trechos, tira [Música] e linhas repetidas", () => {
    const text = json3ToText({ events: [
      { segs: [{ utf8: "[Música]" }] }, { segs: [{ utf8: "Olá" }, { utf8: " pessoal" }] }, { segs: [{ utf8: "\n" }] },
      { segs: [{ utf8: "Olá pessoal" }] }, { segs: [{ utf8: "hoje" }, { utf8: " vamos ver ," }] }, {},
    ] });
    expect(text).toBe("Olá pessoal hoje vamos ver,");
  });
});

describe("rodada de transcrições", () => {
  let db: Db;
  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    await db.query("insert into channels (channel_id, title, status) values ('UCaaaaaaaaaaaaaaaaaaaaaa', 'Canal', 'active')");
    const rows: [string, boolean, number, number][] = [
      ["vidlongo001", false, 900, 1], ["vidlongo002", false, 900, 2], ["vidlongo003", false, 900, 2],
      ["vidshort001", true, 40, 1], ["vidvelho001", false, 900, 30], ["vidmanual01", false, 900, 1],
    ];
    for (const [id, short, dur, days] of rows)
      await db.query("insert into videos (video_id, channel_id, title, published_at, is_short, duration_sec, default_audio_language) values ($1, 'UCaaaaaaaaaaaaaaaaaaaaaa', $1, $2, $3, $4, 'pt')", [id, ago(days), short, dur]);
    await db.query("insert into production_transcripts (video_id, transcript, source) values ('vidmanual01', 'colado à mão', 'manual')");
  });
  afterEach(async () => db.close());

  it("transcreve só os longos recentes sem texto, registra sem legenda e erro, e não repete", async () => {
    const pending = await videosWithoutTranscript(db, { days: 7, limit: 50, now: NOW });
    expect(pending.map(v => v.videoId)).toEqual(["vidlongo001", "vidlongo002", "vidlongo003"]);
    const source: CaptionSource = async id => {
      if (id === "vidlongo002") return { automatic_captions: { en: track("en") } };
      if (id === "vidlongo003") throw new Error("HTTP Error 503: Service Unavailable temporarily");
      return { automatic_captions: { "pt-orig": track("pt") } };
    };
    const fetcher: Fetcher = async () => ({ ok: true, status: 200, json: async () => ({ events: [{ segs: [{ utf8: "Bem-vindos ao canal" }] }] }) });
    const run = await runTranscripts(db, pending, { source, fetcher, pauseMs: 0, concurrency: 2 });
    expect(run).toMatchObject({ done: 3, saved: 1, noCaptions: 1, stoppedEarly: false });
    expect(run.errors).toHaveLength(1);
    const { rows } = await db.query<{ video_id: string; transcript: string; source: string; language: string; caption_kind: string }>(
      "select video_id, transcript, source, language, caption_kind from production_transcripts order by video_id");
    expect(rows).toEqual([
      { video_id: "vidlongo001", transcript: "Bem-vindos ao canal", source: "youtube", language: "pt", caption_kind: "auto" },
      { video_id: "vidmanual01", transcript: "colado à mão", source: "manual", language: null, caption_kind: null },
    ]);
    // Sem legenda não volta; erro passageiro só volta depois de 1 dia.
    expect(await videosWithoutTranscript(db, { days: 7, limit: 50, now: NOW })).toEqual([]);
    await db.query("update transcript_attempts set attempted_at = now() - interval '2 days'");
    expect((await videosWithoutTranscript(db, { days: 7, limit: 50, now: NOW })).map(v => v.videoId)).toEqual(["vidlongo003"]);
  });

  it("para cedo quando o YouTube pede calma", async () => {
    const pending = await videosWithoutTranscript(db, { days: 7, limit: 50, now: NOW });
    const source: CaptionSource = async () => { throw new Error("ERROR: Sign in to confirm you're not a bot"); };
    const run = await runTranscripts(db, [...pending, ...pending], { source, pauseMs: 0, concurrency: 1 });
    expect(run.stoppedEarly).toBe(true);
    expect(run.done).toBe(1);
  });
});
