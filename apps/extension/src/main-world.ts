/**
 * Roda no mundo da própria página do YouTube (MAIN), porque só aqui dá para ler o que o player
 * já carregou. Não faz nenhuma requisição: só lê dados da página e responde ao script da
 * extensão por postMessage.
 *
 * - "player": videoDetails do vídeo aberto (views exatas, tags, canal, legendas disponíveis).
 * - "channel": ID do canal da página de canal.
 * - "captions": as legendas que o player baixou para o vídeo (quando o CC é ligado), com o idioma de cada uma.
 */
import type { BridgeReply, BridgeRequest, CapturedCaption, CaptionTrack, PageChannel, PlayerInfo } from "./shared/messages";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

(() => {
  const w = window as unknown as { __grmMain?: boolean };
  if (w.__grmMain) return;
  w.__grmMain = true;

  const captured = new Map<string, CapturedCaption & { videoId: string }>();
  const capture = (url: string, text: string) => {
    try {
      const params = new URL(url, location.href).searchParams;
      const videoId = params.get("v");
      // Tradução automática do player não é a legenda do vídeo.
      if (!videoId || !text || params.get("tlang")) return;
      const languageCode = params.get("lang") ?? "";
      const kind = params.get("kind") || null;
      const key = `${videoId}|${languageCode}|${kind ?? ""}`;
      captured.delete(key);
      captured.set(key, { videoId, languageCode, kind, text });
      if (captured.size > 20) captured.delete(captured.keys().next().value!);
    } catch {
      // URL estranha: ignora
    }
  };

  // Observa (sem alterar) as respostas de legenda que o próprio player pede.
  const origFetch = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const p = origFetch.call(this as typeof globalThis, input, init);
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/api/timedtext")) {
        void p.then((r) => r.clone().text()).then((t) => capture(url, t)).catch(() => undefined);
      }
    } catch {
      // nunca atrapalha a página
    }
    return p;
  } as typeof window.fetch;

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    const u = String(url);
    if (u.includes("/api/timedtext")) {
      this.addEventListener("load", () => {
        try {
          capture(u, this.responseText);
        } catch {
          // resposta binária
        }
      });
    }
    return (origOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;

  const playerInfo = (): PlayerInfo | null => {
    const el = document.querySelector("#movie_player") as unknown as { getPlayerResponse?: () => unknown } | null;
    const resp = obj(el?.getPlayerResponse?.() ?? (window as unknown as Json).ytInitialPlayerResponse);
    const d = obj(resp.videoDetails);
    if (typeof d.videoId !== "string") return null;
    const micro = obj(obj(resp.microformat).playerMicroformatRenderer);
    const tracks = (obj(obj(resp.captions).playerCaptionsTracklistRenderer).captionTracks as unknown[] | undefined) ?? [];
    return {
      videoId: d.videoId,
      title: String(d.title ?? ""),
      channelId: String(d.channelId ?? ""),
      author: String(d.author ?? ""),
      viewCount: d.viewCount ? Number(d.viewCount) : null,
      lengthSeconds: d.lengthSeconds ? Number(d.lengthSeconds) : null,
      keywords: Array.isArray(d.keywords) ? d.keywords.map(String) : [],
      publishDate: typeof micro.publishDate === "string" ? micro.publishDate : typeof micro.uploadDate === "string" ? micro.uploadDate : null,
      tracks: tracks.map((t): CaptionTrack => {
        const o = obj(t);
        const name = obj(o.name);
        const runs = (name.runs as unknown[] | undefined)?.map((r) => String(obj(r).text ?? "")).join("");
        return {
          baseUrl: String(o.baseUrl ?? ""),
          languageCode: String(o.languageCode ?? ""),
          name: String(name.simpleText ?? runs ?? o.languageCode ?? ""),
          kind: typeof o.kind === "string" ? o.kind : null,
        };
      }),
    };
  };

  const pageChannel = (): PageChannel | null => {
    const browse = document.querySelector('ytd-browse[page-subtype="channels"]') as unknown as { data?: unknown } | null;
    for (const source of [browse?.data, (window as unknown as Json).ytInitialData]) {
      const meta = obj(obj(obj(source).metadata).channelMetadataRenderer);
      if (typeof meta.externalId === "string") return { id: meta.externalId, vanityUrl: typeof meta.vanityChannelUrl === "string" ? meta.vanityChannelUrl : null };
    }
    return null;
  };

  window.addEventListener("message", (e: MessageEvent) => {
    const req = e.data as Partial<BridgeRequest> | null;
    if (e.source !== window || req?.source !== "grm-content" || typeof req.id !== "number") return;
    let data: unknown = null;
    try {
      if (req.kind === "player") data = playerInfo();
      else if (req.kind === "channel") data = pageChannel();
      else if (req.kind === "captions" && req.videoId) data = [...captured.values()].filter((c) => c.videoId === req.videoId).reverse();
    } catch {
      data = null;
    }
    const reply: BridgeReply = { source: "grm-main", id: req.id, data };
    window.postMessage(reply, location.origin);
  });
})();
