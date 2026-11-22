/**
 * "Achar parecidos": canais da base parecidos com 1 a 5 canais escolhidos (grátis, TF-IDF local)
 * e a busca fora da base pelo YouTube (tarefa "lookalike-expand", gasta cota).
 */
import type { ChannelRowApi, LookalikeResponse } from "@minerador/core";
import type { Hono } from "hono";
import type { Db } from "../db/client";
import { channelRowsByIds } from "../db/panel-repo";
import { getRules } from "../db/repo";
import { normalizeLanguage } from "../jobs/channel-signals";
import { lookalikeCost, LOOKALIKE_MAX_SEARCHES, LOOKALIKE_MAX_SEEDS, parseLookalikeExpand, suggestQueries } from "../jobs/lookalike";
import { findSimilarChannels, similarCounts } from "../jobs/similar";
import type { TaskApi, TaskKind } from "@minerador/core";

type Tasks = { enqueue(kind: TaskKind, opts?: { payload?: Record<string, unknown>; label?: string }): TaskApi | Promise<TaskApi> };

/** Mesma categoria do YouTube vale como um pouco de semelhança (não supera títulos parecidos). */
const CATEGORY_BONUS = 0.05;
export const CATEGORY_NAMES: Record<string, string> = {
  "1": "Cinema e animação", "2": "Carros e motos", "10": "Música", "15": "Animais", "17": "Esportes", "19": "Viagens",
  "20": "Games", "22": "Pessoas e blogs", "23": "Comédia", "24": "Entretenimento", "25": "Notícias e política",
  "26": "Tutoriais e estilo", "27": "Educação", "28": "Ciência e tecnologia", "29": "Causas sociais",
};

const SORTS: Record<string, (r: ChannelRowApi) => number> = {
  similar: (r) => (r.fresh ? 10 : 0) + (r.similarity ?? 0),
  pace: (r) => r.pace ?? -1,
  age: (r) => -(r.ageDays ?? Infinity),
  avg: (r) => r.avgViews ?? -1,
  outlier: (r) => r.maxOutlier30d ?? -1,
};

/** Idioma: "" (qualquer), "nao-pt" (qualquer um menos português) ou um código (en, es…). */
export function matchesLanguage(row: Pick<ChannelRowApi, "language">, lang: string): boolean {
  if (!lang) return true;
  if (lang === "nao-pt") return row.language !== "pt";
  return row.language === lang;
}

