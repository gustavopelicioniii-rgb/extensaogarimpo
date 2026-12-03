import { execFile } from "node:child_process";
import type { Db } from "../db/client";

/**
 * Transcrição grátis pela legenda do próprio YouTube: o yt-dlp lista as faixas (manual e automática)
 * sem baixar o vídeo, e o texto vem do arquivo json3 da faixa escolhida. Nada de API paga nem Whisper.
 */

export type CaptionFormat = { ext?: string; url?: string };
export type CaptionTracks = Record<string, CaptionFormat[] | undefined>;
export type CaptionChoice = { language: string; kind: "manual" | "auto"; url: string };

const primary = (tag: string | null | undefined) => (tag ?? "").toLowerCase().replace("_", "-").split("-")[0] ?? "";
const json3 = (formats: CaptionFormat[] | undefined) => formats?.find(f => f.ext === "json3" && typeof f.url === "string")?.url;

/**
 * Escolhe a faixa que mais se aproxima da fala original:
 * 1) legenda manual no idioma do áudio; 2) automática original ("xx-orig") no idioma do áudio;
 * 3) automática no idioma do áudio; 4) sem idioma conhecido, a única "-orig" (vídeo dublado tem várias);
 * 5) qualquer legenda manual. Traduções automáticas para outros idiomas nunca entram.
 */
export function pickCaptionTrack(manual: CaptionTracks, auto: CaptionTracks, audioLanguage: string | null): CaptionChoice | null {
  const audio = primary(audioLanguage);
  const manualKeys = Object.keys(manual).filter(k => k !== "live_chat");
  const autoKeys = Object.keys(auto);
  const origs = autoKeys.filter(k => k.endsWith("-orig"));
  if (audio) {
    for (const k of manualKeys) if (primary(k) === audio) { const url = json3(manual[k]); if (url) return { language: k, kind: "manual", url }; }
    for (const k of [...origs.filter(k => primary(k) === audio), audio, ...autoKeys.filter(k => primary(k) === audio)]) {
      const url = json3(auto[k]); if (url) return { language: k.replace(/-orig$/, ""), kind: "auto", url };
    }
  } else if (origs.length === 1) {
    const url = json3(auto[origs[0]!]); if (url) return { language: origs[0]!.replace(/-orig$/, ""), kind: "auto", url };
  }
  for (const k of manualKeys) { const url = json3(manual[k]); if (url) return { language: k, kind: "manual", url }; }
  return null;
}

type Json3 = { events?: { segs?: { utf8?: string }[] }[] };

/** Converte a legenda json3 em texto corrido, sem marcações como [Música] e sem repetições de linha. */
export function json3ToText(data: Json3): string {
  const lines: string[] = [];
  for (const event of data.events ?? []) {
    const line = (event.segs ?? []).map(s => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
    if (!line || /^\[[^\]]{1,30}\]$/.test(line) || line === lines.at(-1)) continue;
    lines.push(line);
  }
  return lines.join(" ").replace(/\s+([,.!?;:])/g, "$1").replace(/\s+/g, " ").trim();
}

export type TranscriptOutcome = { status: "ok"; text: string; language: string; kind: "manual" | "auto" } | { status: "no_captions" };

export type CaptionSource = (videoId: string) => Promise<{ subtitles?: CaptionTracks; automatic_captions?: CaptionTracks; language?: string | null }>;
/** Bloqueio por excesso de pedidos: não é culpa do vídeo, então não gasta tentativa e a rodada para. */
export const isRateLimited = (error: string) => /\b429\b|Too Many Requests|not a bot|VPN or a proxy/i.test(error);
export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** yt-dlp (no PATH ou em GARIMPO_YTDLP) só para listar as faixas; não baixa vídeo nem áudio. */
export function ytDlpCaptions(bin = process.env.GARIMPO_YTDLP?.trim() || "yt-dlp"): CaptionSource {
  return videoId => new Promise((resolve, reject) => {
    execFile(bin, ["-J", "--skip-download", "--no-warnings", "--no-playlist", `https://www.youtube.com/watch?v=${videoId}`],
      { maxBuffer: 64 * 1024 * 1024, timeout: 120_000, windowsHide: true }, (error, stdout, stderr) => {
        if (error) return reject(new Error((stderr || error.message).trim().split("\n").at(-1)?.slice(0, 300) || "yt-dlp falhou"));
        try { resolve(JSON.parse(stdout)); } catch { reject(new Error("Resposta do yt-dlp ilegível")); }
      });
  });
}

export async function transcribeFromCaptions(videoId: string, audioLanguage: string | null, source: CaptionSource, fetcher: Fetcher = fetch): Promise<TranscriptOutcome> {
  const info = await source(videoId);
  const choice = pickCaptionTrack(info.subtitles ?? {}, info.automatic_captions ?? {}, audioLanguage || info.language || null);
  if (!choice) return { status: "no_captions" };
  const res = await fetcher(choice.url);
  if (!res.ok) throw new Error(`Legenda indisponível agora (HTTP ${res.status})`);
  const text = json3ToText(await res.json() as Json3);
  if (!text) return { status: "no_captions" };
  return { status: "ok", text, language: choice.language, kind: choice.kind };
}

