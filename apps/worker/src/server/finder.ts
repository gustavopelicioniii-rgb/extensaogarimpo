/**
 * Localizador de Nicho: listas de canais no formato "canal + 4 métricas + vídeos", visão geral
 * (canais outliers recentes e nichos) e vídeos de um canal por ordem. Só lê a base: não gasta cota.
 */
import type { ChannelRowApi, VideoCard } from "@minerador/core";
import type { Context, Hono } from "hono";
import type { Db } from "../db/client";
import { channelRowsByIds, languageFilterSql, toVideoCard } from "../db/panel-repo";
import { getRules } from "../db/repo";

const DAY = 86_400_000;

export const FINDER_PRESETS = ["todos", "outliers-recentes", "recentes", "poucos-inscritos", "50-mil", "sem-rosto", "novos", "novos-ritmo", "em-alta"] as const;
export type FinderPreset = (typeof FINDER_PRESETS)[number];
export const FINDER_SORTS = ["subs", "avg", "pace", "age", "videos", "outlier", "added", "last"] as const;
export type FinderSort = (typeof FINDER_SORTS)[number];
export type FinderList = "long" | "short" | "real-time" | "terminated";

export interface FinderPage {
  items: ChannelRowApi[];
  total: number;
  offset: number;
  limit: number;
}

export interface FinderOverview {
  totalChannels: number;
  added24h: number;
  outliers: { period: string; items: ChannelRowApi[] };
  niches: FinderNiche[];
}

export interface FinderNiche {
  id: number;
  name: string;
  channels: number;
  avgViews: number | null;
  avgAgeDays: number | null;
  videos: number;
  maxOutlier: number | null;
  lead: { channelId: string; title: string; avatarUrl: string | null; subs: number | null } | null;
}

/** Média de views por vídeo; o canal "curto" tem mais Shorts que vídeos longos na amostra. */
const AVG = "(c.total_views::double precision / nullif(c.video_count, 0))";
const SHORT = "(c.baseline_sample_short > c.baseline_sample_long)";
/** Ritmo do canal: views totais por dia de vida. */
const PACE = "(c.total_views::double precision / greatest(c.age_days, 1))";

const PRESET_SQL: Record<FinderPreset, string> = {
  todos: "true",
  "outliers-recentes": "c.added_at >= $now::timestamptz - interval '30 days' and c.max_outlier_30d >= 3",
  recentes: "c.added_at >= $now::timestamptz - interval '7 days'",
  "poucos-inscritos": `c.subs is not null and c.subs > 0 and ${AVG} >= c.subs`,
  "50-mil": `${AVG} >= 50000`,
  "sem-rosto": "c.is_faceless is true",
  novos: "c.age_days <= 90",
  "novos-ritmo": `c.age_days <= 180 and ${PACE} >= 5000`,
  "em-alta": "c.max_outlier_30d >= 5 and c.last_video_at >= $now::timestamptz - interval '30 days'",
};

const SORT_SQL: Record<FinderSort, string> = {
  subs: "c.subs",
  avg: AVG,
  pace: PACE,
  age: "c.age_days",
  videos: "c.video_count",
  outlier: "c.max_outlier_30d",
  added: "c.added_at",
  last: "c.last_video_at",
};

const LIST_SQL: Record<FinderList, string> = {
  long: `c.status = 'active' and not ${SHORT}`,
  short: `c.status = 'active' and ${SHORT}`,
  "real-time": "c.status = 'active' and c.last_video_at >= $now::timestamptz - interval '7 days'",
  terminated: "c.status = 'gone'",
};

const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T =>
  value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

/** Troca os marcadores nomeados por posições do Postgres. */
function bind(sql: string, named: Record<string, unknown>): { text: string; params: unknown[] } {
  const params: unknown[] = [];
  const index = new Map<string, number>();
  const text = sql.replace(/\$([a-z]+)/g, (_, name: string) => {
    if (!(name in named)) throw new Error(`Parâmetro sem valor: ${name}`);
    if (!index.has(name)) {
      params.push(named[name]);
      index.set(name, params.length);
    }
    return `$${index.get(name)}`;
  });
  return { text, params };
}

