import type { ChannelSignals, PublicEvidence } from "@minerador/core";
import type { Db } from "../db/client";

export const LANGUAGE_SAMPLE_SIZE = 10;

export interface SignalVideo {
  video_id: string;
  published_at: string | Date;
  default_audio_language: string | null;
  description: string | null;
  paid_product_placement?: boolean | null;
}

export function normalizeLanguage(value: string): string | null {
  if (!/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i.test(value.trim())) return null;
  try {
    const { language } = new Intl.Locale(value.trim().replaceAll("_", "-"));
    return /^(und|mul|zxx)$/.test(language) ? null : language;
  } catch {
    return null;
  }
}

export function audioLanguage(video: SignalVideo): string | null {
  return normalizeLanguage(video.default_audio_language ?? "");
}

export function summarizeSignals(videos: readonly SignalVideo[], channelId: string): ChannelSignals {
  const ordered = [...videos].sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());
  const sample = ordered.slice(0, LANGUAGE_SAMPLE_SIZE);
  const codes = sample.map(audioLanguage).filter((code) => code !== null);
  const audioCounts: Record<string, number> = {};
  for (const code of codes) audioCounts[code] = (audioCounts[code] ?? 0) + 1;
  const language = codes.length >= 2 && codes.length * 2 >= sample.length && Object.keys(audioCounts).length === 1
    ? codes[0]!
    : null;
  const evidence = new Map<PublicEvidence["kind"], PublicEvidence>();
  for (const v of ordered) {
    const add = (kind: PublicEvidence["kind"]) => {
      if (!evidence.has(kind)) evidence.set(kind, { kind, videoId: v.video_id, publishedAt: new Date(v.published_at).toISOString() });
    };
    if (v.paid_product_placement === true) add("paid-placement");
    for (const match of (v.description ?? "").matchAll(/https?:\/\/[^\s<>"\])]+/gi)) {
      try {
        const link = new URL(match[0].replace(/[.,;!?]+$/, ""));
        if (/^(www\.)?youtube\.com$/i.test(link.hostname) && link.pathname === `/channel/${channelId}/join`) add("membership");
        if (/^(www\.)?patreon\.com$/i.test(link.hostname) && link.pathname !== "/") add("patreon");
      } catch {
        // Descrições podem conter links incompletos.
      }
    }
  }
  return { language, sampleSize: sample.length, audioCounts, evidence: [...evidence.values()] };
}

export async function loadChannelSignals(db: Db, channelId: string, now: Date): Promise<ChannelSignals> {
  const { rows } = await db.query<SignalVideo>(
    `select video_id, published_at, default_audio_language, description, paid_product_placement
       from videos where channel_id = $1 and live_status is null and published_at <= $2
       order by published_at desc, video_id limit 50`,
    [channelId, now.toISOString()],
  );
  return summarizeSignals(rows, channelId);
}
