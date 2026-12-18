import type { Db } from "../db/client";
import { CHANNEL_LANGUAGE_SQL } from "../db/panel-repo";

/** Canais por consulta: a base inteira de uma vez passa do limite de 2 minutos do banco. */
const BATCH = 500;

/** Recalcula e grava o idioma de todos os canais ativos. Roda na rotina diária, não nas telas. */
export async function refreshChannelLanguages(db: Db): Promise<{ channels: number; changed: number }> {
  const ids = (await db.query<{ channel_id: string }>("select channel_id from channels where status = 'active' order by channel_id")).rows.map((r) => r.channel_id);
  let changed = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const res = await db.query(
      `update channels c set language = x.lang
       from (select c.channel_id, ${CHANNEL_LANGUAGE_SQL} as lang from channels c
             where c.channel_id in (select jsonb_array_elements_text($1::jsonb))) x
       where c.channel_id = x.channel_id and c.language is distinct from x.lang
       returning c.channel_id`,
      [JSON.stringify(ids.slice(i, i + BATCH))],
    );
    changed += res.rows.length;
  }
  // Estatísticas novas: o banco passa a saber quantos canais há em cada idioma e escolhe bem o plano dos filtros.
  if (changed) await db.query("analyze channels");
  return { channels: ids.length, changed };
}
