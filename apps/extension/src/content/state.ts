import type { ExtLookupResponse, ExtVideo } from "@minerador/core";
import type { ApiResult, BridgeReply, BridgeRequest } from "../shared/messages";
import { DEFAULT_SETTINGS, type Settings } from "../shared/settings";

export const state = {
  settings: { ...DEFAULT_SETTINGS } as Settings,
  /** Números de cada vídeo já consultado nesta aba. */
  data: new Map<string, ExtVideo>(),
  savedChannels: new Set<string>(),
  requested: new Set<string>(),
  pending: new Set<string>(),
  /** Vídeos com consulta em andamento agora (o selo mostra que está esperando). */
  inflight: new Set<string>(),
  /** Muda a cada navegação: tarefas assíncronas da página anterior se descartam. */
  navToken: 0,
  serverDown: false,
  /** Motivo da última consulta de vídeos que falhou (null = última deu certo). */
  lookupError: null as string | null,
  quotaExhausted:false,
  /** Vídeos já enviados pela captura passiva nesta aba. */
  observed: new Set<string>(),
  /** A extensão foi recarregada/atualizada: este script não fala mais com ela. */
  dead: false,
};

export async function api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<ApiResult<T>> {
  if (state.dead) return { ok: false, status: 0, error: "Extensão recarregada: atualize a página." };
  try {
    const res = (await chrome.runtime.sendMessage({ type: "grm-api", method, path, body })) as ApiResult<T> | undefined;
    const out = res ?? { ok: false, status: 0, error: "Sem resposta da extensão." };
    state.serverDown = !out.ok && out.status === 0;
    return out;
  } catch {
    state.dead = true;
    return { ok: false, status: 0, error: "Extensão recarregada: atualize a página." };
  }
}

/** Consulta números de vídeos agora (sem esperar o lote). */
export async function lookupNow(ids: string[]): Promise<Map<string, ExtVideo>> {
  const todo = ids.filter((id) => !state.data.has(id));
  for (let i = 0; i < todo.length; i += 100) {
    const chunk = todo.slice(i, i + 100);
    chunk.forEach((id) => state.requested.add(id));
    const res = await lookupChunk(chunk);
    if (!res.ok) {
      // Servidor fora: deixa tentar de novo depois.
      chunk.forEach((id) => state.requested.delete(id));
      break;
    }
  }
  return state.data;
}

export async function lookupChunk(videoIds: string[]) {
  const base = state.settings.serverUrl;
  videoIds.forEach((id) => state.inflight.add(id));
  const result = await api<ExtLookupResponse>("POST", "/api/ext/lookup", { videoIds, includeSavedChannels: state.settings.features.highlightChannels }).finally(() =>
    videoIds.forEach((id) => state.inflight.delete(id)),
  );
  state.lookupError = result.ok ? null : result.error;
  if (result.ok && base === state.settings.serverUrl) {
    const saved = new Set(result.data.savedChannelIds);
    for (const video of Object.values(result.data.videos)) {
      state.data.set(video.videoId, video);
      if (saved.has(video.channelId)) state.savedChannels.add(video.channelId);
      else state.savedChannels.delete(video.channelId);
    }
    if (result.data.quotaExhausted) state.quotaExhausted = true;
    else if (result.data.apiUsed) state.quotaExhausted = false;
  }
  return result;
}

/* ------------------------------------------------------------ ponte com o mundo da página */

let seq = 0;
const waiting = new Map<number, (data: unknown) => void>();

window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window) return;
  const reply = e.data as Partial<BridgeReply> | null;
  if (reply?.source !== "grm-main" || typeof reply.id !== "number") return;
  const done = waiting.get(reply.id);
  if (done) {
    waiting.delete(reply.id);
    done(reply.data);
  }
});

/** Pergunta ao script do mundo da página (dados que o YouTube já carregou). */
export function bridge<T>(kind: BridgeRequest["kind"], videoId?: string): Promise<T | null> {
  return new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, (d) => resolve((d as T) ?? null));
    const req: BridgeRequest = { source: "grm-content", id, kind, videoId };
    window.postMessage(req, location.origin);
    setTimeout(() => {
      if (waiting.delete(id)) resolve(null);
    }, 1500);
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function panelUrl(path: string): string {
  return state.settings.serverUrl.replace(/\/$/, "") + path;
}
