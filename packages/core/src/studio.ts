import { studioStyleDefaults, type StudioStyleId } from "./studio-styles";

/**
 * Estúdio de vídeo: tipos e regras puras (sem I/O). O painel, o worker e a composição
 * do Remotion usam as mesmas funções, então a prévia e o MP4 final saem iguais.
 */

export type StudioFormat = "16:9" | "9:16";
export type StudioQuality = "1080p" | "720p";
export type SceneKind = "video" | "image" | "card";
export type NarrationMode = "tts" | "upload" | "none";
export const STOCK_SOURCES = ["pexels", "pixabay", "commons", "archive"] as const;
export type StockSource = (typeof STOCK_SOURCES)[number];
export const STOCK_NAMES: Record<StockSource, string> = {
  pexels: "Pexels", pixabay: "Pixabay", commons: "Wikimedia Commons", archive: "Internet Archive",
};
export const STOCK_LICENSES = ["public-domain", "cc0", "cc-by", "cc-by-sa"] as const;
export type StockLicense = { code: (typeof STOCK_LICENSES)[number]; url: string };
export const STOCK_LICENSE_NAMES: Record<StockLicense["code"], string> = {
  "public-domain": "Domínio público", cc0: "CC0", "cc-by": "CC BY", "cc-by-sa": "CC BY-SA",
};
export type StudioTrim = { startSec: number; endSec: number };
export type StudioLanguage = "pt-BR" | "en-US" | "es-ES";

export const SCENE_KINDS: readonly SceneKind[] = ["video", "image", "card"];
export const STUDIO_LANGUAGES: readonly StudioLanguage[] = ["pt-BR", "en-US", "es-ES"];
/** Vozes prontas do gpt-4o-mini-tts. A OpenAI indica marin e cedar como as de melhor qualidade. */
export const TTS_VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"] as const;
export type TtsVoice = (typeof TTS_VOICES)[number];

export const STUDIO_FPS = 30;
export const MIN_SCENE_SEC = 2;
export const MAX_SCENE_SEC = 60;
/** Respiro depois da fala de cada cena quando a narração é gerada por IA. */
export const SCENE_GAP_SEC = 0.3;
/** Palavras por segundo numa narração a 1× (cerca de 155 por minuto). */
const WORDS_PER_SEC = 2.6;

export interface StudioMix {
  video: number;
  image: number;
  card: number;
}

export interface StudioMedia {
  source: StockSource | "upload";
  /** ID no banco de mídia ou nome do arquivo enviado. */
  id: string;
  type: "video" | "image";
  /** Arquivo baixado na renderização; null quando o arquivo é seu. */
  downloadUrl: string | null;
  /** Versão leve para a prévia antes do download. */
  previewUrl: string | null;
  thumbUrl: string | null;
  /** Nome do arquivo local em .data/studio (media/ ou uploads/), quando já existe. */
  file: string | null;
  width: number;
  height: number;
  durationSec: number | null;
  author: string | null;
  authorUrl: string | null;
  pageUrl: string | null;
  title?: string;
  license?: StockLicense;
  trim?: StudioTrim;
}

export interface SceneAudio {
  file: string;
  durationSec: number;
  /** Assinatura do texto, voz e velocidade: se mudar, a fala precisa ser gerada de novo. */
  key: string;
}

export interface StudioScene {
  id: string;
  text: string;
  /** Frase curta dos cartões de texto. */
  headline: string;
  /** Palavras usadas na busca do banco de mídia. */
  query: string;
  kind: SceneKind;
  /** O tipo foi escolhido à mão: "Aplicar mistura" não muda. */
  locked: boolean;
  media: StudioMedia | null;
  durationSec: number;
  durationSource: "estimate" | "audio" | "manual";
  audio: SceneAudio | null;
  /** Movimento de câmera das cenas de imagem; sem valor, o vídeo sorteia pela cena. */
  motion?: SceneMotion;
  /** Como a cena entra (sobre a anterior). Sem valor: esmaecer. */
  transition?: SceneTransition;
  /** Filtro de cor da mídia. Sem valor: nenhum. */
  filter?: SceneFilter;
  /** Texto por cima da cena (título, legenda de rodapé ou chamada para ação). */
  overlay?: SceneOverlay | null;
}

/* ------------------------------------------------------------ transições, filtros e textos por cima */

export const SCENE_TRANSITIONS = ["fade", "cut", "slide-left", "slide-up", "zoom", "wipe", "blur"] as const;
export type SceneTransition = (typeof SCENE_TRANSITIONS)[number];
export const SCENE_TRANSITION_LABEL: Record<SceneTransition, string> = {
  fade: "Esmaecer", cut: "Corte seco", "slide-left": "Deslizar da direita", "slide-up": "Deslizar de baixo",
  zoom: "Zoom de entrada", wipe: "Cortina", blur: "Desfoque",
};

export const SCENE_FILTERS = ["none", "bw", "sepia", "warm", "cool", "vivid", "faded", "dramatic"] as const;
export type SceneFilter = (typeof SCENE_FILTERS)[number];
export const SCENE_FILTER_LABEL: Record<SceneFilter, string> = {
  none: "Nenhum", bw: "Preto e branco", sepia: "Sépia", warm: "Quente", cool: "Frio", vivid: "Vivo", faded: "Desbotado", dramatic: "Dramático",
};
/** Filtro CSS de cada opção (o mesmo na prévia e no MP4). */
export const SCENE_FILTER_CSS: Record<SceneFilter, string | undefined> = {
  none: undefined,
  bw: "grayscale(1) contrast(1.08)",
  sepia: "sepia(0.75) contrast(1.02)",
  warm: "sepia(0.25) saturate(1.25) hue-rotate(-8deg)",
  cool: "saturate(0.9) hue-rotate(12deg) brightness(1.02)",
  vivid: "saturate(1.45) contrast(1.08)",
  faded: "saturate(0.65) contrast(0.88) brightness(1.08)",
  dramatic: "contrast(1.3) saturate(0.85) brightness(0.92)",
};