export async function finderChannelIds(
  db: Db,
  opts: { list: FinderList; preset: FinderPreset; sort: FinderSort; dir: "asc" | "desc"; q: string; nicheId: number | null; limit: number; offset: number; now: Date; lang?: string },
): Promise<{ ids: string[]; total: number }> {
  const where = [
    LIST_SQL[opts.list],
    PRESET_SQL[opts.preset],
    "($q::text is null or c.title ilike '%' || $q::text || '%' or c.handle ilike '%' || $q::text || '%' or n.name ilike '%' || $q::text || '%')",
    "($niche::int is null or c.niche_id = $niche::int)",
    // Idioma guardado do canal: "nao-pt" mantém os de idioma desconhecido.
    languageFilterSql("$lang"),
  ].join(" and ");
  const sort = opts.list === "real-time" && opts.sort === "subs" ? "last" : opts.sort;
  const named = {
    now: opts.now.toISOString(),
    q: opts.q.trim() ? opts.q.trim().replace(/[%_\\]/g, "\\$&") : null,
    niche: opts.nicheId,
    lang: opts.lang || null,
    limit: opts.limit,
    offset: opts.offset,
  };
  const from = "from channels c left join niches n on n.id = c.niche_id";
  const list = bind(
    `select c.channel_id ${from} where ${where}
     order by ${SORT_SQL[sort]} ${opts.dir} nulls last, c.channel_id limit $limit offset $offset`,
    named,
  );
  const count = bind(`select count(*)::int as n ${from} where ${where}`, { now: named.now, q: named.q, niche: named.niche, lang: named.lang });
  const [rows, total] = await Promise.all([
    db.query<{ channel_id: string }>(list.text, list.params),
    db.query<{ n: number }>(count.text, count.params),
  ]);
  return { ids: rows.rows.map((r) => r.channel_id), total: Number(total.rows[0]?.n ?? 0) };
}

export async function finderNiches(db: Db, since: Date | null, limit: number): Promise<FinderNiche[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    `with base as (
       select c.*, ${AVG} as avg_views from channels c
       where c.status = 'active' and c.niche_id is not null and ($1::timestamptz is null or c.added_at >= $1::timestamptz)
     ), lead as (
       select distinct on (niche_id) niche_id, channel_id, title, avatar_url, subs
       from base order by niche_id, max_outlier_30d desc nulls last, subs desc nulls last
     )
     select n.id, n.name, count(*)::int as channels, avg(b.avg_views) as avg_views, avg(b.age_days) as avg_age,
            coalesce(sum(b.video_count), 0)::int as videos, max(b.max_outlier_30d) as max_outlier,
            l.channel_id as lead_id, l.title as lead_title, l.avatar_url as lead_avatar, l.subs as lead_subs
     from base b join niches n on n.id = b.niche_id left join lead l on l.niche_id = b.niche_id
     group by n.id, n.name, l.channel_id, l.title, l.avatar_url, l.subs
     order by max(b.max_outlier_30d) desc nulls last, avg(b.avg_views) desc nulls last limit $2`,
    [since ? since.toISOString() : null, limit],
  );
  const num = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100);
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    channels: Number(r.channels),
    avgViews: num(r.avg_views) === null ? null : Math.round(Number(r.avg_views)),
    avgAgeDays: num(r.avg_age) === null ? null : Math.round(Number(r.avg_age)),
    videos: Number(r.videos),
    maxOutlier: num(r.max_outlier),
    lead: r.lead_id
      ? { channelId: String(r.lead_id), title: String(r.lead_title), avatarUrl: r.lead_avatar ? String(r.lead_avatar) : null, subs: r.lead_subs === null ? null : Number(r.lead_subs) }
      : null,
  }));
}

/** Capas dos decks: a melhor de cada um dos 3 canais que mais estouraram no nicho. Uma consulta para a tela toda (uma por cartão travava o banco). */
export async function nicheCovers(db: Db, addedSince: Date | null, publishedSince: Date): Promise<Record<number, string[]>> {
  const covers: Record<number, string[]> = {};
  const { rows } = await db.query<{ niche_id: number; thumb_url: string }>(
    `with ranked as (
       select c.channel_id, c.niche_id, c.max_outlier_30d,
              row_number() over (partition by c.niche_id order by c.max_outlier_30d desc nulls last, c.channel_id) as pos
       from channels c
       where c.status = 'active' and c.niche_id is not null and ($1::timestamptz is null or c.added_at >= $1::timestamptz)
     )
     select r.niche_id, best.thumb_url from ranked r cross join lateral (
       select v.thumb_url from videos v
       where v.channel_id = r.channel_id and not v.is_short and v.thumb_url is not null and v.published_at >= $2::timestamptz
       order by v.outlier desc nulls last, v.video_id limit 1
     ) best
     where r.pos <= 3 order by r.niche_id, r.pos`,
    [addedSince?.toISOString() ?? null, publishedSince.toISOString()],
  );
  for (const r of rows) (covers[Number(r.niche_id)] ??= []).push(r.thumb_url);
  return covers;
}

