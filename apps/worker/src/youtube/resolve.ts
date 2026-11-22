import type { YouTubeClient } from "./client";

export type ChannelRef =
  | { kind: "id"; id: string }
  | { kind: "handle"; handle: string }
  | { kind: "username"; username: string }
  | { kind: "custom"; name: string }
  | { kind: "video"; videoId: string };

const CHANNEL_ID = /^UC[\w-]{22}$/;
const VIDEO_ID = /^[\w-]{11}$/;
const RESERVED_PATHS = new Set(["watch", "results", "feed", "playlist", "shorts", "live", "embed", "channel", "user", "c"]);

/** Interpreta ID, @handle ou URL de canal/vídeo. Retorna null se não reconhecer. */
export function parseChannelRef(raw: string): ChannelRef | null {
  const input = raw.trim();
  if (!input) return null;
  if (CHANNEL_ID.test(input)) return { kind: "id", id: input };
  if (/^@[^\s/?#]+$/.test(input)) return { kind: "handle", handle: decodeURIComponent(input) };

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
  const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const [first, second] = segments;

  if (host === "youtu.be") {
    return first && VIDEO_ID.test(first) ? { kind: "video", videoId: first } : null;
  }
  if (host !== "youtube.com") return null;

  if (first === "watch") {
    const v = url.searchParams.get("v");
    return v && VIDEO_ID.test(v) ? { kind: "video", videoId: v } : null;
  }
  if ((first === "shorts" || first === "live" || first === "embed") && second && VIDEO_ID.test(second)) {
    return { kind: "video", videoId: second };
  }
  if (first === "channel" && second && CHANNEL_ID.test(second)) return { kind: "id", id: second };
  if (first?.startsWith("@") && first.length > 1) return { kind: "handle", handle: first };
  if (first === "user" && second) return { kind: "username", username: second };
  if (first === "c" && second) return { kind: "custom", name: second };
  if (first && !RESERVED_PATHS.has(first) && segments.length <= 2) return { kind: "custom", name: first };
  return null;
}

export interface ResolveResult {
  input: string;
  channelId: string | null;
  error?: string;
  /** Resolvido via busca (100 unidades, pode errar). */
  viaSearch?: boolean;
}

/** Resolve referências para channel_id gastando o mínimo de cota. */
export async function resolveChannelRefs(yt: YouTubeClient, inputs: readonly string[]): Promise<ResolveResult[]> {
  const out: ResolveResult[] = new Array(inputs.length);
  const videoWaiting: { index: number; input: string; videoId: string }[] = [];

  for (const [index, input] of inputs.entries()) {
    const results = { push: (r: ResolveResult) => (out[index] = r) };
    const ref = parseChannelRef(input);
    if (!ref) {
      results.push({ input, channelId: null, error: "formato não reconhecido (use UC…, @handle ou URL do YouTube)" });
      continue;
    }
    switch (ref.kind) {
      case "id":
        results.push({ input, channelId: ref.id });
        break;
      case "handle": {
        const ch = await yt.channelByHandle(ref.handle);
        results.push(ch ? { input, channelId: ch.id } : { input, channelId: null, error: "handle não encontrado" });
        break;
      }
      case "username": {
        const ch = await yt.channelByUsername(ref.username);
        results.push(ch ? { input, channelId: ch.id } : { input, channelId: null, error: "usuário não encontrado" });
        break;
      }
      case "custom": {
        // URLs /c/nome não têm busca direta na API; tenta como handle (1 unidade) e só depois busca (100).
        const ch = await yt.channelByHandle(ref.name);
        if (ch) {
          results.push({ input, channelId: ch.id });
          break;
        }
        const id = await yt.searchChannelId(ref.name);
        results.push(id ? { input, channelId: id, viaSearch: true } : { input, channelId: null, error: "canal não encontrado" });
        break;
      }
      case "video":
        videoWaiting.push({ index, input, videoId: ref.videoId });
        break;
    }
  }

  if (videoWaiting.length) {
    // Vários links de vídeo saem numa chamada só (até 50 por unidade).
    const videos = await yt.videosByIds(videoWaiting.map((v) => v.videoId));
    const owner = new Map(videos.map((v) => [v.id, v.snippet?.channelId ?? null]));
    for (const { index, input, videoId } of videoWaiting) {
      const channelId = owner.get(videoId) ?? null;
      out[index] = channelId ? { input, channelId } : { input, channelId: null, error: "vídeo não encontrado" };
    }
  }
  return out;
}