export const OVERLAY_STYLES = ["title", "lower", "cta"] as const;
export type OverlayStyle = (typeof OVERLAY_STYLES)[number];
export const OVERLAY_STYLE_LABEL: Record<OverlayStyle, string> = { title: "Título no centro", lower: "Faixa no rodapé", cta: "Chamada para ação" };
export interface SceneOverlay {
  text: string;
  style: OverlayStyle;
}

/** Entrada da cena: opacidade, transform, recorte e desfoque no progresso p (0 → 1) da transição. */
export function transitionStyle(t: SceneTransition, p: number): { opacity: number; transform?: string; clipPath?: string; filter?: string } {
  const e = Math.min(1, Math.max(0, p));
  const ease = 1 - (1 - e) * (1 - e);
  switch (t) {
    case "cut": return { opacity: 1 };
    case "slide-left": return { opacity: 1, transform: `translateX(${((1 - ease) * 100).toFixed(2)}%)` };
    case "slide-up": return { opacity: 1, transform: `translateY(${((1 - ease) * 100).toFixed(2)}%)` };
    case "zoom": return { opacity: ease, transform: `scale(${(1.25 - 0.25 * ease).toFixed(4)})` };
    case "wipe": return { opacity: 1, clipPath: `inset(0 ${((1 - ease) * 100).toFixed(2)}% 0 0)` };
    case "blur": return { opacity: ease, filter: `blur(${((1 - ease) * 18).toFixed(1)}px)` };
    default: return { opacity: e };
  }
}

/* ------------------------------------------------------------ animação das imagens */

export const SCENE_MOTIONS = ["zoom-in", "zoom-out", "pan-left", "pan-right", "up", "down", "pulse", "diagonal"] as const;
export type SceneMotion = (typeof SCENE_MOTIONS)[number];
export const SCENE_MOTION_LABEL: Record<SceneMotion, string> = {
  "zoom-in": "Aproximar", "zoom-out": "Afastar", "pan-left": "Panorâmica esquerda", "pan-right": "Panorâmica direita",
  up: "Subir", down: "Descer", pulse: "Pulsar", diagonal: "Diagonal",
};

/** Movimento que a cena usa: o escolhido ou o sorteado pela semente (as 4 variações antigas). */
export function sceneMotion(motion: SceneMotion | null | undefined, seed: number): SceneMotion {
  return motion ?? (["zoom-in", "zoom-out", "up", "down"] as const)[seed % 4]!;
}

/** Transformação CSS do movimento no progresso `p` (0 a 1) da cena. */
export function motionTransform(motion: SceneMotion, p: number): string {
  const t = Math.min(1, Math.max(0, p));
  let scale = 1.12, dx = 0, dy = 0;
  switch (motion) {
    case "zoom-in": scale = 1.04 + 0.12 * t; break;
    case "zoom-out": scale = 1.16 - 0.12 * t; break;
    case "pan-left": dx = 3 - 6 * t; break;
    case "pan-right": dx = -3 + 6 * t; break;
    case "up": dy = 3 - 6 * t; break;
    case "down": dy = -3 + 6 * t; break;
    case "pulse": scale = 1.08 + 0.04 * Math.sin(t * Math.PI * 4); break;
    case "diagonal": scale = 1.06 + 0.1 * t; dx = -2.5 * t; dy = -2 * t; break;
  }
  return `scale(${scale.toFixed(4)}) translate(${dx.toFixed(3)}%, ${dy.toFixed(3)}%)`;
}

/** Sorteia um movimento por cena sem repetir o da cena anterior. */
export function shuffleMotions(scenes: StudioScene[], ids?: ReadonlySet<string>, random: () => number = Math.random): StudioScene[] {
  let previous: SceneMotion | undefined;
  return scenes.map((scene) => {
    if (scene.kind !== "image" || (ids && !ids.has(scene.id))) {
      previous = scene.kind === "image" ? scene.motion : previous;
      return scene;
    }
    const options = SCENE_MOTIONS.filter((m) => m !== previous);
    const motion = options[Math.floor(random() * options.length) % options.length]!;
    previous = motion;
    return { ...scene, motion };
  });
}

export type TtsEngine = "piper" | "openai";

/**
 * Vozes grátis do Piper (rodam no computador). Só as que o cartão do modelo marca como CC0 ou domínio público;
 * a Faber vem de uma base CC BY 4.0 (Hi-Fi TTS) e por isso entra nos créditos.
 */
export const LOCAL_VOICES = [
  { id: "pt_BR-faber-medium", language: "pt-BR", name: "Faber", path: "pt/pt_BR/faber/medium", credit: "Voz Faber do Piper, ajustada a partir do conjunto Hi-Fi TTS (CC BY 4.0)." },
  { id: "pt_BR-cadu-medium", language: "pt-BR", name: "Cadu", path: "pt/pt_BR/cadu/medium", credit: null },
  { id: "pt_BR-jeff-medium", language: "pt-BR", name: "Jeff", path: "pt/pt_BR/jeff/medium", credit: null },
  { id: "en_US-joe-medium", language: "en-US", name: "Joe", path: "en/en_US/joe/medium", credit: null },
  { id: "en_US-kristin-medium", language: "en-US", name: "Kristin", path: "en/en_US/kristin/medium", credit: null },
  { id: "en_US-john-medium", language: "en-US", name: "John", path: "en/en_US/john/medium", credit: null },
  { id: "en_US-norman-medium", language: "en-US", name: "Norman", path: "en/en_US/norman/medium", credit: null },
  { id: "es_ES-davefx-medium", language: "es-ES", name: "Davefx", path: "es/es_ES/davefx/medium", credit: null },
] as const;
export type LocalVoiceId = (typeof LOCAL_VOICES)[number]["id"];
export const LOCAL_VOICE_IDS = LOCAL_VOICES.map((v) => v.id) as [LocalVoiceId, ...LocalVoiceId[]];

