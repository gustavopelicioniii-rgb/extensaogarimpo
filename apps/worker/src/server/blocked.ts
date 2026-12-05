import type { Hono } from "hono";
import type { Db } from "../db/client";
import { listBlockedChannels, unblockChannel } from "../db/blocked-channels";

const CHANNEL_ID = /^UC[\w-]{22}$/;

/** Canais bloqueados (removidos da base a pedido): listar e desbloquear. */
export function registerBlockedRoutes(app: Hono, db: Db) {
  app.get("/api/blocked", async (c) => c.json({ items: await listBlockedChannels(db) }));
  app.delete("/api/blocked/:id", async (c) => {
    const id = c.req.param("id");
    if (!CHANNEL_ID.test(id)) return c.json({ error: "ID de canal inválido." }, 400);
    if (!(await unblockChannel(db, id))) return c.json({ error: "Esse canal não está bloqueado." }, 404);
    return c.json({ ok: true });
  });
}
