import { describe, expect, it } from "vitest";
import { auditChannelLabel } from "@minerador/core";
import { channelsForLabelAudit } from "../src/db/ai-repo";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { upsertNiche } from "../src/db/discovery-repo";

describe("auditoria de rótulos no banco", () => {
  it("lê os rótulos com os títulos recentes e acusa só o que não bate", async () => {
    const db = await openMemoryDb();
    await migrate(db);
    const hist = await upsertNiche(db, "História e civilizações");
    const musica = await upsertNiche(db, "Música");
    await db.query("insert into channels (channel_id, title, status, niche_id, subniche, content_format) values ('UC1','Roma Viva','active',$1,'Roma antiga','documentário'), ('UC2','Canal X','active',$2,'Roma antiga','documentário'), ('UC3','Fora','inactive',null,null,null)", [hist, musica]);
    await db.query("insert into videos (video_id, channel_id, title, is_short, published_at) values ('v1','UC1','A queda de Roma',false,now()), ('v2','UC2','História de Roma',false,now())");
    const rows = await channelsForLabelAudit(db);
    expect(rows.map((r) => r.channel_id)).toEqual(["UC2", "UC1"]);
    const issues = Object.fromEntries(rows.map((r) => [r.channel_id, auditChannelLabel({ title: r.title, niche: r.niche, subniche: r.subniche, contentFormat: r.content_format, videoTitles: r.video_titles })]));
    expect(issues.UC1).toEqual([]);
    expect(issues.UC2).toContain("nicho_nao_bate");
    expect((await channelsForLabelAudit(db, "música")).map((r) => r.channel_id)).toEqual(["UC2"]);
    await db.close();
  });
});