export function defaultLocalVoice(language: StudioLanguage): LocalVoiceId {
  return LOCAL_VOICES.find((v) => v.language === language)?.id ?? "en_US-joe-medium";
}

export interface StudioNarration {
  mode: NarrationMode;
  /** Voz por IA: grátis no computador (Piper) ou paga (OpenAI). */
  engine: TtsEngine;
  localVoice: LocalVoiceId;
  voice: TtsVoice;
  speed: number;
  /** Tom da voz (só o gpt-4o-mini-tts usa). */
  instructions: string;
  upload: { file: string; name: string; durationSec: number } | null;
}

export interface StudioSettings {
  referenceVideo?: string;
  researchBrief?: string;
  style?: StudioStyleId;
  format: StudioFormat;
  quality: StudioQuality;
  language: StudioLanguage;
  mix: StudioMix;
  sources: StockSource[];
  /** Duração alvo de cada cena ao dividir o roteiro. */
  sceneSec: number;
  narration: StudioNarration;
  music: { file: string; name: string; volume: number } | null;
  captions: boolean;
  /** Aviso "Voz gerada por IA" no começo do vídeo. */
  aiLabel: boolean;
  /** Imagens e vídeos seus enviados antes das cenas; entram nas cenas ao dividir o roteiro. */
  references: StudioReference[];
}

export interface StudioReference {
  /** Mídia própria (source "upload"), pronta para ir para uma cena. */
  media: StudioMedia;
  /** Nome original do arquivo. */
  name: string;
  /** O que aparece na referência: ajuda a escolher a cena certa. */
  note: string;
}

export const MAX_REFERENCES = 300;

export interface StudioRenderInfo {
  file: string;
  at: string;
  durationSec: number;
  sizeBytes: number;
  quality: StudioQuality;
  credits: string;
}

export interface StudioVehicle {
  model: string;
  year: number;
}

export interface StudioProduction {
  style?: StudioStyleId;
  status: "running" | "failed" | "ready";
  phase: "scenes" | "media" | "voice" | "review";
  scriptKey: string;
  vehicle: StudioVehicle | null;
  error: string | null;
}

export interface StudioProject {
  id: number;
  title: string;
  script: string;
  settings: StudioSettings;
  scenes: StudioScene[];
  render: StudioRenderInfo | null;
  production?: StudioProduction | null;
  createdAt: string;
  updatedAt: string;
}

/** Compara metadados do arquivo. A imagem do take ainda precisa de revisão visual. */
export function vehicleMediaMatch(
  media: Pick<StudioMedia, "title" | "source">,
  vehicle: StudioVehicle,
): "match" | "uncertain" | "conflict" {
  if (!media.title || media.source === "upload") return "uncertain";
  const normalize = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
  const title = " " + normalize(media.title) + " ";
  const model = " " + normalize(vehicle.model) + " ";
  const matchedModel = model !== "  " && title.includes(model);
  const years = [...(matchedModel ? title.replace(model, " ") : title).matchAll(/\b(?:18|19|20)\d{2}\b/g)].map(([year]) => Number(year));
  if (years.length && !years.includes(vehicle.year)) return "conflict";
  return matchedModel && years.length > 0 && years.every((year) => year === vehicle.year) ? "match" : "uncertain";
}

export interface StudioProjectSummary {
  id: number;
  title: string;
  format: StudioFormat;
  durationSec: number;
  scenes: number;
  withMedia: number;
  thumbUrl: string | null;
  rendered: boolean;
  updatedAt: string;
}

export interface StockItem {
  source: StockSource;
  id: string;
  type: "video" | "image";
  width: number;
  height: number;
  durationSec: number | null;
  thumbUrl: string;
  previewUrl: string;
  downloadUrl: string;
  author: string | null;
  authorUrl: string | null;
  pageUrl: string;
  title?: string;
  license?: StockLicense;
}

export interface StockPage {
  items: StockItem[];
  page: number;
  hasMore: boolean;
}

export interface StudioStatus {
  /** Falso no painel da nuvem: renderizar exige o computador local. */
  enabled: boolean;
  reason: string | null;
  keys: { pexels: boolean; pixabay: boolean; commons?: boolean; archive?: boolean; openai: boolean; claude: boolean };
  /** Voz grátis (Piper): Python encontrado e motor já instalado. */
  localTts: { python: boolean; ready: boolean };
  ttsModel: string;
  voices: readonly string[];
  storage: { bytes: number; files: number } | null;
}

export function defaultStudioSettings(format: StudioFormat = "16:9", language: StudioLanguage = "pt-BR", style: StudioStyleId = "classic"): StudioSettings {
  return {
    style,
    format,
    quality: "1080p",
    language,
    ...studioStyleDefaults(style, format),
    sources: [...STOCK_SOURCES],
    narration: { mode: "tts", engine: "piper", localVoice: defaultLocalVoice(language), voice: "marin", speed: 1, instructions: "", upload: null },
    music: null,
    captions: format === "9:16",
    aiLabel: true,
    references: [],
  };
}

/* ------------------------------------------------------------ números */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Distribui `total` unidades inteiras na proporção de `values` (maiores restos ficam com a sobra). */
export function largestRemainder(values: number[], total = 100): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  if (!sum) return values.map((_, i) => (i === 0 ? total : 0));
  const exact = values.map((v) => (v / sum) * total);
  const floors = exact.map(Math.floor);
  let rest = total - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floors[i]! += 1;
    rest -= 1;
  }
  return floors;
}

