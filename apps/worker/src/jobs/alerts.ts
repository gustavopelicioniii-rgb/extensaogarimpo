/**
 * Alertas do Garimpo: vídeo que passou muito do normal do canal (outlier) e resumo semanal da base.
 * Ficam no painel; se TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID ou ALERT_WEBHOOK_URL existirem, também são enviados.
 */
import type { Rules } from "@minerador/core";
import type { Db } from "../db/client";

const DAY_MS = 86_400_000;

export interface AlertItem {
  id: number;
  kind: "outlier" | "weekly";
  title: string;
  body: string;
  url: string | null;
  createdAt: string;
  seenAt: string | null;
  sentAt: string | null;
  sendError: string | null;
}

interface AlertRow {
  id: number | string;
  kind: AlertItem["kind"];
  title: string;
  body: string;
  url: string | null;
  created_at: Date | string;
  seen_at: Date | string | null;
  sent_at: Date | string | null;
  send_error: string | null;
}
const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());
const toItem = (r: AlertRow): AlertItem => ({
  id: Number(r.id), kind: r.kind, title: r.title, body: r.body, url: r.url,
  createdAt: iso(r.created_at)!, seenAt: iso(r.seen_at), sentAt: iso(r.sent_at), sendError: r.send_error,
});
const fmtN = (n: number) => Math.round(n).toLocaleString("pt-BR");
const fmtX = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

async function insert(db: Db, now: Date, a: { kind: AlertItem["kind"]; key: string; title: string; body: string; url: string | null; payload: unknown }): Promise<boolean> {
  const { rows } = await db.query<{ id: number }>(
    `insert into alerts (kind, key, title, body, url, payload, created_at) values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (key) do nothing returning id`,
    [a.kind, a.key, a.title, a.body, a.url, JSON.stringify(a.payload), now.toISOString()],
  );
  return rows.length > 0;
}

/** Vídeos recentes muito acima do normal do canal. Um alerta por vídeo, nunca repetido. */
export async function scanOutlierAlerts(db: Db, rules: Rules, now: Date, limit = 20): Promise<number> {
  if (!rules.alertsEnabled) return 0;
  const { rows } = await db.query<{ video_id: string; title: string; outlier: number; views: number | null; is_short: boolean; channel_title: string; channel_id: string }>(
    `select v.video_id, v.title, v.outlier, v.views, v.is_short, c.title as channel_title, c.channel_id
       from videos v join channels c using (channel_id)
      where v.outlier >= $1 and v.published_at >= $2 and c.status = 'active'
        and ($3::boolean or exists (select 1 from folder_channels fc where fc.channel_id = c.channel_id))
        and not exists (select 1 from alerts a where a.key = 'outlier:' || v.video_id)
      order by v.outlier desc limit $4`,
    [rules.alertMinOutlier, new Date(now.getTime() - rules.alertMaxAgeDays * DAY_MS).toISOString(), Boolean(rules.alertAllChannels), limit],
  );
  let created = 0;
  for (const r of rows) {
    const ok = await insert(db, now, {
      kind: "outlier",
      key: `outlier:${r.video_id}`,
      title: `${fmtX(Number(r.outlier))}× o normal · ${r.channel_title}`,
      body: `${r.is_short ? "Short" : "Vídeo"} "${r.title}" está com ${r.views === null ? "?" : fmtN(Number(r.views))} views, ${fmtX(Number(r.outlier))} vezes a mediana do canal.`,
      url: `https://www.youtube.com/watch?v=${r.video_id}`,
      payload: { videoId: r.video_id, channelId: r.channel_id, outlier: Number(r.outlier) },
    });
    if (ok) created++;
  }
  return created;
}

/** Resumo da semana (no máximo um a cada 7 dias). */
export async function weeklySummary(db: Db, rules: Rules, now: Date): Promise<boolean> {
  if (!rules.alertsEnabled) return false;
  const week = Math.floor(now.getTime() / (7 * DAY_MS));
  const { rows: recent } = await db.query("select 1 from alerts where kind = 'weekly' and created_at > $1 limit 1", [new Date(now.getTime() - 6.5 * DAY_MS).toISOString()]);
  if (recent.length) return false;
  const since = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const [growth, videos, added, niches] = await Promise.all([
    db.query<{ title: string; subs_growth_7d: number }>(
      "select title, subs_growth_7d from channels where status = 'active' and subs_growth_7d > 0 order by subs_growth_7d desc limit 5"),
    db.query<{ title: string; outlier: number; channel_title: string }>(
      `select v.title, v.outlier, c.title as channel_title from videos v join channels c using (channel_id)
        where v.published_at >= $1 and v.outlier is not null order by v.outlier desc limit 5`, [since]),
    db.query<{ n: number }>("select count(*)::int as n from channels where added_at >= $1", [since]),
    db.query<{ name: string; n: number }>(
      `select n.name, count(*)::int as n from videos v join channels c using (channel_id) join niches n on n.id = c.niche_id
        where v.published_at >= $1 and v.outlier >= 3 group by n.name order by count(*) desc limit 3`, [since]),
  ]);
  const lines = [
    `Canais novos na base: ${fmtN(Number(added.rows[0]?.n ?? 0))}`,
    growth.rows.length ? `Mais cresceram (inscritos em 7 dias): ${growth.rows.map((r) => `${r.title} (+${fmtN(Number(r.subs_growth_7d))})`).join("; ")}` : "",
    videos.rows.length ? `Maiores outliers da semana: ${videos.rows.map((r) => `${fmtX(Number(r.outlier))}× ${r.channel_title}`).join("; ")}` : "",
    niches.rows.length ? `Nichos em alta (vídeos ≥ 3×): ${niches.rows.map((r) => `${r.name} (${r.n})`).join("; ")}` : "",
  ].filter(Boolean);
  return insert(db, now, { kind: "weekly", key: `weekly:${week}`, title: "Resumo semanal do Garimpo", body: lines.join("\n"), url: null, payload: { week } });
}

