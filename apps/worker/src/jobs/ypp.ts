import {
  estimateEarnings, estimateYpp, monthlyViews, referenceRpm, resolveRpm, rulesRpm,
  type EarningsVideo, type Rules, type YppEstimate, type YppRecord, type YppStatus, type YppVideo,
} from "@minerador/core";
import type { Db } from "../db/client";
import { CHANNEL_SELECT, toChannelCard } from "../db/panel-repo";

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export interface ChannelYpp extends YppEstimate {
  channelId: string;
  rpm: { min: number; max: number; source: "niche" | "reference" | "default" };
  monthlyViews: number | null;
  earnings: { min: number; max: number } | null;
}

/**
 * Varredura de monetização: para cada canal ativo, requisitos do Programa de Parcerias (inscritos,
 * horas assistidas estimadas, views de Shorts), média de views e ganhos do mês pelo RPM estimado.
 * Lê só o que já está na base (sem cota da API) e grava em channel_ypp.
 */
export async function sweepYpp(db: Db, rules: Rules, now: Date, opts: { ids?: string[] } = {}): Promise<ChannelYpp[]> {
  const ids = opts.ids?.length ? opts.ids : null;
  const since = new Date(now.getTime() - 365 * 86_400_000).toISOString();
  const [channels, videos, stored, niches] = await Promise.all([
    db.query<Row>(`${CHANNEL_SELECT} where c.status = 'active' and ($1::text[] is null or c.channel_id = any($1::text[]))`, [ids]),
    db.query<{ channel_id: string; views: unknown; duration_sec: unknown; is_short: boolean; published_at: string | Date }>(
      `select v.channel_id, v.views, v.duration_sec, v.is_short, v.published_at from videos v join channels c using (channel_id)
        where c.status = 'active' and v.published_at >= $1::timestamptz and v.published_at <= $2::timestamptz
          and (v.live_status is null or v.live_status = 'none') and ($3::text[] is null or v.channel_id = any($3::text[]))`,
      [since, now.toISOString(), ids]),
    db.query<{ channel_id: string; n: unknown; oldest: string | Date | null }>(
      `select channel_id, count(*) as n, min(published_at) as oldest from videos
        where $1::text[] is null or channel_id = any($1::text[]) group by channel_id`, [ids]),
    db.query<{ id: number; rpm_min: unknown; rpm_max: unknown }>("select id, rpm_min, rpm_max from niches"),
  ]);
  const byChannel = new Map<string, (YppVideo & EarningsVideo)[]>();
  for (const v of videos.rows) {
    const list = byChannel.get(v.channel_id) ?? [];
    list.push({ views: num(v.views), durationSec: num(v.duration_sec), isShort: Boolean(v.is_short), publishedAt: v.published_at });
    byChannel.set(v.channel_id, list);
  }
  const storedBy = new Map(stored.rows.map(r => [r.channel_id, { n: Number(r.n), oldest: r.oldest }]));
  const nicheRpm = new Map(niches.rows.map(n => [Number(n.id), { rpmMin: num(n.rpm_min), rpmMax: num(n.rpm_max) }]));
  const defaults = rulesRpm(rules);

  const results: ChannelYpp[] = channels.rows.map(row => {
    const card = toChannelCard(row, rules);
    const list = byChannel.get(card.channelId) ?? [];
    const st = storedBy.get(card.channelId);
    const ypp = estimateYpp({
      subs: card.subs, subsHidden: card.subsHidden, videoCount: card.videoCount, storedVideos: st?.n ?? 0,
      oldestStoredAt: st?.oldest ?? null, viewsGrowth30d: card.viewsGrowth30d, videos: list,
      // "Provável" no veredito só vem de anúncio ou membros vistos no canal.
      monetizedSignal: card.monetization === "likely",
    }, now);
    const reference = card.nicheName ? referenceRpm(card.nicheName, card.country, card.language) : null;
    const { rpm, source } = resolveRpm(defaults, card.nicheId === null ? null : nicheRpm.get(card.nicheId) ?? null, reference);
    const mv = monthlyViews({ viewsGrowth30d: card.viewsGrowth30d, viewsGrowth7d: card.viewsGrowth7d, videos: list }, now);
    const est = mv ? estimateEarnings(mv, rpm, source) : null;
    return {
      ...ypp, channelId: card.channelId,
      rpm: { min: rpm.longMin, max: rpm.longMax, source },
      monthlyViews: mv?.views ?? null,
      earnings: est ? { min: est.min, max: est.max } : null,
    };
  });

  for (let i = 0; i < results.length; i += 500) {
    const chunk = results.slice(i, i + 500).map(r => ({
      channel_id: r.channelId, status: r.status, subs: r.subs, watch_hours_low: r.watchHours.low, watch_hours_mid: r.watchHours.mid,
      watch_hours_high: r.watchHours.high, hours_source: r.watchHours.source, shorts_views_90d: r.shortsViews90d,
      uploads_90d: r.uploads90d, long_uploads_12m: r.longUploads12m, median_views_long: r.medianViewsLong,
      entry_tier: r.entryTier, partial: r.partial, rpm_min: r.rpm.min, rpm_max: r.rpm.max, rpm_source: r.rpm.source,
      monthly_views: r.monthlyViews, earnings_min: r.earnings?.min ?? null, earnings_max: r.earnings?.max ?? null, reasons: r.reasons,
    }));
    await db.query(`insert into channel_ypp (channel_id, status, subs, watch_hours_low, watch_hours_mid, watch_hours_high, hours_source,
        shorts_views_90d, uploads_90d, long_uploads_12m, median_views_long, entry_tier, partial, rpm_min, rpm_max, rpm_source,
        monthly_views, earnings_min, earnings_max, reasons, computed_at)
      select channel_id, status, subs, watch_hours_low, watch_hours_mid, watch_hours_high, hours_source,
        shorts_views_90d, uploads_90d, long_uploads_12m, median_views_long, entry_tier, partial, rpm_min, rpm_max, rpm_source,
        monthly_views, earnings_min, earnings_max, reasons, $2::timestamptz
      from jsonb_to_recordset($1::jsonb) as x(channel_id text, status text, subs bigint, watch_hours_low integer, watch_hours_mid integer,
        watch_hours_high integer, hours_source text, shorts_views_90d bigint, uploads_90d integer, long_uploads_12m integer,
        median_views_long numeric, entry_tier boolean, partial boolean, rpm_min numeric, rpm_max numeric, rpm_source text,
        monthly_views bigint, earnings_min numeric, earnings_max numeric, reasons jsonb)
      on conflict (channel_id) do update set status = excluded.status, subs = excluded.subs, watch_hours_low = excluded.watch_hours_low,
        watch_hours_mid = excluded.watch_hours_mid, watch_hours_high = excluded.watch_hours_high, hours_source = excluded.hours_source,
        shorts_views_90d = excluded.shorts_views_90d, uploads_90d = excluded.uploads_90d, long_uploads_12m = excluded.long_uploads_12m,
        median_views_long = excluded.median_views_long, entry_tier = excluded.entry_tier, partial = excluded.partial,
        rpm_min = excluded.rpm_min, rpm_max = excluded.rpm_max, rpm_source = excluded.rpm_source, monthly_views = excluded.monthly_views,
        earnings_min = excluded.earnings_min, earnings_max = excluded.earnings_max, reasons = excluded.reasons, computed_at = excluded.computed_at`,
      [JSON.stringify(chunk), now.toISOString()]);
  }
  return results;
}