/* ------------------------------------------------------------ mistura */

/** Mistura em inteiros que somam 100. Tudo zerado vira 100% cartões (o único tipo que não depende de chave). */
export function normalizeMix(mix: Partial<StudioMix>): StudioMix {
  const raw = SCENE_KINDS.map((k) => {
    const v = Number(mix[k]);
    return Number.isFinite(v) && v > 0 ? v : 0;
  });
  if (!raw.some((v) => v > 0)) return { video: 0, image: 0, card: 100 };
  const [video, image, card] = largestRemainder(raw);
  return { video: video!, image: image!, card: card! };
}

/** Mexe um controle e reparte o restante entre os outros dois, mantendo a proporção entre eles. */
export function rebalanceMix(mix: StudioMix, key: SceneKind, value: number): StudioMix {
  const v = clamp(Math.round(Number.isFinite(value) ? value : 0), 0, 100);
  const others = SCENE_KINDS.filter((k) => k !== key);
  const current = others.map((k) => Math.max(0, mix[k]));
  const parts = current.some((n) => n > 0) ? current : others.map(() => 1);
  const split = largestRemainder(parts, 100 - v);
  const next = { video: 0, image: 0, card: 0, [key]: v } as StudioMix;
  others.forEach((k, i) => (next[k] = split[i]!));
  return next;
}

/**
 * Escolhe o tipo de cada cena para a mistura valer em TEMPO de vídeo, não em número de cenas.
 * Cada cena vai para o tipo mais atrasado em relação à meta até ali, o que intercala os tipos
 * em vez de agrupar. Cenas com tipo fixado entram na conta e não mudam.
 */
export function allocateMix(durations: number[], mix: StudioMix, fixed: (SceneKind | null | undefined)[] = []): SceneKind[] {
  const target = normalizeMix(mix);
  const kinds = SCENE_KINDS.filter((k) => target[k] > 0);
  const used: Record<SceneKind, number> = { video: 0, image: 0, card: 0 };
  let elapsed = 0;
  return durations.map((raw, i) => {
    const duration = Math.max(0.1, Number.isFinite(raw) ? raw : 0);
    elapsed += duration;
    const deficit = (k: SceneKind) => (target[k] / 100) * elapsed - used[k];
    const kind = fixed[i] ?? kinds.reduce((best, k) => (deficit(k) > deficit(best) + 1e-9 ? k : best), kinds[0]!);
    used[kind] += duration;
    return kind;
  });
}

/** Mistura real das cenas, em % do tempo. */
export function mixShares(scenes: Pick<StudioScene, "kind" | "durationSec">[]): StudioMix {
  const sums = SCENE_KINDS.map((k) => scenes.filter((s) => s.kind === k).reduce((a, s) => a + Math.max(0, s.durationSec), 0));
  if (!sums.some((v) => v > 0)) return { video: 0, image: 0, card: 0 };
  const [video, image, card] = largestRemainder(sums);
  return { video: video!, image: image!, card: card! };
}

/* ------------------------------------------------------------ texto */

export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** Tempo de fala estimado, com uma pausa curta a cada fim de frase. */
export function estimateSeconds(text: string, speed = 1): number {
  const words = wordCount(text);
  if (!words) return 0;
  const pauses = (text.match(/[.!?…;:]+(?=\s|$)/g)?.length ?? 0) * 0.25;
  return round2((words / WORDS_PER_SEC + pauses) / clamp(Number.isFinite(speed) ? speed : 1, 0.25, 4));
}

export function projectDuration(scenes: Pick<StudioScene, "durationSec">[]): number {
  return round2(scenes.reduce((sum, s) => sum + Math.max(0, s.durationSec), 0));
}

const ABBREVIATION = /(?:^|\s)(?:mr|mrs|ms|dr|dra|prof|sr|sra|srta|jr|st|vs|etc|no|nº|av|e\.g|i\.e|u\.s|ex)\.$/i;

/** Frases de um parágrafo. Não corta em abreviações comuns nem em números como 1.5. */
export function splitSentences(text: string): string[] {
  const parts = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?…]["'”’)\]]*)\s+(?=["'“‘(¿¡]?[\p{Lu}\p{N}])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    const last = out[out.length - 1];
    if (last !== undefined && ABBREVIATION.test(last)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}

/**
 * Tira de um roteiro em Markdown o que não é para narrar: títulos, citações (notas de edição),
 * tabelas, blocos de código, `marcações` e [colchetes]. Se houver uma seção "Roteiro", usa só ela.
 * Linhas como "=== 01 GANCHO ===" viram quebra de bloco.
 */
export function cleanScript(raw: string): string {
  let lines = raw.replace(/\r\n?/g, "\n").split("\n");
  // Só um título que seja exatamente "Roteiro" (não "Roteiro modelado: …", que é o nome do arquivo).
  const start = lines.findIndex((l) => /^#{1,6}\s*(roteiro|script|narra[cç][aã]o|narration)\s*[:.]?\s*$/i.test(l.trim()));
  if (start >= 0) {
    const level = lines[start]!.trim().match(/^#+/)![0].length;
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      const heading = lines[i]!.trim().match(/^(#+)\s/);
      if (heading && heading[1]!.length <= level) {
        end = i;
        break;
      }
    }
    lines = lines.slice(start + 1, end);
  }
  const out: string[] = [];
  let fence = false;
  for (const original of lines) {
    const line = original.trim();
    if (/^(```|~~~)/.test(line)) {
      fence = !fence;
      out.push("");
      continue;
    }
    if (fence) continue;
    if (/^#{1,6}\s/.test(line) || line.startsWith(">") || /^([-*_])\1{2,}$/.test(line) || /^\|.*\|$/.test(line) || /^={2,}.*={2,}$/.test(line)) {
      out.push("");
      continue;
    }
    out.push(
      line
        .replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
        .replace(/`[^`]*`/g, " ")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/\[[^\]]*\]/g, " ")
        .replace(/(\*\*|__)(.+?)\1/g, "$2")
        .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,!?:;]|$)/g, "$1$2")
        .replace(/\s+([.,!?;:])/g, "$1")
        .replace(/\s{2,}/g, " ")
        .trim(),
    );
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Quebra uma frase longa demais em vírgulas, ponto e vírgula ou travessão; em último caso, por palavras. */
function splitLong(sentence: string, targetSec: number, speed: number): string[] {
  if (estimateSeconds(sentence, speed) <= targetSec * 1.8) return [sentence];
  const pieces = sentence.split(/(?<=[,;:—–])\s+/);
  const out: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const candidate = current ? `${current} ${piece}` : piece;
    if (current && estimateSeconds(candidate, speed) > targetSec * 1.2) {
      out.push(current);
      current = piece;
    } else current = candidate;
  }
  if (current) out.push(current);
  const perChunk = Math.max(4, Math.round(targetSec * WORDS_PER_SEC * speed));
  return out.flatMap((chunk) => {
    if (estimateSeconds(chunk, speed) <= targetSec * 1.8) return [chunk];
    const words = chunk.split(/\s+/);
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += perChunk) chunks.push(words.slice(i, i + perChunk).join(" "));
    return chunks;
  });
}

