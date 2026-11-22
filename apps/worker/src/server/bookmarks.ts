import type { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/client";

const Kind = z.enum(["video", "channel"]);
export const BookmarkData = z.object({
  views: z.number().int().nonnegative().nullable().optional(),
  durationSec: z.number().nonnegative().nullable().optional(),
  publishedAt: z.iso.datetime().nullable().optional(),
  vph: z.number().nonnegative().nullable().optional(),
  vphLifetime: z.number().nonnegative().nullable().optional(),
  outlier: z.number().nonnegative().nullable().optional(),
  metricsCollectedAt: z.iso.datetime().optional(),
  metricsSavedAt: z.iso.datetime().optional(),
  title: z.string().trim().min(1).max(500),
  collection: z.string().trim().max(80).optional(),
  channelId: z.string().regex(/^UC[\w-]{22}$/).optional(),
  channelTitle: z.string().max(500).optional(),
  thumbUrl: z.string().url().max(2000).refine((url) => {
    const u = new URL(url);
    return u.protocol === "https:" && ["i.ytimg.com", "yt3.ggpht.com", "yt3.googleusercontent.com"].includes(u.hostname);
  }).nullable().optional(),
});

export function registerBookmarkRoutes(app: Hono, db: Db) {
  app.get("/api/bookmarks", async (c) => c.json({ items: (await db.query("select kind,id,data,created_at from discovery_bookmarks order by created_at desc")).rows }));
  app.post("/api/bookmarks/batch",async c=>{
    const Entry=z.object({kind:Kind,id:z.string(),data:BookmarkData}).refine(item=>(item.kind==='video'?/^[\w-]{11}$/:/^UC[\w-]{22}$/).test(item.id));
    const input=z.object({items:z.array(Entry).min(1).max(100)}).safeParse(await c.req.json().catch(()=>null));
    if(!input.success)return c.json({error:"Seleção de favoritos inválida."},400);
    const entries=input.data.items;
    if(new Set(entries.map(item=>item.kind+item.id)).size!==entries.length)return c.json({error:"Há itens repetidos na seleção."},400);
    const at=new Date().toISOString();
    await db.query(`insert into discovery_bookmarks(kind,id,data)
      select entry->>'kind',entry->>'id',(entry->'data') || case when entry->>'kind'='video' then jsonb_build_object('metricsSavedAt',$2::text) else '{}'::jsonb end
      from jsonb_array_elements($1::jsonb) as entry
      on conflict(kind,id) do update set data=discovery_bookmarks.data || excluded.data`,[JSON.stringify(entries),at]);
    return c.json({saved:entries.length});
  });
  app.put("/api/bookmarks/:kind/:id", async (c) => {
    const kind = Kind.safeParse(c.req.param("kind")), id = c.req.param("id");
    const data = BookmarkData.safeParse(await c.req.json().catch(() => null));
    if (!kind.success || !data.success || !(kind.data === "video" ? /^[\w-]{11}$/ : /^UC[\w-]{22}$/).test(id)) return c.json({ error: "Favorito inválido." }, 400);
    await db.query("insert into discovery_bookmarks(kind,id,data) values($1,$2,$3::jsonb) on conflict(kind,id) do update set data=discovery_bookmarks.data || excluded.data", [kind.data,id,JSON.stringify({...data.data,...(data.data.views !== undefined && !data.data.metricsSavedAt ? {metricsSavedAt:new Date().toISOString()} : {})})]);
    return c.json({ ok: true });
  });
  app.delete("/api/bookmarks/:kind/:id", async (c) => {
    if (!Kind.safeParse(c.req.param("kind")).success) return c.json({ error: "Tipo inválido." }, 400);
    await db.query("delete from discovery_bookmarks where kind=$1 and id=$2", [c.req.param("kind"),c.req.param("id")]);
    return c.json({ ok: true });
  });
}