/**
 * Recalcula só quem mudou desde a última varredura (nunca calculado, coletado ou conferido depois), em blocos,
 * até `deadline`. A varredura completa lê um ano de vídeos da base inteira e não cabe na função da nuvem.
 */
export async function sweepPendingYpp(db: Db, rules: Rules, clock: () => Date, opts: { deadline: number; batch?: number }): Promise<{ channels: number; finished: boolean }> {
  const done = new Set<string>();
  while (Date.now() < opts.deadline) {
    const { rows } = await db.query<{ channel_id: string }>(
      `select c.channel_id from channels c left join channel_ypp y using (channel_id) left join channel_monetization m using (channel_id)
       where c.status = 'active' and (y.computed_at is null or y.computed_at < c.last_refreshed_at or y.computed_at < m.checked_at)
       order by y.computed_at asc nulls first, c.channel_id limit $1`, [opts.batch ?? 200]);
    const ids = rows.map((r) => r.channel_id).filter((id) => !done.has(id));
    if (!ids.length) return { channels: done.size, finished: true };
    await sweepYpp(db, rules, clock(), { ids });
    for (const id of ids) done.add(id);
  }
  return { channels: done.size, finished: false };
}

export interface YppListItem extends YppRecord {
  channelId: string; title: string; handle: string | null; avatarUrl: string | null; nicheName: string | null; country: string | null;
}

