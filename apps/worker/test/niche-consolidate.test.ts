import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { consolidateNiches, listNiches, upsertNiche } from "../src/db/discovery-repo";

describe("junção de nichos no catálogo", () => {
  it("move canais para o nicho-mãe, guarda o nome antigo no subnicho e apaga o nicho antigo", async () => {
    const db = await openMemoryDb();
    await migrate(db);
    const gta = await upsertNiche(db, "gta6");
    const gta2 = await upsertNiche(db, "GTA 6");
    const terror = await upsertNiche(db, "Histórias de terror");
    await db.query("insert into channels (channel_id, title, status, niche_id, subniche) values ('UC1','A','active',$1,null), ('UC2','B','active',$2,'Mods'), ('UC3','C','active',$3,'Lendas')", [gta, gta2, terror]);
    const dry = await consolidateNiches(db, true);
    expect(dry.map((m) => [m.from, m.to])).toEqual(expect.arrayContaining([["gta6", "Games"], ["GTA 6", "Games"]]));
    expect((await listNiches(db)).length).toBe(3);
    await consolidateNiches(db);
    expect((await listNiches(db)).map((n) => n.name).sort()).toEqual(["Games", "Histórias de terror"]);
    const { rows } = await db.query<{ channel_id: string; niche: string; subniche: string }>(
      "select c.channel_id, n.name as niche, c.subniche from channels c join niches n on n.id = c.niche_id order by 1");
    expect(rows).toEqual([
      { channel_id: "UC1", niche: "Games", subniche: "gta6" },
      { channel_id: "UC2", niche: "Games", subniche: "Mods" },
      { channel_id: "UC3", niche: "Histórias de terror", subniche: "Lendas" },
    ]);
    await db.close();
  });
});
