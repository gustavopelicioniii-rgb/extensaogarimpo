import { isShort } from "./metrics";
import type { Rules } from "./rules";
import { DAY_MS, round } from "./stats";

export interface CandidateChannel {
  subs: number | null;
  subsHidden: boolean;
  createdAt: Date | null;
}

export interface CandidateVideo {
  views: number | null;
  durationSec: number | null;
}

export interface CandidateDecision {
  accept: boolean;
  reason: string | null;
  /** Para ordenar os aceitos: views ÷ inscritos (ou views, se inscritos ocultos/zero). */
  score: number;
}

const fmt = (n: number) => new Intl.NumberFormat("pt-BR").format(n);

/**
 * Decide se um canal achado na descoberta entra na base.
 * Sem vídeo (descoberta por canais relacionados), só os filtros do canal valem.
 */
export function evaluateCandidate(
  channel: CandidateChannel,
  video: CandidateVideo | null,
  rules: Rules,
  now: Date,
): CandidateDecision {
  const subs = channel.subsHidden ? null : channel.subs;
  const views = video?.views ?? null;
  const score = views === null ? 0 : subs && subs > 0 ? round(views / subs, 2) : views;
  const reject = (reason: string): CandidateDecision => ({ accept: false, reason, score });

  if (rules.discoverMaxSubs > 0 && subs !== null && subs > rules.discoverMaxSubs) {
    return reject(`inscritos ${fmt(subs)} > ${fmt(rules.discoverMaxSubs)}`);
  }
  if (rules.discoverMaxChannelAgeDays > 0 && channel.createdAt) {
    const age = (now.getTime() - channel.createdAt.getTime()) / DAY_MS;
    if (age > rules.discoverMaxChannelAgeDays) {
      return reject(`canal com ${Math.round(age)} dias > ${rules.discoverMaxChannelAgeDays}`);
    }
  }
  if (video) {
    if (!rules.discoverIncludeShorts && isShort(video.durationSec, rules)) return reject("só trouxe Short");
    if (views === null || views < rules.discoverMinVideoViews) {
      return reject(`vídeo com ${views === null ? "?" : fmt(views)} views < ${fmt(rules.discoverMinVideoViews)}`);
    }
    if (subs !== null && subs > 0 && views / subs < rules.discoverMinViewsPerSub) {
      return reject(`views/inscrito ${round(views / subs, 2)} < ${rules.discoverMinViewsPerSub}`);
    }
  }
  return { accept: true, reason: null, score };
}

/**
 * Transforma o título de um vídeo numa busca: tira emojis, hashtags, marcações tipo
 * "(PARTE 2)" e pontuação, e corta em `maxWords` palavras.
 */
export function titleToQuery(title: string, maxWords = 8): string {
  return title
    .replace(/\p{Extended_Pictographic}|️|‍/gu, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/[|•·–—:;!?¿¡"“”'‘’«»…,.]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxWords)
    .join(" ")
    .trim();
}

export interface RefreshPriorityInput {
  ageDays: number | null;
  maxOutlier30d: number | null;
  lastVideoAt: Date | null;
}

export type RefreshTier = "hot" | "normal" | "cold";

/**
 * Intervalo de refresh do canal: frio (parado) espera mais; quente (novo ou estourando) espera menos.
 * Canal parado é frio mesmo que seja novo — não há vídeo novo para medir.
 */
export function refreshIntervalFor(
  m: RefreshPriorityInput,
  now: Date,
  rules: Rules,
): { hours: number; tier: RefreshTier } {
  const base = rules.refreshIntervalHours;
  const inactiveDays = m.lastVideoAt ? (now.getTime() - m.lastVideoAt.getTime()) / DAY_MS : Infinity;
  if (inactiveDays > rules.coldInactiveDays) return { hours: base * rules.coldIntervalFactor, tier: "cold" };
  const young = m.ageDays !== null && m.ageDays <= rules.hotMaxAgeDays;
  const hot = m.maxOutlier30d !== null && m.maxOutlier30d >= rules.hotMinOutlier;
  if (young || hot) return { hours: base * rules.hotIntervalFactor, tier: "hot" };
  return { hours: base, tier: "normal" };
}
