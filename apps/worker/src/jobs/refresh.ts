import { blockedChannelIds } from "../db/blocked-channels";
import { blockedNicheReason, type BlockedNiche, type Rules } from "@minerador/core";
import type { Db } from "../db/client";
import {
  getChannelStates,
  getRecentVideoIds,
  markChannelsGone,
  markRefreshed,
  markVideosListed,
  pruneVideoSnapshots,
  upsertChannels,
  type VideoRow,
} from "../db/repo";
import { BATCH_SIZE, chunk, type YouTubeClient } from "../youtube/client";
import { toChannelRow, toVideoRow } from "../youtube/mappers";
import { QuotaExceededError } from "../youtube/quota";
import { mapLimit } from "../parallel";
import { saveCollected } from "./recalc";

/** Leituras simultâneas no YouTube. */
const PARALLEL_READS = 8;

export interface RefreshContext {
  db: Db;
  yt: YouTubeClient;
  rules: Rules;
  clock?: () => Date;
  log?: (msg: string) => void;
}

export interface RefreshOptions {
  /** Como o canal entrou na base (só vale para canais novos). */
  discoveredVia?: string;
  /** Força reler a playlist de uploads de todos os canais. */
  fullVideoList?: boolean;
  /** Preserve a fila quando a coleta de um canal novo falhar antes de obter seus vídeos. */
  requireVideos?: boolean;
  /** Não apaga medições antigas no fim: quem chama em vários blocos limpa uma vez só. */
  skipPrune?: boolean;
  /** Nichos que não entram na base (só canais novos e junto com `requireVideos`, que lê os vídeos antes de gravar). */
  excludeNiches?: readonly BlockedNiche[];
}

export interface RefreshResult {
  requested: number;
  refreshed: number;
  videos: number;
  gone: string[];
  playlistsSkipped: number;
  quotaExhausted: boolean;
  quotaMessage?: string;
}

/**
 * Atualiza canais em lotes de 50:
 * channels.list (1 un./50 canais) → playlistItems.list (1 un./canal, pulado se nada mudou)
 * → videos.list (1 un./50 vídeos) → snapshots → recálculo das métricas.
 * Se a cota acabar, para no lote atual e devolve o parcial.
 */
export async function refreshChannels(
  ctx: RefreshContext,
  channelIds: readonly string[],
  opts: RefreshOptions = {},
): Promise<RefreshResult> {
  const { db, yt, rules } = ctx;
  const clock = ctx.clock ?? (() => new Date());
  const log = ctx.log ?? (() => undefined);
  const result: RefreshResult = {
    requested: channelIds.length,
    refreshed: 0,
    videos: 0,
    gone: [],
    playlistsSkipped: 0,
    quotaExhausted: false,
  };

  // Canal bloqueado nunca volta à base, venha o pedido de onde vier (extensão, painel ou linha de comando).
  const blocked = await blockedChannelIds(db, channelIds);
  if (blocked.size) log(`${blocked.size} ${blocked.size === 1 ? "canal bloqueado ignorado" : "canais bloqueados ignorados"}.`);
  const unique = [...new Set(channelIds)].filter((id) => !blocked.has(id));
  const batches = chunk(unique, BATCH_SIZE);
  try {
    for (const [i, ids] of batches.entries()) {
      const now = clock();
      log(`Lote ${i + 1}/${batches.length}: ${ids.length} canais`);
      const before = await getChannelStates(db, ids);

      const items = await yt.channelsByIds(ids);
      const found = new Set(items.map((c) => c.id));
      const gone = ids.filter((id) => !found.has(id) && before.has(id));
      if (gone.length) {
        await markChannelsGone(db, gone, now);
        result.gone.push(...gone);
      }
      let rows = items.map(toChannelRow);
      if (!opts.requireVideos) await upsertChannels(db, rows, now, opts.discoveredVia ?? "manual");

      // Decide de onde vêm os IDs de vídeo de cada canal.
      const listed: string[] = [];
      const recheckMs = rules.playlistRecheckDays * 86_400_000;
      const videoIds = (await mapLimit(rows, PARALLEL_READS, async (row): Promise<string[]> => {
        const prev = before.get(row.channel_id);
        const expected = Math.min(row.video_count ?? 0, rules.maxVideosPerChannel);
        const unchanged =
          !opts.fullVideoList &&
          prev !== undefined &&
          prev.video_count === row.video_count &&
          prev.stored_videos > 0 &&
          prev.stored_videos >= expected &&
          prev.videos_listed_at !== null &&
          now.getTime() - new Date(prev.videos_listed_at).getTime() < recheckMs;

        if (unchanged) {
          result.playlistsSkipped++;
          return getRecentVideoIds(db, row.channel_id, rules.maxVideosPerChannel);
        }
        if (row.uploads_playlist_id && (row.video_count ?? 1) > 0) {
          const ids = await yt.playlistVideoIds(row.uploads_playlist_id, rules.maxVideosPerChannel);
          listed.push(row.channel_id);
          return ids;
        }
        return [];
      })).flat();

      const videos = (await mapLimit(chunk([...new Set(videoIds)]), PARALLEL_READS, (part) => yt.videosByIds(part))).flat();
      const known = new Set(rows.map((r) => r.channel_id));
      let videoRows = videos
        .map((v) => toVideoRow(v, rules))
        .filter((v): v is VideoRow => v !== null && known.has(v.channel_id));
      if (opts.requireVideos) {
        const withVideos = new Set(videoRows.map(video => video.channel_id));
        rows = rows.filter(row => withVideos.has(row.channel_id));
        if (opts.excludeNiches?.length) {
          rows = rows.filter((row) => {
            if (before.has(row.channel_id)) return true;
            const reason = blockedNicheReason({ channelTitle: row.title, subs: row.subs_hidden ? null : row.subs,
              videos: videoRows.filter((video) => video.channel_id === row.channel_id) }, opts.excludeNiches!);
            if (reason) log(`${row.title}: fora da base, ${reason}.`);
            return !reason;
          });
          const kept = new Set(rows.map((row) => row.channel_id));
          videoRows = videoRows.filter((video) => kept.has(video.channel_id));
        }
        await upsertChannels(db, rows, now, opts.discoveredVia ?? "manual");
      }
      await saveCollected(db, rows.map((r) => r.channel_id), videoRows, rules, now);
      await markVideosListed(db, listed, now);
      await markRefreshed(db, rows.map((r) => r.channel_id), now);
      result.refreshed += rows.length;
      result.videos += videoRows.length;
    }
  } catch (error) {
    if (!(error instanceof QuotaExceededError)) throw error;
    result.quotaExhausted = true;
    result.quotaMessage = error.message;
    log(`Parado por cota: ${error.message}`);
  }

  if (!opts.skipPrune) await pruneOldSnapshots(db, rules, clock());
  return result;
}

/** Apaga as medições de vídeo fora do prazo de retenção. */
export async function pruneOldSnapshots(db: Db, rules: Rules, now: Date): Promise<void> {
  await pruneVideoSnapshots(db, new Date(now.getTime() - rules.videoSnapshotRetentionDays * 86_400_000));
}
