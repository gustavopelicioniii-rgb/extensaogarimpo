/**
 * Busca grátis de vídeos pelo yt-dlp (lê a página de resultados do YouTube, sem a API): não gasta a cota de
 * buscas (100 unidades cada). Devolve só os IDs dos vídeos; os detalhes e o canal vêm depois pela API
 * (videos.list, 1 unidade a cada 50 vídeos). Quando o YouTube pede para ir mais devagar, a rodada para:
 * nada de cookies, proxy ou troca de identidade para contornar o bloqueio.
 */
import { execFile } from "node:child_process";
import { isRateLimited } from "../jobs/transcripts";

/** Filtro "Data de envio: este mês" da página de resultados do YouTube. */
export const UPLOADED_THIS_MONTH = "EgIIBA==";

export type FreeSearch = (query: string, max: number) => Promise<string[]>;

/** Erro do yt-dlp quando o YouTube limita os pedidos (429 ou "confirme que não é um robô"). */
export class FreeSearchThrottled extends Error {}

export function searchUrl(query: string, filter = UPLOADED_THIS_MONTH): string {
  const params = new URLSearchParams({ search_query: query, sp: filter });
  return `https://www.youtube.com/results?${params.toString()}`;
}

/** IDs de vídeo da saída `yt-dlp --flat-playlist -J`, sem repetir e sem canais ou playlists. */
export function parseSearchOutput(stdout: string): string[] {
  const data = JSON.parse(stdout) as { entries?: { id?: unknown; ie_key?: unknown; url?: unknown }[] };
  const ids = new Set<string>();
  for (const e of data.entries ?? []) {
    if (typeof e.id !== "string" || !/^[\w-]{11}$/.test(e.id)) continue;
    if (e.ie_key !== undefined && e.ie_key !== "Youtube") continue;
    ids.add(e.id);
  }
  return [...ids];
}

/** yt-dlp no PATH ou em GARIMPO_YTDLP. */
export function ytDlpSearch(bin = process.env.GARIMPO_YTDLP?.trim() || "yt-dlp"): FreeSearch {
  return (query, max) => new Promise((resolve, reject) => {
    execFile(bin, ["--flat-playlist", "-J", "--no-warnings", "--playlist-end", String(max), searchUrl(query)],
      { maxBuffer: 64 * 1024 * 1024, timeout: 120_000, windowsHide: true }, (error, stdout, stderr) => {
        if (error) {
          const message = (stderr || error.message).trim().split("\n").at(-1)?.slice(0, 300) || "yt-dlp falhou";
          return reject(isRateLimited(message) ? new FreeSearchThrottled(message) : new Error(message));
        }
        try { resolve(parseSearchOutput(stdout)); } catch { reject(new Error("Resposta do yt-dlp ilegível")); }
      });
  });
}
