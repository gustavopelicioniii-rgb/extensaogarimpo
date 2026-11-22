import type { StudioNarration } from "@minerador/core";
import { StudioError } from "./files";

/** Modelo do /v1/audio/speech. A OpenAI anunciou o desligamento destes modelos em 06/01/2027: troque por OPENAI_TTS_MODEL quando houver substituto. */
export const DEFAULT_TTS_MODEL = "gpt-4o-mini-tts";
export const TTS_INPUT_LIMIT = 4096;

export interface WavInfo {
  format: number;
  channels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bitsPerSample: number;
  dataOffset: number;
  dataBytes: number;
  durationSec: number;
}

/** Lê o cabeçalho de um WAV. Tamanho de dados 0 ou 0xFFFFFFFF (áudio gerado em fluxo) vale "até o fim do arquivo". */
export function parseWav(buf: Buffer): WavInfo {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new StudioError("Áudio WAV inválido.", 502);
  let offset = 12;
  let fmt: Omit<WavInfo, "dataOffset" | "dataBytes" | "durationSec"> | null = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt " && body + 16 <= buf.length) {
      fmt = {
        format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4),
        byteRate: buf.readUInt32LE(body + 8), blockAlign: buf.readUInt16LE(body + 12), bitsPerSample: buf.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      if (!fmt || !fmt.byteRate || !fmt.blockAlign) throw new StudioError("Áudio WAV sem formato.", 502);
      const available = buf.length - body;
      const dataBytes = size === 0 || size === 0xffffffff || size > available ? available - (available % fmt.blockAlign) : size;
      return { ...fmt, dataOffset: body, dataBytes, durationSec: dataBytes / fmt.byteRate };
    }
    if (size === 0xffffffff) break;
    offset = body + size + (size % 2);
  }
  throw new StudioError("Áudio WAV sem dados.", 502);
}

/** Reescreve o WAV com cabeçalho canônico de 44 bytes e tamanhos corretos (players e o Remotion leem certo). */
export function normalizeWav(buf: Buffer): { wav: Buffer; info: WavInfo } {
  const info = parseWav(buf);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + info.dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(info.format, 20);
  header.writeUInt16LE(info.channels, 22);
  header.writeUInt32LE(info.sampleRate, 24);
  header.writeUInt32LE(info.byteRate, 28);
  header.writeUInt16LE(info.blockAlign, 32);
  header.writeUInt16LE(info.bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(info.dataBytes, 40);
  const wav = Buffer.concat([header, buf.subarray(info.dataOffset, info.dataOffset + info.dataBytes)]);
  return { wav, info: { ...info, dataOffset: 44 } };
}

export function createTtsClient(key: string, model = DEFAULT_TTS_MODEL, fetcher: typeof fetch = fetch) {
  const legacy = /^tts-1/.test(model);
  return {
    enabled: Boolean(key),
    model,
    /** Gera a fala de um trecho e devolve o WAV normalizado com a duração exata. */
    async speak(text: string, narration: Pick<StudioNarration, "voice" | "speed" | "instructions">): Promise<{ wav: Buffer; durationSec: number }> {
      if (!key) throw new StudioError("Configure OPENAI_API_KEY no .env e reinicie o Garimpo para gerar a voz.", 503);
      const input = text.trim();
      if (!input) throw new StudioError("Cena sem texto para narrar.");
      if (input.length > TTS_INPUT_LIMIT) throw new StudioError(`Cena com mais de ${TTS_INPUT_LIMIT} caracteres: divida o texto.`);
      const body: Record<string, unknown> = { model, input, voice: narration.voice, response_format: "wav", speed: narration.speed };
      if (!legacy && narration.instructions.trim()) body.instructions = narration.instructions.trim().slice(0, 4096);
      let res: Response;
      try {
        res = await fetcher("https://api.openai.com/v1/audio/speech", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(120_000),
        });
      } catch {
        throw new StudioError("Não consegui falar com a OpenAI. Tente de novo.", 502);
      }
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) throw new StudioError("A OpenAI recusou a chave ou o acesso ao modelo de voz.", 502);
        if (res.status === 429) throw new StudioError("A OpenAI atingiu o limite de uso ou de saldo.", 429);
        const detail = await res.json().then((j) => (j as { error?: { message?: string } } | null)?.error?.message ?? "").catch(() => "");
        throw new StudioError(`A OpenAI recusou a voz (HTTP ${res.status})${detail ? `: ${detail.slice(0, 160)}` : ""}.`, 502);
      }
      const { wav, info } = normalizeWav(Buffer.from(await res.arrayBuffer()));
      if (info.durationSec < 0.05) throw new StudioError("A OpenAI devolveu um áudio vazio.", 502);
      return { wav, durationSec: Math.round(info.durationSec * 1000) / 1000 };
    },
  };
}

export type TtsClient = ReturnType<typeof createTtsClient>;