function toYppRecord(r: Row): YppRecord {
  return {
    status: String(r.status) as YppStatus, subs: num(r.subs),
    watchHours: { low: Number(r.watch_hours_low), mid: Number(r.watch_hours_mid), high: Number(r.watch_hours_high) },
    shortsViews90d: Number(r.shorts_views_90d), uploads90d: Number(r.uploads_90d), medianViewsLong: num(r.median_views_long),
    entryTier: Boolean(r.entry_tier), partial: Boolean(r.partial),
    rpm: { min: Number(r.rpm_min), max: Number(r.rpm_max), source: String(r.rpm_source) },
    monthlyViews: num(r.monthly_views),
    earnings: r.earnings_min == null ? null : { min: Number(r.earnings_min), max: Number(r.earnings_max) },
    reasons: Array.isArray(r.reasons) ? r.reasons.map(String) : typeof r.reasons === "string" ? JSON.parse(r.reasons) as string[] : [],
    computedAt: new Date(r.computed_at as string).toISOString(),
  };
}

export async function getYpp(db: Db, channelId: string): Promise<YppRecord | null> {
  const { rows } = await db.query<Row>("select * from channel_ypp where channel_id = $1", [channelId]);
  return rows[0] ? toYppRecord(rows[0]) : null;
}

const YPP_SORT = {
  earnings: "y.earnings_max desc nulls last",
  hours: "y.watch_hours_mid desc",
  subs: "y.subs desc nulls last",
  rpm: "y.rpm_max desc",
} as const;

export async function listYpp(db: Db, f: {
  status?: string[]; nicheId?: number; minRpm?: number; sort?: keyof typeof YPP_SORT; limit: number; offset: number; q?: string;
}): Promise<{ items: YppListItem[]; total: number; computedAt: string | null }> {
  const params: unknown[] = [f.status?.length ? f.status : null, f.nicheId ?? null, f.minRpm ?? null, f.q?.trim() || null];
  const where = `where c.status = 'active' and ($1::text[] is null or y.status = any($1::text[]))
    and ($2::int is null or c.niche_id = $2::int) and ($3::numeric is null or y.rpm_max >= $3::numeric)
    and ($4::text is null or c.title ilike '%' || $4::text || '%' or c.handle ilike '%' || $4::text || '%')`;
  const [items, total] = await Promise.all([
    db.query<Row>(`select y.*, c.title, c.handle, c.avatar_url, c.country, n.name as niche_name from channel_ypp y
        join channels c using (channel_id) left join niches n on n.id = c.niche_id ${where}
        order by ${YPP_SORT[f.sort ?? "earnings"]}, c.channel_id limit $5 offset $6`, [...params, f.limit, f.offset]),
    db.query<{ n: unknown; at: string | Date | null }>(`select count(*) as n, max(y.computed_at) as at from channel_ypp y join channels c using (channel_id) ${where}`, params),
  ]);
  return {
    total: Number(total.rows[0]?.n ?? 0),
    computedAt: total.rows[0]?.at ? new Date(total.rows[0].at).toISOString() : null,
    items: items.rows.map(r => ({
      ...toYppRecord(r),
      channelId: String(r.channel_id), title: String(r.title), handle: r.handle == null ? null : String(r.handle),
      avatarUrl: r.avatar_url == null ? null : String(r.avatar_url), nicheName: r.niche_name == null ? null : String(r.niche_name),
      country: r.country == null ? null : String(r.country),
    })),
  };
}