export interface DeliveryConfig {
  telegramToken?: string;
  telegramChatId?: string;
  webhookUrl?: string;
}

export function deliveryConfig(env: NodeJS.ProcessEnv = process.env): DeliveryConfig {
  return {
    telegramToken: env.TELEGRAM_BOT_TOKEN?.trim() || undefined,
    telegramChatId: env.TELEGRAM_CHAT_ID?.trim() || undefined,
    webhookUrl: env.ALERT_WEBHOOK_URL?.trim() || undefined,
  };
}
export const deliveryChannels = (cfg: DeliveryConfig) => [
  ...(cfg.telegramToken && cfg.telegramChatId ? ["telegram"] : []),
  ...(cfg.webhookUrl && /^https:\/\//.test(cfg.webhookUrl) ? ["webhook"] : []),
];

async function send(cfg: DeliveryConfig, a: { title: string; body: string; url: string | null }, fetcher: typeof fetch): Promise<void> {
  const text = `${a.title}\n\n${a.body}${a.url ? `\n${a.url}` : ""}`;
  if (cfg.telegramToken && cfg.telegramChatId) {
    const r = await fetcher(`https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ chat_id: cfg.telegramChatId, text: text.slice(0, 4000), disable_web_page_preview: false }),
    });
    if (!r.ok) throw new Error(`Telegram recusou (HTTP ${r.status}).`);
  }
  if (cfg.webhookUrl && /^https:\/\//.test(cfg.webhookUrl)) {
    // "content" serve para Discord; "text" para Slack e outros.
    const r = await fetcher(cfg.webhookUrl, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ content: text.slice(0, 1900), text, title: a.title, body: a.body, url: a.url }),
    });
    if (!r.ok) throw new Error(`Webhook recusou (HTTP ${r.status}).`);
  }
}

/** Envia os alertas ainda não enviados (dos últimos 3 dias). Sem configuração, não faz nada. */
export async function deliverAlerts(db: Db, now: Date, cfg = deliveryConfig(), fetcher: typeof fetch = fetch): Promise<{ sent: number; failed: number }> {
  if (!deliveryChannels(cfg).length) return { sent: 0, failed: 0 };
  const { rows } = await db.query<AlertRow>(
    "select * from alerts where sent_at is null and created_at > $1 order by created_at asc limit 20",
    [new Date(now.getTime() - 3 * DAY_MS).toISOString()],
  );
  let sent = 0, failed = 0;
  for (const r of rows) {
    try {
      await send(cfg, r, fetcher);
      await db.query("update alerts set sent_at = $2, send_error = null where id = $1", [r.id, now.toISOString()]);
      sent++;
    } catch (error) {
      await db.query("update alerts set send_error = $2 where id = $1", [r.id, (error as Error).message.slice(0, 300)]);
      failed++;
    }
  }
  return { sent, failed };
}

export async function sendTestAlert(cfg = deliveryConfig(), fetcher: typeof fetch = fetch): Promise<void> {
  if (!deliveryChannels(cfg).length) throw new Error("Configure TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID, ou ALERT_WEBHOOK_URL, no servidor.");
  await send(cfg, { title: "Teste do Garimpo", body: "Os alertas de outlier e o resumo semanal chegarão por aqui.", url: null }, fetcher);
}

/** Uma rodada completa: outliers, resumo semanal e envio. */
export async function runAlerts(db: Db, rules: Rules, now: Date, cfg = deliveryConfig(), fetcher: typeof fetch = fetch) {
  const outliers = await scanOutlierAlerts(db, rules, now);
  const weekly = await weeklySummary(db, rules, now);
  const delivery = await deliverAlerts(db, now, cfg, fetcher);
  return { outliers, weekly, ...delivery };
}

export async function listAlerts(db: Db, limit = 50): Promise<{ items: AlertItem[]; unseen: number }> {
  const [{ rows }, { rows: count }] = await Promise.all([
    db.query<AlertRow>("select * from alerts order by created_at desc, id desc limit $1", [limit]),
    db.query<{ n: number }>("select count(*)::int as n from alerts where seen_at is null"),
  ]);
  return { items: rows.map(toItem), unseen: Number(count[0]?.n ?? 0) };
}

export async function markAlertsSeen(db: Db, now: Date): Promise<void> {
  await db.query("update alerts set seen_at = $1 where seen_at is null", [now.toISOString()]);
}