export interface SceneDraft {
  text: string;
  durationSec: number;
}

/**
 * Divide o roteiro em cenas de ~`targetSec` segundos de fala. Parágrafos sempre começam cena nova;
 * frases curtas seguidas se juntam, e frases longas demais se partem.
 */
export function splitScenes(script: string, opts: { targetSec?: number; speed?: number } = {}): SceneDraft[] {
  const target = clamp(opts.targetSec ?? 6, MIN_SCENE_SEC, 30);
  const speed = clamp(opts.speed ?? 1, 0.25, 4);
  const texts: string[] = [];
  for (const paragraph of script.split(/\n\s*\n/)) {
    const sentences = splitSentences(paragraph).flatMap((s) => splitLong(s, target, speed));
    const scenes: string[] = [];
    let current = "";
    for (const sentence of sentences) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (current && estimateSeconds(candidate, speed) > target * 1.15) {
        scenes.push(current);
        current = sentence;
      } else current = candidate;
    }
    if (current) {
      const previous = scenes[scenes.length - 1];
      // Sobra curtinha no fim do parágrafo: junta com a cena anterior se couber.
      if (previous && estimateSeconds(current, speed) < target * 0.35 && estimateSeconds(`${previous} ${current}`, speed) <= target * 1.8) {
        scenes[scenes.length - 1] = `${previous} ${current}`;
      } else scenes.push(current);
    }
    texts.push(...scenes);
  }
  return texts.map((text) => ({ text, durationSec: clamp(estimateSeconds(text, speed), MIN_SCENE_SEC, MAX_SCENE_SEC) }));
}

/** Distribui a duração de um áudio enviado entre as cenas, na proporção do texto de cada uma. */
export function alignToAudio(texts: string[], totalSec: number): number[] {
  if (!texts.length || !(totalSec > 0)) return texts.map(() => MIN_SCENE_SEC);
  const weights = texts.map((t) => Math.max(0.5, estimateSeconds(t)));
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((w) => round2((w / sum) * totalSec));
  out[out.length - 1] = round2(totalSec - out.slice(0, -1).reduce((a, b) => a + b, 0));
  return out;
}

const STOPWORDS: Record<string, Set<string>> = {
  en: new Set(("about above after again against almost along already also although always among another anyone anything around away back because been before being below between both bring came come could does doing done down during each either else enough even ever every everyone everything exactly first from gets getting give goes going gone good gonna great have having here hers herself himself however into itself just keep kind know last least less like little look made make many maybe more most much must myself need never next nothing once only other others ours ourselves over part really right said same says see seen should since some something soon still such sure take tell than thank that thats their theirs them themselves then there these they thing things think this those though through thus today together told took toward under until upon very want wants watch well went were what whatever when where whether which while whole whom whose will with within without would yeah year years your yours yourself yourselves first second third fourth also here's there's it's that's let's don't doesn't didn't can't won't isn't aren't you're they're we're i'm i've you've").split(" ")),
  pt: new Set(("agora ainda além algo algum alguma algumas alguns alguém ante antes apenas após aquela aquelas aquele aqueles aqui aquilo assim até cada coisa coisas com como contra contudo da daquele daqui das de dela delas dele deles demais depois desde dessa dessas desse desses desta destas deste destes deve devem dever dias disso disto dizer do dois dos durante ela elas ele eles embora enquanto então entre era eram essa essas esse esses esta estamos estas estava estavam este estes estou está estão eu fazer faz fazem feito fica ficar foi fora foram gente grande hoje isso isto já lhe lhes lugar mais mas me menos mesma mesmas mesmo mesmos meu meus minha minhas muita muitas muito muitos na nas nem nenhum nessa nesse nesta neste ninguém nossa nossas nosso nossos num numa nunca não nós onde ou outra outras outro outros para parte pela pelas pelo pelos pode podem poder porque porquê pouco primeiro primeira quais qual qualquer quando quanto quase que quem quer se seja sejam sem sempre sendo ser seu seus sido sim sobre sua suas também tanto tem temos tenho ter teu teus tipo toda todas todo todos trás tudo tão têm uma umas uns vai vamos você vocês vez vezes está estão será serão seria tinha tinham fosse podemos aqui coisa jeito vale veja vou").split(" ")),
  es: new Set(("ahora algo alguien algún alguna algunas alguno algunos ante antes aquel aquella aquellas aquellos aquí así aunque bien cada casi como con contra cosa cosas cual cuales cuando cuanto desde donde dónde durante ella ellas ello ellos entonces entre era eran esas ese eso esos esta estaba estado estamos estas este esto estos estoy está están fue fueron gran hace hacer hacia hasta hay luego mismo mucha muchas mucho muchos nada nadie nosotros nuestra nuestro nunca otra otras otro otros para pero poco porque primero puede pueden pues que quien quiere sea sean según será sido siempre siendo sobre solo también tanto tiene tienen todo todos tras usted ustedes vamos veces vez").split(" ")),
};

