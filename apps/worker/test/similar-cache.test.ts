import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { similarCounts, similarityIndex } from "../src/jobs/similar";

describe("índice de semelhança em cache", () => {
  it("pedidos simultâneos dividem uma montagem, e as contagens aceitam o índice anterior enquanto a base muda", async () => {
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
    await Promise.all([similarCounts(db, ["UC1"], 0.1), similarCounts(db, ["UC2"], 0.1), similarityIndex(db)]);
    expect(builds).toBe(1);
    await add("UC3", "Receitas de bolo");
    // As contagens respondem na hora com o índice anterior (UC3 ainda não está nele).
    expect((await similarCounts(db, ["UC3"], 0.1)).get("UC3")).toBe(0);
    expect(builds).toBe(1);
    // A busca explícita de parecidos espera o índice novo.
    expect((await similarityIndex(db)).vectors.has("UC3")).toBe(true);
    expect(builds).toBe(2);
    await db.close();
  });
});
