import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { embedThumbs, resetThumbIndex, similarThumbs, thumbsToEmbed, type Embedder } from "../src/jobs/thumbs";

/** Vetor de teste: direção principal + um pouco de outra, em int8 base64. */
function vec(main: number, mix = 0, other = 1): string {
  const v = new Int8Array(512);
  v[main] = 127;
  if (mix) v[other] = mix;
  return Buffer.from(v.buffer).toString("base64");
}

const NOW = "2026-12-01T00:00:00Z";

describe("miniaturas parecidas", () => {
  let db: Db;
  beforeEach(async () => {
    resetThumbIndex();
    db = await openMemoryDb();
    await migrate(db);
    for (const [id, title] of [["UCaaaaaaaaaaaaaaaaaaaaaa", "Origem"], ["UCbbbbbbbbbbbbbbbbbbbbbb", "Copia"], ["UCcccccccccccccccccccccc", "Outro"]])
      await db.query("insert into channels (channel_id, title, status) values ($1, $2, 'active')", [id, title]);
    const videos: [string, string, number, number | null][] = [
      ["vidorigem01", "UCaaaaaaaaaaaaaaaaaaaaaa", 2_000_000, 9],
      ["vidorigem02", "UCaaaaaaaaaaaaaaaaaaaaaa", 900_000, 2],
      ["vidcopia001", "UCbbbbbbbbbbbbbbbbbbbbbb", 1_500_000, 6],
      ["vidcopia002", "UCbbbbbbbbbbbbbbbbbbbbbb", 300_000, 1],
      ["vidoutro001", "UCcccccccccccccccccccccc", 800_000, 4],
      ["vidpouco001", "UCcccccccccccccccccccccc", 5_000, 1],
    ];
    for (const [id, ch, views, outlier] of videos)
      await db.query("insert into videos (video_id, channel_id, title, published_at, views, outlier, is_short) values ($1, $2, $1, $3, $4, $5, false)", [id, ch, NOW, views, outlier]);
  });
  afterEach(async () => db.close());

  const fake: Embedder = async (items, onLine) => {
    const table: Record<string, string> = {
      vidorigem01: vec(0), vidorigem02: vec(0, 40), vidcopia001: vec(0, 30), vidcopia002: vec(0, 20), vidoutro001: vec(5),
    };
    for (const i of items) await onLine(table[i.id] ? { id: i.id, emb: table[i.id] } : { id: i.id, error: "HTTP Error 404" });
  };

  it("analisa só os de destaque e acha capas parecidas em outros canais, uma por canal", async () => {
    const queue = await thumbsToEmbed(db, { limit: 50 });
    expect(queue).toEqual(["vidorigem01", "vidcopia001", "vidorigem02", "vidoutro001", "vidcopia002"]);
    expect(await embedThumbs(db, [...queue, "vidpouco001"], { embedder: fake })).toEqual({ embedded: 5, errors: 1 });
    expect(await thumbsToEmbed(db, { limit: 50 })).toEqual([]);

    const r = await similarThumbs(db, "vidorigem01", { minSimilarity: 0.9 });
    expect(r.reference?.title).toBe("vidorigem01");
    expect(r.indexed).toBe(5);
    // Do canal Copia só o mais parecido; o próprio canal e a capa diferente ficam de fora.
    expect(r.items.map(i => i.video.videoId)).toEqual(["vidcopia002"]);
    expect(r.items[0]!.similarity).toBeGreaterThan(0.95);

    const famosos = await similarThumbs(db, "vidorigem01", { minSimilarity: 0.9, minViews: 1_000_000 });
    expect(famosos.items.map(i => i.video.videoId)).toEqual(["vidcopia001"]);
    const doCanal = await similarThumbs(db, "vidorigem01", { minSimilarity: 0.9, sameChannel: true });
    expect(doCanal.items.map(i => i.video.videoId)).toEqual(["vidcopia002", "vidorigem02"]);
  });

  it("vídeo fora do índice: calcula o vetor na hora e guarda", async () => {
    await embedThumbs(db, ["vidcopia001"], { embedder: fake });
    const r = await similarThumbs(db, "vidorigem01", { minSimilarity: 0.9, embedder: fake });
    expect(r.items.map(i => i.video.videoId)).toEqual(["vidcopia001"]);
    const { rows } = await db.query("select video_id from thumb_embeddings where embedding is not null order by video_id");
    expect(rows.map(x => (x as { video_id: string }).video_id)).toEqual(["vidcopia001", "vidorigem01"]);
  });
});