/** Palavras de busca sem IA: as mais frequentes do texto, sem palavras vazias. */
export function localKeywords(text: string, language: StudioLanguage = "pt-BR", max = 3): string {
  const stop = STOPWORDS[language.slice(0, 2)] ?? STOPWORDS.en!;
  const counts = new Map<string, { n: number; first: number }>();
  const words = text.toLocaleLowerCase(language).match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  words.forEach((raw, i) => {
    const word = raw.replace(/['’]s$/, "").replace(/['’-]+$/, "");
    if (word.length < 4 || stop.has(word) || stop.has(raw)) return;
    const entry = counts.get(word);
    if (entry) entry.n += 1;
    else counts.set(word, { n: 1, first: i });
  });
  return [...counts.entries()]
    .sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)
    .slice(0, max)
    .map(([word]) => word)
    .join(" ");
}

/** Frase curta para cartão de texto: o começo da primeira frase. */
export function headlineFrom(text: string, maxWords = 7): string {
  const first = splitSentences(text)[0] ?? text.trim();
  const words = first.replace(/[.!?…]+$/, "").split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(" ");
  return `${words.slice(0, maxWords).join(" ").replace(/[,;:—–-]+$/, "")}…`;
}

let sceneCounter = 0;
export function newSceneId(): string {
  sceneCounter = (sceneCounter + 1) % 1_000_000;
  return `s${Date.now().toString(36)}${sceneCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/** Cenas novas a partir do roteiro, já com tipo pela mistura, busca local e frase de cartão. */
export function scenesFromScript(script: string, settings: Pick<StudioSettings, "sceneSec" | "mix" | "language" | "narration">): StudioScene[] {
  const drafts = splitScenes(script, { targetSec: settings.sceneSec, speed: settings.narration.speed });
  const kinds = allocateMix(drafts.map((d) => d.durationSec), settings.mix);
  return drafts.map((d, i) => ({
    id: newSceneId(),
    text: d.text,
    headline: headlineFrom(d.text),
    query: localKeywords(d.text, settings.language),
    kind: kinds[i]!,
    locked: false,
    media: null,
    durationSec: d.durationSec,
    durationSource: "estimate",
    audio: null,
  }));
}

/** Reaplica a mistura às cenas sem tipo fixado. A mídia que não combina com o tipo novo sai. */
export function applyMix(scenes: StudioScene[], mix: StudioMix): StudioScene[] {
  const kinds = allocateMix(scenes.map((s) => s.durationSec), mix, scenes.map((s) => (s.locked ? s.kind : null)));
  return scenes.map((s, i) => {
    const kind = kinds[i]!;
    if (kind === s.kind) return s;
    return { ...s, kind, media: s.media && kind !== "card" && s.media.type === kind ? s.media : null };
  });
}

/** Palavras de uma referência: descrição + nome do arquivo (sem extensão, "-" e "_" viram espaço). */
function referenceWords(ref: StudioReference, language: StudioLanguage): Set<string> {
  const name = ref.name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_.]+/g, " ");
  return wordSet(`${ref.note} ${name}`, language);
}

function wordSet(text: string, language: StudioLanguage): Set<string> {
  const stop = STOPWORDS[language.slice(0, 2)] ?? STOPWORDS.en!;
  const words = text.toLocaleLowerCase(language).match(/[\p{L}\p{N}]+/gu) ?? [];
  // Sem acento depois do filtro: "câmera" e "camera" contam como a mesma palavra.
  return new Set(words.filter((w) => (w.length >= 3 || /\d/.test(w)) && !stop.has(w)).map((w) => w.normalize("NFD").replace(/\p{M}/gu, "")));
}

export interface DistributeOptions {
  /** Também troca cartões de texto (sem tipo fixado) pela referência. */
  replaceCards?: boolean;
  /** Quando as referências acabam, volta a usar do começo. */
  repeat?: boolean;
}

/**
 * Coloca as referências nas cenas que ainda não têm mídia. Primeiro casa pelas palavras em comum
 * (descrição/nome × texto/busca da cena); o que sobra segue a ordem do envio. A cena assume o tipo
 * da referência e fica com tipo fixado, para "Aplicar mistura" não tirar a mídia dela.
 */
export function distributeReferences(
  scenes: StudioScene[],
  references: StudioReference[],
  language: StudioLanguage = "pt-BR",
  opts: DistributeOptions = {},
): { scenes: StudioScene[]; used: number } {
  const inUse = new Set(scenes.flatMap((s) => (s.media?.source === "upload" && s.kind !== "card" ? [s.media.id] : [])));
  const free = references.filter((r) => !inUse.has(r.media.id));
  const targets = scenes
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => !(s.kind !== "card" && s.media) && (s.kind !== "card" || (opts.replaceCards && !s.locked)));
  if (!targets.length || !references.length) return { scenes, used: 0 };

  const assigned = new Map<number, StudioReference>();
  const refWords = free.map((r) => referenceWords(r, language));
  const sceneWords = new Map(targets.map(({ s, i }) => [i, wordSet(`${s.text} ${s.query}`, language)]));
  // Pares com palavras em comum, do mais forte para o mais fraco; empate fica com a cena mais cedo.
  const pairs: { r: number; i: number; score: number }[] = [];
  refWords.forEach((words, r) => {
    if (!words.size) return;
    for (const { i } of targets) {
      let score = 0;
      for (const w of sceneWords.get(i)!) if (words.has(w)) score += 1;
      if (score) pairs.push({ r, i, score });
    }
  });
  pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.r - b.r);
  const takenRefs = new Set<number>();
  for (const p of pairs) {
    if (takenRefs.has(p.r) || assigned.has(p.i)) continue;
    takenRefs.add(p.r);
    assigned.set(p.i, free[p.r]!);
  }
  const queue = free.filter((_, r) => !takenRefs.has(r));
  let cycle = 0;
  for (const { i } of targets) {
    if (assigned.has(i)) continue;
    if (queue.length) assigned.set(i, queue.shift()!);
    else if (opts.repeat) assigned.set(i, references[cycle++ % references.length]!);
    else break;
  }

  const next = scenes.map((s, i) => {
    const ref = assigned.get(i);
    return ref ? { ...s, kind: ref.media.type, locked: true, media: ref.media } : s;
  });
  return { scenes: next, used: assigned.size };
}

/** Resultado de busca → mídia da cena (o arquivo local só existe depois do download). */
export function stockToMedia(item: StockItem): StudioMedia {
  return {
    source: item.source, id: item.id, type: item.type, downloadUrl: item.downloadUrl, previewUrl: item.previewUrl, thumbUrl: item.thumbUrl,
    file: null, width: item.width, height: item.height, durationSec: item.durationSec, author: item.author, authorUrl: item.authorUrl, pageUrl: item.pageUrl,
    title: item.title, license: item.license,
  };
}

/* ------------------------------------------------------------ legendas e assinatura */

export interface CaptionChunk {
  text: string;
  startSec: number;
  endSec: number;
}

/** Blocos de legenda de até `maxWords` palavras, com tempo proporcional ao número de letras. */
export function captionChunks(text: string, durationSec: number, maxWords = 7): CaptionChunk[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length || !(durationSec > 0)) return [];
  const chunks: string[] = [];
  let current: string[] = [];
  for (const word of words) {
    current.push(word);
    const breakHere = current.length >= maxWords || (current.length >= 3 && /[.!?…;:,]$/.test(word));
    if (breakHere) {
      chunks.push(current.join(" "));
      current = [];
    }
  }
  if (current.length) {
    // Uma palavra solta no fim gruda no bloco anterior.
    if (current.length === 1 && chunks.length) chunks[chunks.length - 1] += ` ${current[0]}`;
    else chunks.push(current.join(" "));
  }
  const total = chunks.reduce((a, c) => a + c.length, 0);
  let cursor = 0;
  return chunks.map((chunk) => {
    const start = (cursor / total) * durationSec;
    cursor += chunk.length;
    return { text: chunk, startSec: round2(start), endSec: round2((cursor / total) * durationSec) };
  });
}

/** Hash FNV-1a de 32 bits em hexadecimal (estável entre navegador e Node). */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function ttsKey(text: string, narration: Pick<StudioNarration, "voice" | "speed" | "instructions">, model: string): string {
  return hashText([model, narration.voice, narration.speed.toFixed(2), narration.instructions.trim(), text.trim()].join("\u0001"));
}

/** Assinatura da fala de uma cena no motor escolhido: mudou texto, voz ou velocidade, gera de novo. */
export function voiceKey(text: string, narration: Pick<StudioNarration, "engine" | "localVoice" | "voice" | "speed" | "instructions">, openaiModel: string): string {
  if (narration.engine === "piper") return hashText(["piper", narration.localVoice, narration.speed.toFixed(2), text.trim()].join(String.fromCharCode(1)));
  return ttsKey(text, narration, openaiModel);
}

/* ------------------------------------------------------------ créditos */

const SOURCE_NAME = { ...STOCK_NAMES, upload: "arquivo próprio" };

/** Texto para a descrição do vídeo: de onde veio cada mídia e o aviso da voz sintética. */
export function creditsText(project: Pick<StudioProject, "title" | "settings" | "scenes">): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  project.scenes.forEach((scene) => {
    const m = scene.media;
    if (!m || scene.kind === "card" || m.source === "upload") return;
    const key = `${m.source}:${m.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const what = m.type === "video" ? "Vídeo" : "Foto";
    if (!m.license && !m.title) {
      lines.push(`${what}: ${m.author ?? "autor não informado"} no ${SOURCE_NAME[m.source]}${m.pageUrl ? ` — ${m.pageUrl}` : ""}`);
      return;
    }
    const credit = [m.title, m.author ?? "autor não informado", SOURCE_NAME[m.source], m.pageUrl].filter(Boolean).join(" · ");
    const license = m.license ? ` · ${STOCK_LICENSE_NAMES[m.license.code]} ${m.license.url} · editado para este vídeo` : "";
    lines.push(`${what}: ${credit}${license}`);
  });
  const out: string[] = [];
  const narration = project.settings.narration;
  if (narration.mode === "tts") {
    const local = narration.engine === "piper" ? LOCAL_VOICES.find((v) => v.id === narration.localVoice) : null;
    out.push(local ? `Narração com voz sintética gerada por IA (Piper, voz ${local.name}).` : "Narração com voz sintética gerada por IA (OpenAI).");
    if (local?.credit) out.push(local.credit);
  }
  if (lines.length) {
    const sources = [...new Set(project.scenes.flatMap((s) => (s.media && s.media.source !== "upload" && s.kind !== "card" ? [SOURCE_NAME[s.media.source]] : [])))];
    out.push(`Imagens e vídeos de banco: ${sources.join(" e ")}.`, "", ...lines);
  }
  return out.join("\n");
}