export function registerLookalikeRoutes(app: Hono, deps: { db: Db; clock: () => Date; tasks: Tasks; youtubeKey: boolean }) {
  const { db, clock, tasks } = deps;

  app.get("/api/lookalike", async (c) => {
    const ids = [...new Set((c.req.query("ids") ?? "").split(",").map((s) => s.trim()).filter((s) => /^UC[\w-]{22}$/.test(s)))].slice(0, LOOKALIKE_MAX_SEEDS);
    if (!ids.length) return c.json({ error: "Escolha ao menos um canal." }, 400);
    const rawLang = c.req.query("lang") ?? "";
    const lang = rawLang === "nao-pt" ? rawLang : rawLang ? normalizeLanguage(rawLang) ?? "" : "";
    const maxAge = Math.max(0, Math.floor(Number(c.req.query("maxAge") ?? 0)) || 0);
    const sortKey = c.req.query("sort") ?? "similar";
    const sort = SORTS[sortKey];
    if (!sort) return c.json({ error: `sort deve ser ${Object.keys(SORTS).join(" | ")}` }, 400);
    const since = c.req.query("since");
    const sinceDate = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : null;
    const limit = Math.min(100, Math.max(1, Math.floor(Number(c.req.query("limit") ?? 60)) || 60));

    const rules = await getRules(db);
    const [hits, dismissed, fresh] = await Promise.all([
      findSimilarChannels(db, ids, { limit: 400, minScore: 0.02 }),
      db.query<{ channel_id: string }>("select channel_id from lookalike_dismissed"),
      sinceDate
        ? db.query<{ channel_id: string }>(
            `select channel_id from channels where status = 'active' and added_at >= $1
               and found_by_channel_id in (select jsonb_array_elements_text($2::jsonb))`,
            [sinceDate.toISOString(), JSON.stringify(ids)],
          )
        : Promise.resolve({ rows: [] as { channel_id: string }[] }),
    ]);
    // Categoria do YouTube mais comum em cada canal: liga canais parecidos de idiomas diferentes,
    // que não têm palavras em comum nos títulos.
    const cats = await db.query<{ channel_id: string; category_id: string }>(
      `select channel_id, category_id from (
         select channel_id, category_id, row_number() over (partition by channel_id order by count(*) desc, category_id) as rn
         from videos where category_id is not null group by channel_id, category_id
       ) t where rn = 1`,
    );
    const catOf = new Map(cats.rows.map((r) => [r.channel_id, String(r.category_id)]));
    const seedCats = new Set(ids.flatMap((id) => catOf.get(id) ?? []));
    const sameCategory = (id: string) => seedCats.has(catOf.get(id) ?? "");
    const hidden = new Set(dismissed.rows.map((r) => r.channel_id));
    const freshIds = new Set(fresh.rows.map((r) => r.channel_id));
    const score = new Map(hits.map((h) => [h.id, h]));
    const byCategory = [...catOf.keys()].filter((id) => sameCategory(id));
    const candidateIds = [...new Set([...freshIds, ...hits.map((h) => h.id), ...byCategory])].filter((id) => !ids.includes(id) && !hidden.has(id));
    const rows = await channelRowsByIds(db, [...ids, ...candidateIds], rules, clock(), (list) => similarCounts(db, list, rules.similarMinScore));
    const seeds = ids.flatMap((id) => rows.find((r) => r.channelId === id) ?? []);
    const filtered = rows
      .filter((r) => !ids.includes(r.channelId) && r.status === "active")
      .map((r) => {
        const same = sameCategory(r.channelId);
        const terms = score.get(r.channelId)?.sharedTerms ?? [];
        return {
          ...r,
          similarity: Math.min(1, (score.get(r.channelId)?.score ?? 0) + (same ? CATEGORY_BONUS : 0)),
          sharedTerms: same ? [...terms, `categoria ${CATEGORY_NAMES[catOf.get(r.channelId)!] ?? catOf.get(r.channelId)}`] : terms,
          fresh: freshIds.has(r.channelId),
        };
      })
      .filter((r) => r.fresh || (matchesLanguage(r, lang) && (!maxAge || (r.ageDays !== null && r.ageDays <= maxAge))))
      .sort((a, b) => sort(b) - sort(a));
    const res: LookalikeResponse = { seeds, rows: filtered.slice(0, limit), total: filtered.length, dismissed: hidden.size };
    return c.json(res);
  });

  /** Termos sugeridos para a busca no YouTube: títulos que mais estouraram nos canais escolhidos. */
  app.get("/api/lookalike/queries", async (c) => {
    const ids = [...new Set((c.req.query("ids") ?? "").split(",").filter((s) => /^UC[\w-]{22}$/.test(s)))].slice(0, LOOKALIKE_MAX_SEEDS);
    if (!ids.length) return c.json({ items: [] });
    return c.json({ items: await suggestQueries(db, ids, LOOKALIKE_MAX_SEARCHES) });
  });

  app.get("/api/lookalike/cost", (c) => {
    const n = (k: string, d: number) => Math.max(0, Math.floor(Number(c.req.query(k) ?? d)) || 0);
    const ids = Array.from({ length: Math.min(LOOKALIKE_MAX_SEEDS, n("seeds", 1)) }, () => "");
    return c.json({ units: lookalikeCost({ ids, searches: Math.min(5, n("searches", 3)), related: c.req.query("related") !== "0" }) });
  });

  app.post("/api/lookalike/expand", async (c) => {
    if (!deps.youtubeKey) return c.json({ error: "Configure YOUTUBE_API_KEY para buscar no YouTube." }, 400);
    let req;
    try {
      req = parseLookalikeExpand(await c.req.json().catch(() => null));
    } catch (error) {
      return c.json({ error: (error as Error).message }, 400);
    }
    if (!req.searches && !req.related) return c.json({ error: "Escolha buscas pelos títulos ou canais destacados." }, 400);
    return c.json(await tasks.enqueue("lookalike-expand", { payload: { ...req }, label: `Achar parecidos (${req.ids.length} ${req.ids.length === 1 ? "canal" : "canais"})` }));
  });

  app.post("/api/lookalike/dismiss", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { channelId?: unknown; dismissed?: unknown } | null;
    const id = typeof b?.channelId === "string" && /^UC[\w-]{22}$/.test(b.channelId) ? b.channelId : null;
    if (!id) return c.json({ error: "Canal inválido." }, 400);
    if (b?.dismissed === false) await db.query("delete from lookalike_dismissed where channel_id = $1", [id]);
    else await db.query("insert into lookalike_dismissed(channel_id) select channel_id from channels where channel_id = $1 on conflict do nothing", [id]);
    return c.json({ ok: true });
  });

  app.delete("/api/lookalike/dismissed", async (c) => {
    await db.query("delete from lookalike_dismissed");
    return c.json({ ok: true });
  });
}
