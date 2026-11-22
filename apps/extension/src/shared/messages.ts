/** Conteúdo → service worker: chamada à API do Garimpo. */
export interface ApiRequest {
  type: "grm-api";
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
}

export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string };

/** Só estas rotas podem ser chamadas pela extensão. */
export const ALLOWED_API = /^\/api\/(ext\/[\w/-]+(\?[\w=&%@.-]*)?|folders\/\d+\/channels(\/UC[\w-]{22})?)$/;

/** Página (mundo MAIN) ↔ conteúdo (mundo isolado), via window.postMessage. */
export interface BridgeRequest {
  source: "grm-content";
  id: number;
  kind: "player" | "channel" | "captions";
  videoId?: string;
}

export interface BridgeReply {
  source: "grm-main";
  id: number;
  data: unknown;
}

export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  name: string;
  kind: string | null;
}

/** Recorte do playerResponse que o YouTube já entregou para a página do vídeo. */
export interface PlayerInfo {
  videoId: string;
  title: string;
  channelId: string;
  author: string;
  viewCount: number | null;
  lengthSeconds: number | null;
  keywords: string[];
  publishDate: string | null;
  tracks: CaptionTrack[];
}

export interface PageChannel {
  id: string;
  vanityUrl: string | null;
}
