import {
  estimateEarnings,
  monetizationVerdict,
  monthlyViews,
  referenceRpm,
  resolveRpm,
  rulesRpm,
  type ChannelCard,
  type ChannelEarnings,
  type MonetizationCheck,
  type PublicEvidence,
  type Rules,
} from "@minerador/core";
import type { Db } from "./client";

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export interface NicheRpm {
  id: number;
  name: string;
  rpmMin: number | null;
  rpmMax: number | null;
  channels: number;
}

export async function getMonetizationCheck(db: Db, channelId: string): Promise<MonetizationCheck | null> {
  const { rows } = await db.query<{ videos_checked: number; videos_with_ads: number; membership: boolean; checked_at: Date | string }>(
    "select videos_checked, videos_with_ads, membership, checked_at from channel_monetization where channel_id = $1",
    [channelId],
  );
  const r = rows[0];
  return r
    ? { videosChecked: Number(r.videos_checked), videosWithAds: Number(r.videos_with_ads), membership: Boolean(r.membership), checkedAt: new Date(r.checked_at).toISOString() }
    : null;
}

/** Grava a conferência da extensão. Só para canais da base (a FK recusa os demais). */
export async function saveMonetizationCheck(db: Db, channelId: string, check: Omit<MonetizationCheck, "checkedAt">, now: Date): Promise<void> {
  if (!Number.isInteger(check.videosChecked) || !Number.isInteger(check.videosWithAds) || check.videosChecked < 0 || check.videosWithAds < 0 || check.videosWithAds > check.videosChecked)
    throw new Error("Conferência de anúncios inválida.");
  await db.query(
    `insert into channel_monetization (channel_id, videos_checked, videos_with_ads, membership, checked_at)
     values ($1, $2, $3, $4, $5)
     on conflict (channel_id) do update set videos_checked = excluded.videos_checked,
       videos_with_ads = excluded.videos_with_ads, membership = excluded.membership, checked_at = excluded.checked_at`,
    [channelId, check.videosChecked, check.videosWithAds, check.membership, now.toISOString()],
  );
}

async function nicheRpm(db: Db, nicheId: number | null): Promise<{ rpmMin: number | null; rpmMax: number | null } | null> {
  if (nicheId === null) return null;
  const { rows } = await db.query<{ rpm_min: unknown; rpm_max: unknown }>("select rpm_min, rpm_max from niches where id = $1", [nicheId]);
  return rows[0] ? { rpmMin: num(rows[0].rpm_min), rpmMax: num(rows[0].rpm_max) } : null;
}

/** Faixa de ganhos do mês + veredito de monetização de um canal da base. */
export async function loadChannelEarnings(
  db: Db,
  card: ChannelCard,
  rules: Rules,
  now: Date,
  evidence: readonly PublicEvidence[] = [],
): Promise<ChannelEarnings> {
  const [{ rows }, niche, check] = await Promise.all([
    db.query<{ views: unknown; published_at: Date | string; is_short: boolean }>(
      `select views, published_at, is_short from videos
        where channel_id = $1 and live_status is null and published_at <= $2
        order by published_at desc limit 50`,
      [card.channelId, now.toISOString()],
    ),
    nicheRpm(db, card.nicheId),
    getMonetizationCheck(db, card.channelId),
  ]);
  const mv = monthlyViews(
    { viewsGrowth30d: card.viewsGrowth30d, viewsGrowth7d: card.viewsGrowth7d, videos: rows.map((r) => ({ views: num(r.views), publishedAt: r.published_at, isShort: Boolean(r.is_short) })) },
    now,
  );
  // Sem nicho na base, fica o padrão das Configurações.
  const reference = card.nicheName ? referenceRpm(card.nicheName, card.country, card.language) : null;
  const { rpm, source } = resolveRpm(rulesRpm(rules), niche, reference);
  return {
    monetization: monetizationVerdict({ subs: card.subs, subsHidden: card.subsHidden, check, evidence }),
    estimate: mv ? estimateEarnings(mv, rpm, source) : null,
  };
}

export async function listNicheRpm(db: Db): Promise<NicheRpm[]> {
  const { rows } = await db.query<{ id: number; name: string; rpm_min: unknown; rpm_max: unknown; channels: unknown }>(
    `select n.id, n.name, n.rpm_min, n.rpm_max, count(c.channel_id) as channels
       from niches n left join channels c on c.niche_id = n.id
      group by n.id, n.name, n.rpm_min, n.rpm_max
      order by count(c.channel_id) desc, lower(n.name)`,
  );
  return rows.map((r) => ({ id: Number(r.id), name: r.name, rpmMin: num(r.rpm_min), rpmMax: num(r.rpm_max), channels: Number(r.channels) }));
}

/** RPM de longos do nicho; `null` nos dois volta ao padrão das regras. */
export async function setNicheRpm(db: Db, nicheId: number, rpmMin: number | null, rpmMax: number | null): Promise<boolean> {
  const valid = (v: number | null) => v === null || (Number.isFinite(v) && v >= 0 && v <= 1000);
  if ((rpmMin === null) !== (rpmMax === null) || !valid(rpmMin) || !valid(rpmMax)) throw new Error("Informe mínimo e máximo entre 0 e 1000, ou deixe os dois vazios.");
  const { rows } = await db.query<{ id: number }>("update niches set rpm_min = $2, rpm_max = $3 where id = $1 returning id", [nicheId, rpmMin, rpmMax]);
  return rows.length > 0;
}
