import type { AddedDay, ChannelRowApi, FoundGroup, SavedResponse, SimilarResponse } from "@minerador/core";
import type { Context, Hono } from "hono";
import type { Db } from "../db/client";
import { addedChannels, channelRow, channelRowsByIds, foundChannelIds, listFolders, savedChannelIds } from "../db/panel-repo";
import { getRules } from "../db/repo";
import { findSimilarChannels, similarCounts } from "../jobs/similar";

const DAY = 86_400_000;

/** Telas de "linhas de canal": salvos, parecidos, achados pelos seus canais e entraram hoje. */
export function registerRowRoutes(app: Hono, deps: { db: Db; clock: () => Date }) {
  const { db, clock } = deps;

  const rowsOf = async (ids: string[]) => {
    const rules = await getRules(db);
    return channelRowsByIds(db, ids, rules, clock(), (list) => similarCounts(db, list, rules.similarMinScore));
  };
  const num = (c: Context, key: string, fallback: number, max: number) => {
    const n = Number(c.req.query(key) ?? fallback);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
  };

  /** Meus canais salvos (todas as pastas ou uma). */
  app.get("/api/saved", async (c) => {
    const folder = c.req.query("folder") ? Number(c.req.query("folder")) : null;
    const ids = (await savedChannelIds(db, folder)).slice(0, num(c, "limit", 200, 1000));
    const res: SavedResponse = { folders: await listFolders(db), rows: await rowsOf(ids) };
    return c.json(res);
  });

  /** Canais que seus canais acharam (similares e relacionados), agrupados por quem achou. */
  app.get("/api/found", async (c) => {
    const pairs = await foundChannelIds(db, new Date(clock().getTime() - num(c, "days", 30, 3650) * DAY));
    const order: string[] = [];
    const byFinder = new Map<string, string[]>();
    for (const { channelId, finderId } of pairs) {
      if (!byFinder.has(finderId)) {
        byFinder.set(finderId, []);
        order.push(finderId);
      }
      byFinder.get(finderId)!.push(channelId);
    }
    const rows = new Map((await rowsOf([...new Set([...order, ...pairs.map((p) => p.channelId)])])).map((r) => [r.channelId, r]));
    const groups: FoundGroup[] = order.flatMap((finderId) => {
      const finder = rows.get(finderId);
      const found = byFinder.get(finderId)!.map((id) => rows.get(id)).filter((r): r is ChannelRowApi => r !== undefined);
      return finder && found.length ? [{ finder, found }] : [];
    });
    return c.json({ groups });
  });

  /** Canais que entraram na base, agrupados por dia (fuso do servidor). */
  app.get("/api/added", async (c) => {
    const list = await addedChannels(db, new Date(clock().getTime() - num(c, "days", 7, 365) * DAY));
    const rows = new Map((await rowsOf(list.map((l) => l.channelId))).map((r) => [r.channelId, r]));
    const days: AddedDay[] = [];
    for (const { channelId, addedAt } of list) {
      const day = addedAt.toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local
      let bucket = days[days.length - 1];
      if (!bucket || bucket.day !== day) {
        bucket = { day, rows: [] };
        days.push(bucket);
      }
      const row = rows.get(channelId);
      if (row) bucket.rows.push(row);
    }
    return c.json({ days });
  });

  /** Canais parecidos com um canal, com ordenação e filtro de atividade. */
  app.get("/api/channels/:id/similar", async (c) => {
    const id = c.req.param("id");
    const source = await channelRow(db, id);
    if (!source) return c.json({ error: "Canal não encontrado" }, 404);
    const sameNiche = c.req.query("sameNiche") === "1" && source.niche_id !== null;
    const hits = await findSimilarChannels(db, [id], { limit: 300, minScore: 0.03, nicheId: sameNiche ? Number(source.niche_id) : null });
    const score = new Map(hits.map((h) => [h.id, h]));
    let rows = await rowsOf([id, ...hits.map((h) => h.id)]);
    const src = rows.find((r) => r.channelId === id)!;
    rows = rows
      .filter((r) => r.channelId !== id)
      .map((r) => ({ ...r, similarity: score.get(r.channelId)!.score, sharedTerms: score.get(r.channelId)!.sharedTerms }));

    const days = c.req.query("days");
    if (days && days !== "all") {
      const cutoff = clock().getTime() - Number(days) * DAY;
      rows = rows.filter((r) => r.lastVideoAt !== null && new Date(r.lastVideoAt).getTime() >= cutoff);
    }
    const sort = c.req.query("sort") ?? "similar";
    const key: Record<string, (r: ChannelRowApi) => number> = {
      similar: (r) => r.similarity ?? 0,
      recent: (r) => (r.lastVideoAt ? new Date(r.lastVideoAt).getTime() : 0),
      avg: (r) => r.avgViews ?? -1,
      age: (r) => -(r.ageDays ?? Infinity),
      views30d: (r) => r.viewsGrowth30d ?? -1,
      subs: (r) => r.subs ?? -1,
    };
    const k = key[sort];
    if (!k) return c.json({ error: `sort deve ser ${Object.keys(key).join(" | ")}` }, 400);
    rows.sort((a, b) => k(b) - k(a));
    const res: SimilarResponse = { source: src, total: rows.length, rows: rows.slice(0, num(c, "limit", 50, 300)) };
    return c.json(res);
  });
}