export type PendingVideo = { videoId: string; audioLanguage: string | null };

/**
 * Vídeos longos ainda sem transcrição, os que mais se destacaram primeiro (outlier, depois views). Sem legenda não volta;
 * erro passageiro volta depois de 1 dia, no máximo 3 tentativas.
 */
export async function videosWithoutTranscript(db: Db, opts: { days: number; limit: number; now?: Date }): Promise<PendingVideo[]> {
  const since = new Date((opts.now ?? new Date()).getTime() - opts.days * 86_400_000).toISOString();
  const { rows } = await db.query<{ video_id: string; default_audio_language: string | null }>(
    `select v.video_id, v.default_audio_language from videos v
       join channels c using (channel_id)
       left join production_transcripts t on t.video_id = v.video_id
       left join transcript_attempts a on a.video_id = v.video_id
      where c.status = 'active' and not v.is_short and coalesce(v.duration_sec, 0) > 60
        and (v.live_status is null or v.live_status = 'none')
        and v.published_at >= $1::timestamptz and t.video_id is null
        and (a.video_id is null or (a.status = 'error' and a.tries < 3 and a.attempted_at < now() - interval '1 day'))
      order by v.outlier desc nulls last, v.views desc nulls last, v.published_at desc, v.video_id limit $2`, [since, opts.limit]);
  return rows.map(r => ({ videoId: r.video_id, audioLanguage: r.default_audio_language }));
}

async function record(db: Db, videoId: string, status: "ok" | "no_captions" | "error", error: string | null) {
  await db.query(`insert into transcript_attempts (video_id, status, error) values ($1, $2, $3)
    on conflict (video_id) do update set status = excluded.status, error = excluded.error,
      tries = transcript_attempts.tries + 1, attempted_at = now()`, [videoId, status, error]);
}

export async function saveTranscript(db: Db, videoId: string, outcome: Extract<TranscriptOutcome, { status: "ok" }>) {
  // Texto colado à mão ou da extensão vale mais que o automático: não sobrescreve.
  await db.query(`insert into production_transcripts (video_id, transcript, source, language, caption_kind) values ($1, $2, 'youtube', $3, $4)
    on conflict (video_id) do update set transcript = excluded.transcript, language = excluded.language,
      caption_kind = excluded.caption_kind, updated_at = now()
    where production_transcripts.source = 'youtube'`, [videoId, outcome.text.slice(0, 3_000_000), outcome.language, outcome.kind]);
}

export type TranscriptRun = { done: number; saved: number; noCaptions: number; errors: { videoId: string; error: string }[]; stoppedEarly: boolean };

/**
 * Busca as legendas uma de cada vez, com pausa entre vídeos, respeitando o limite do YouTube:
 * ao primeiro sinal de excesso de pedidos (429 / "confirm you're not a bot") para e deixa o resto para a próxima rodada.
 */
export async function runTranscripts(db: Db, videos: PendingVideo[], opts: {
  concurrency?: number; pauseMs?: number; source?: CaptionSource; fetcher?: Fetcher; log?: (line: string) => void;
} = {}): Promise<TranscriptRun> {
  const source = opts.source ?? ytDlpCaptions(), fetcher = opts.fetcher ?? fetch, pause = opts.pauseMs ?? 8000;
  const run: TranscriptRun = { done: 0, saved: 0, noCaptions: 0, errors: [], stoppedEarly: false };
  let next = 0;
  const worker = async () => {
    while (next < videos.length && !run.stoppedEarly) {
      const video = videos[next++]!;
      try {
        const outcome = await transcribeFromCaptions(video.videoId, video.audioLanguage, source, fetcher);
        if (outcome.status === "ok") { await saveTranscript(db, video.videoId, outcome); await record(db, video.videoId, "ok", null); run.saved++; }
        else { await record(db, video.videoId, "no_captions", null); run.noCaptions++; }
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        // Vídeo privado, removido ou com restrição de idade: não adianta tentar de novo.
        const gone = /Private video|Video unavailable|has been removed|confirm your age|members-only|This live event/i.test(error);
        const limited = isRateLimited(error);
        if (!limited) await record(db, video.videoId, gone ? "no_captions" : "error", error.slice(0, 500));
        run.errors.push({ videoId: video.videoId, error });
        if (limited) {
          run.stoppedEarly = true;
          opts.log?.("YouTube pediu para desacelerar: parando agora, o resto fica para a próxima rodada.");
        }
      }
      run.done++;
      if (run.done % 25 === 0) opts.log?.(`  ${run.done}/${videos.length} · ${run.saved} transcritos · ${run.noCaptions} sem legenda · ${run.errors.length} erros`);
      if (pause > 0 && !run.stoppedEarly) await new Promise(r => setTimeout(r, pause));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 1, 3)) }, worker));
  return run;
}