/* ------------------------------------------------------------ composição */

export interface RenderCaption {
  text: string;
  /** Quadros relativos ao começo da cena. */
  from: number;
  to: number;
}

export interface RenderScene {
  id: string;
  kind: SceneKind;
  from: number;
  durationInFrames: number;
  src: string | null;
  mediaType: "video" | "image" | null;
  /** Duração do clipe em quadros (para repetir quando a cena for mais longa). */
  mediaFrames: number | null;
  trimStartFrame?: number;
  trimEndFrame?: number;
  /** cover preenche o quadro; contain mostra inteira sobre um fundo desfocado (proporção muito diferente). */
  fit: "cover" | "contain";
  headline: string;
  captions: RenderCaption[];
  audioSrc: string | null;
  /** Varia o movimento de câmera das imagens. */
  seed: number;
  /** Movimento de câmera da imagem (escolhido ou sorteado pela semente). */
  motion: SceneMotion;
  transition?: SceneTransition;
  filter?: SceneFilter;
  overlay?: SceneOverlay | null;
}

export interface StudioRenderProps {
  [key: string]: unknown;
  style?: StudioStyleId;
  title: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  scenes: RenderScene[];
  narrationSrc: string | null;
  music: { src: string; volume: number } | null;
  captions: boolean;
  /** Texto do aviso de voz sintética, ou null. */
  aiLabel: string | null;
}

