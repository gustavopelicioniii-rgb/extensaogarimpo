import { expect, it } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { blockChannels, blockedChannelIds, listBlockedChannels, unblockChannel } from "../src/db/blocked-channels";

const A = "UC" + "a".repeat(22), B = "UC" + "b".repeat(22), C = "UC" + "c".repeat(22);

it("apaga canal e vídeos de uma vez e guarda o bloqueio", async () => {
  const db = await openMemoryDb();
  try {
    await migrate(db);
    await db.query("insert into channels (channel_id,title) values ($1,'CNN'),($2,'Canal bom')", [A, B]);
    await db.query("insert into videos (video_id,channel_id,title,published_at) values ('vid00000001',$1,'x',now()),('vid00000002',$1,'y',now()),('vid00000003',$2,'z',now())", [A, B]);
    const r = await blockChannels(db, [A, C], "emissora");
    expect(r.blocked).toEqual([{ channelId: A, title: "CNN", videos: 2 }]);
    expect(r.missing).toEqual([C]);
    expect((await db.query("select channel_id from channels")).rows).toEqual([{ channel_id: B }]);
    expect((await db.query("select count(*)::int n from videos")).rows[0]).toEqual({ n: 1 });
    expect([...(await blockedChannelIds(db, [A, B, C]))].sort()).toEqual([A, C].sort());
    expect((await db.query<{ title: string | null }>("select title from blocked_channels where channel_id=$1", [A])).rows[0]!.title).toBe("CNN");
  } finally {
    await db.close();
  }
});

it("lista os bloqueados e desbloqueia", async () => {
  const db = await openMemoryDb();
  try {
    await migrate(db);
    await db.query("insert into channels (channel_id,title) values ($1,'CNN')", [A]);
    await blockChannels(db, [A, B], "emissora");
    const items = await listBlockedChannels(db);
    expect(items.map((i) => i.channelId).sort()).toEqual([A, B].sort());
    expect(items.find((i) => i.channelId === A)).toMatchObject({ title: "CNN", reason: "emissora" });
    expect(await unblockChannel(db, A)).toBe(true);
    expect(await unblockChannel(db, A)).toBe(false);
    expect([...(await blockedChannelIds(db, [A, B]))]).toEqual([B]);
  } finally {
    await db.close();
  }
});
