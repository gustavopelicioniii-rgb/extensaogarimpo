import { listDueChannels } from "../db/repo";
import { chunk } from "../youtube/client";
import { quotaDay, QuotaManager } from "../youtube/quota";
import { pruneOldSnapshots, refreshChannels, type RefreshContext } from "./refresh";

/** Cota que as rodadas do dia deixam livre para o uso do painel; a última antes da virada pode gastar tudo. */
export const DAYTIME_QUOTA_FLOOR = 1_500;
const LAST_ROUND_HOURS = 3;
const MAX_FAILED = 10;

export interface ScheduledRefreshResult {
  due: number;
  attempted: number;
  refreshed: number;
  videos: number;
  quotaExhausted: boolean;
  /** Canais que falharam mesmo sozinhos: ficam para a próxima rodada. */
  failed: string[];
}

/**
 * Uma rodada agendada: canais vencidos em blocos de 50 até o prazo ou até o piso de cota.
 * Bloco com erro é refeito canal a canal, para um canal problemático não derrubar a rodada inteira.
 */
export async function scheduledRefresh(ctx: RefreshContext & { clock: () => Date }, deadline: number): Promise<ScheduledRefreshResult> {
  const now = ctx.clock();
  const ids = await listDueChannels(ctx.db, now, ctx.rules.refreshIntervalHours, 2_000);
  const result: ScheduledRefreshResult = { due: ids.length, attempted: 0, refreshed: 0, videos: 0, quotaExhausted: false, failed: [] };
  const lastRound = quotaDay(new Date(now.getTime() + LAST_ROUND_HOURS * 3_600_000)) !== quotaDay(now);
  const quota = new QuotaManager(ctx.db, ctx.rules, ctx.clock);
  const run = async (part: string[]) => {
    const r = await refreshChannels(ctx, part, { skipPrune: true });
    result.refreshed += r.refreshed;
    result.videos += r.videos;
    if (r.quotaExhausted) result.quotaExhausted = true;
  };

  let slowest = 0;
  for (const part of chunk(ids)) {
    // Só começa um bloco que cabe no prazo, pelo mais demorado até aqui: a função da nuvem é cortada no limite.
    const begun = Date.now();
    if (begun >= deadline || begun + slowest > deadline || result.quotaExhausted || result.failed.length >= MAX_FAILED) break;
    if (!lastRound && (await quota.status()).available <= DAYTIME_QUOTA_FLOOR) { result.quotaExhausted = true; break; }
    try {
      await run(part);
      result.attempted += part.length;
    } catch (error) {
      console.error(`Coleta agendada: bloco refeito canal a canal (${(error as Error).message}).`);
      for (const id of part) {
        if (Date.now() >= deadline || result.quotaExhausted || result.failed.length >= MAX_FAILED) break;
        try { await run([id]); } catch (cause) {
          result.failed.push(id);
          console.error(`Coleta agendada: ${id} falhou (${(cause as Error).message}).`);
        }
        result.attempted++;
      }
    }
    slowest = Math.max(slowest, Date.now() - begun);
  }
  await pruneOldSnapshots(ctx.db, ctx.rules, ctx.clock());
  return result;
}