export function registerFinderRoutes(app: Hono, deps: { db: Db; clock: () => Date }) {
  const { db, clock } = deps;
  const rowsOf = async (ids: string[]) => {
    const rules = await getRules(db);
    return channelRowsByIds(db, ids, rules, clock());
  };
  const int = (c: Context, key: string, fallback: number, max: number) => {
    const n = Math.floor(Number(c.req.query(key) ?? fallback));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
  };
  const periodSince = (value: string | undefined): { since: Date | null; period: string } => {
    const days = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 }[value ?? ""] ?? null;
    return { since: days ? new Date(clock().getTime() - days * DAY) : null, period: days ? value! : "tudo" };
  };

  app.get("/api/finder/channels", async (c) => {
    const list = pick<FinderList>(c.req.query("list"), ["long", "short", "real-time", "terminated"], "long");
    const limit = Math.max(1, int(c, "limit", 20, 50));
    const offset = int(c, "offset", 0, 100_000);
    const nicheId = c.req.query("niche") ? Number(c.req.query("niche")) : null;
    const { ids, total } = await finderChannelIds(db, {
      list,
      preset: pick(c.req.query("preset"), FINDER_PRESETS, "todos"),
      sort: pick(c.req.query("sort"), FINDER_SORTS, list === "real-time" ? "last" : "outlier"),
      dir: c.req.query("dir") === "asc" ? "asc" : "desc",
      q: (c.req.query("q") ?? "").slice(0, 150),
      nicheId: Number.isSafeInteger(nicheId) ? nicheId : null,
      lang: /^(nao-pt|[a-z]{2,3})$/.test(c.req.query("lang") ?? "") ? c.req.query("lang") : undefined,
      limit,
      offset,
      now: clock(),
    });
    const page: FinderPage = { items: await rowsOf(ids), total, offset, limit };
    return c.json(page);
  });

  app.get("/api/finder/overview", async (c) => {
    const { since, period } = periodSince(c.req.query("outliers") ?? "24h");
    const niches = periodSince(c.req.query("niches") ?? "tudo");
    const now = clock();
    const [counts, outlierIds, nicheList] = await Promise.all([
      db.query<{ total: number; added: number }>(
        `select count(*)::int as total, count(*) filter (where added_at >= $1::timestamptz)::int as added from channels where status = 'active'`,
        [new Date(now.getTime() - DAY).toISOString()],
      ),
      db.query<{ channel_id: string }>(
        `select channel_id from channels where status = 'active' and max_outlier_30d is not null
           and ($1::timestamptz is null or added_at >= $1::timestamptz)
         order by max_outlier_30d desc limit 8`,
        [since ? since.toISOString() : null],
      ),
      finderNiches(db, niches.since, 8),
    ]);
    // Sem canais novos no período: mostra os outliers mais recentes da base, avisando o período real.
    let ids = outlierIds.rows.map((r) => r.channel_id);
    let shown = period;
    if (!ids.length && since) {
      const fallback = await db.query<{ channel_id: string }>(
        `select channel_id from channels where status = 'active' and max_outlier_30d is not null order by added_at desc, max_outlier_30d desc limit 8`,
      );
      ids = fallback.rows.map((r) => r.channel_id);
      shown = "tudo";
    }
    const res: FinderOverview = {
      totalChannels: Number(counts.rows[0]?.total ?? 0),
      added24h: Number(counts.rows[0]?.added ?? 0),
      outliers: { period: shown, items: await rowsOf(ids) },
      niches: nicheList,
    };
    return c.json(res);
  });

  app.get("/api/finder/niches", async (c) => {
    const { since } = periodSince(c.req.query("period"));
    return c.json({ items: await finderNiches(db, since, int(c, "limit", 60, 200)) });
  });

  app.get("/api/finder/niche-covers", async (c) => {
    const { since } = periodSince(c.req.query("period"));
    return c.json({ covers: await nicheCovers(db, since, new Date(clock().getTime() - 365 * DAY)) });
  });

  app.get("/api/finder/channels/:id/videos", async (c) => {
    const order = pick(c.req.query("order"), ["popular", "recent", "oldest"] as const, "popular");
    const by = { popular: "v.views desc nulls last", recent: "v.published_at desc", oldest: "v.published_at asc" }[order];
    const { rows } = await db.query<Record<string, unknown>>(
      `select v.video_id, v.channel_id, v.title, v.published_at, v.duration_sec, v.is_short, v.views, v.outlier, v.vph, v.vph_lifetime,
              v.thumb_url, v.title_template, v.last_refreshed_at as collected_at,
              case when v.is_short then c.median_views_short else c.median_views_long end as baseline_views,
              case when v.is_short then c.baseline_sample_short else c.baseline_sample_long end as baseline_sample,
              c.title as channel_title, c.avatar_url as channel_avatar_url, c.subs, c.subs_hidden, c.is_faceless, n.name as niche_name
       from videos v join channels c using (channel_id) left join niches n on n.id = c.niche_id
       where v.channel_id = $1 order by ${by} limit $2`,
      [c.req.param("id"), int(c, "limit", 10, 30)],
    );
    const items: VideoCard[] = rows.map((r) => toVideoCard(r));
    return c.json({ items });
  });
}
