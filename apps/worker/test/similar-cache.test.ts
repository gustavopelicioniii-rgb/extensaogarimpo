import { cosine, type SparseVector } from "@minerador/core";
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { countSimilar, refreshSimilarCounts, similarityIndex } from "../src/jobs/similar";

describe("índice de semelhança", () => {
  it("pedidos simultâneos dividem uma montagem, refeita quando a base muda", async () => {
    const db = await openMemoryDb();
    await migrate(db);
    const add = (id: string, title: string) =>
      db.query("insert into channels (channel_id, title, status, added_at) values ($1, $2, 'active', now())", [id, title]);
    await add("UC1", "Histórias de terror narradas");
    await add("UC2", "Histórias de terror animadas");
    let builds = 0;
    const query = db.query.bind(db);
    db.query = ((sql: string, params?: unknown[]) => {
      if (/string_agg/.test(sql)) builds++;
      return query(sql, params);
    }) as typeof db.query;
    await Promise.all([similarityIndex(db), similarityIndex(db)]);
    expect(builds).toBe(1);
    await add("UC3", "Receitas de bolo");
    expect((await similarityIndex(db)).vectors.has("UC3")).toBe(true);
    expect(builds).toBe(2);
    await db.close();
  });

  it("grava a contagem dos canais ativos e só mexe nos que mudaram", async () => {
    const db = await openMemoryDb();
    await migrate(db);
    const add = (id: string, title: string, status = "active") =>
      db.query("insert into channels (channel_id, title, status, added_at) values ($1, $2, $3, now())", [id, title, status]);
    await add("UC1", "Histórias de terror narradas");
    await add("UC2", "Histórias de terror animadas");
    await add("UC3", "Receitas de bolo");
    await add("UC4", "Histórias de terror antigas", "gone");
    const now = new Date("2026-12-17T12:00:00Z");
    expect(await refreshSimilarCounts(db, 0.1, now)).toEqual({ channels: 3, changed: 3 });
    const { rows } = await db.query<{ n: number | null }>("select similar_count as n from channels order by channel_id");
    expect(rows.map((r) => r.n)).toEqual([1, 1, 0, null]);
    expect(await refreshSimilarCounts(db, 0.1, now)).toEqual({ channels: 3, changed: 0 });
    await db.close();
  });

  it("a contagem pelo índice invertido é igual à comparação par a par", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const vectors = new Map<string, SparseVector>();
    for (let i = 0; i < 60; i++) {
      const v = new Map<string, number>();
      for (let t = 0; t < 12; t++) v.set(`t${Math.floor(random() * 40)}`, random());
      const norm = Math.hypot(...v.values());
      vectors.set(`UC${i}`, new Map([...v].map(([k, x]) => [k, x / norm])));
    }
    const counts = countSimilar(vectors, 0.3);
    for (const [id, v] of vectors) {
      expect(counts.get(id)).toBe([...vectors].filter(([other, w]) => other !== id && cosine(v, w) >= 0.3).length);
    }
  });
});
