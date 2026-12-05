import type { Db } from "./client";

const json = (v: unknown) => JSON.stringify(v);

/** IDs da lista que estão bloqueados (removidos da base a pedido do usuário). */
export async function blockedChannelIds(db: Db, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { rows } = await db.query<{ channel_id: string }>(
    "select channel_id from blocked_channels where channel_id in (select jsonb_array_elements_text($1::jsonb))",
    [json(ids)],
  );
  return new Set(rows.map((r) => r.channel_id));
}

export interface BlockResult {
  blocked: { channelId: string; title: string | null; videos: number }[];
  missing: string[];
}

/**
 * Apaga os canais da base (com vídeos e tudo o que depende deles, por cascata) e os guarda em blocked_channels,
 * num comando SQL só (atômico). Irreversível: os dados coletados somem; o bloqueio impede que voltem.
 */
export async function blockChannels(db: Db, ids: readonly string[], reason: string): Promise<BlockResult> {
  const unique = [...new Set(ids)];
  if (!unique.length) return { blocked: [], missing: [] };
  const { rows } = await db.query<{ channel_id: string; title: string | null; videos: number | string }>(
    `with ids as (select jsonb_array_elements_text($1::jsonb) as id),
     before as (
       select c.channel_id, c.title, (select count(*) from videos v where v.channel_id = c.channel_id) as videos
         from channels c join ids on ids.id = c.channel_id
     ),
     ins as (
       insert into blocked_channels (channel_id, title, reason)
       select ids.id, b.title, $2 from ids left join before b on b.channel_id = ids.id
       on conflict (channel_id) do update set reason = excluded.reason, title = coalesce(excluded.title, blocked_channels.title)
       returning channel_id
     ),
     del as (delete from channels where channel_id in (select id from ids) returning channel_id)
     select b.channel_id, b.title, b.videos from before b
      where (select count(*) from ins) >= 0 and (select count(*) from del) >= 0`,
    [json(unique), reason],
  );
  const found = new Set(rows.map((r) => r.channel_id));
  return {
    blocked: rows.map((r) => ({ channelId: r.channel_id, title: r.title, videos: Number(r.videos) })),
    missing: unique.filter((id) => !found.has(id)),
  };
}

export interface BlockedChannel {
  channelId: string;
  title: string | null;
  reason: string;
  blockedAt: string;
}

/** Canais bloqueados, do mais recente ao mais antigo. */
export async function listBlockedChannels(db: Db): Promise<BlockedChannel[]> {
  const { rows } = await db.query<{ channel_id: string; title: string | null; reason: string; blocked_at: Date | string }>(
    "select channel_id, title, reason, blocked_at from blocked_channels order by blocked_at desc, channel_id",
  );
  return rows.map((r) => ({ channelId: r.channel_id, title: r.title, reason: r.reason, blockedAt: new Date(r.blocked_at).toISOString() }));
}

/** Tira o bloqueio: o canal pode voltar numa próxima descoberta (os dados apagados não voltam). */
export async function unblockChannel(db: Db, channelId: string): Promise<boolean> {
  const { rows } = await db.query("delete from blocked_channels where channel_id = $1 returning channel_id", [channelId]);
  return rows.length > 0;
}