const AI_LABEL: Record<StudioLanguage, string> = { "pt-BR": "Voz gerada por IA", "en-US": "AI-generated voice", "es-ES": "Voz generada por IA" };

export function frameSize(format: StudioFormat, quality: StudioQuality): { width: number; height: number } {
  const long = quality === "1080p" ? 1920 : 1280;
  const short = quality === "1080p" ? 1080 : 720;
  return format === "16:9" ? { width: long, height: short } : { width: short, height: long };
}

export interface RenderUrls {
  /** URL de uma mídia; null quando ainda não há arquivo nem prévia. */
  media: (media: StudioMedia) => string | null;
  /** URL de um arquivo de .data/studio (voz, narração enviada, trilha). */
  file: (dir: "voice" | "uploads", file: string) => string;
}

/** Props da composição: a mesma conta de quadros vale para a prévia e para o MP4. */
export function buildRenderProps(
  project: Pick<StudioProject, "title" | "settings" | "scenes">,
  urls: RenderUrls,
  override: { quality?: StudioQuality; captions?: boolean; aiLabel?: boolean } = {},
): StudioRenderProps {
  const fps = STUDIO_FPS;
  const { settings } = project;
  const { width, height } = frameSize(settings.format, override.quality ?? settings.quality);
  const tts = settings.narration.mode === "tts";
  let elapsed = 0;
  let from = 0;
  const scenes: RenderScene[] = project.scenes.map((scene, i) => {
    elapsed += Math.max(0.1, scene.durationSec);
    const end = Math.max(from + 1, Math.round(elapsed * fps));
    const durationInFrames = end - from;
    const media = scene.kind !== "card" && scene.media ? scene.media : null;
    const src = media ? urls.media(media) : null;
    const trim = media?.type === "video" ? media.trim : undefined;
    const trimStartFrame = trim ? Math.floor(trim.startSec * fps) : undefined;
    const trimEndFrame = trim && trimStartFrame !== undefined ? Math.max(trimStartFrame + 1, Math.floor(trim.endSec * fps)) : undefined;
    const rendered: RenderScene = {
      id: scene.id,
      kind: media && src ? scene.kind : "card",
      from,
      durationInFrames,
      src: media ? src : null,
      mediaType: media && src ? media.type : null,
      // Duração dos bancos vem arredondada: repetir um pouco antes evita congelar o último quadro.
      mediaFrames: trimEndFrame !== undefined && trimStartFrame !== undefined
        ? trimEndFrame - trimStartFrame
        : media?.durationSec ? Math.max(1, Math.floor((media.durationSec - 0.2) * fps)) : null,
      trimStartFrame,
      trimEndFrame,
      fit: media && Math.abs(Math.log((media.width / Math.max(1, media.height)) / (width / height))) > 0.35 ? "contain" : "cover",
      headline: scene.headline || headlineFrom(scene.text),
      captions: captionChunks(scene.text, (scene.audio && tts ? scene.audio.durationSec : scene.durationSec)).map((c) => ({
        text: c.text,
        from: Math.round(c.startSec * fps),
        to: Math.min(durationInFrames, Math.max(Math.round(c.startSec * fps) + 1, Math.round(c.endSec * fps))),
      })),
      audioSrc: tts && scene.audio ? urls.file("voice", scene.audio.file) : null,
      seed: parseInt(hashText(scene.id).slice(0, 6), 16) + i,
      motion: "zoom-in",
    };
    rendered.motion = sceneMotion(scene.motion, rendered.seed);
    if (scene.transition && scene.transition !== "fade") rendered.transition = scene.transition;
    if (scene.filter && scene.filter !== "none") rendered.filter = scene.filter;
    if (scene.overlay?.text.trim()) rendered.overlay = { text: scene.overlay.text.trim(), style: scene.overlay.style };
    from = end;
    return rendered;
  });
  const upload = settings.narration.mode === "upload" ? settings.narration.upload : null;
  return {
    style: settings.style ?? "classic",
    title: project.title,
    width,
    height,
    fps,
    durationInFrames: Math.max(1, from),
    scenes,
    narrationSrc: upload ? urls.file("uploads", upload.file) : null,
    music: settings.music ? { src: urls.file("uploads", settings.music.file), volume: clamp(settings.music.volume, 0, 1) } : null,
    captions: override.captions ?? settings.captions,
    aiLabel: tts && (override.aiLabel ?? settings.aiLabel) ? AI_LABEL[settings.language] : null,
  };
}
