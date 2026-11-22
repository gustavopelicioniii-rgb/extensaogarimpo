import type { Rules } from "./rules";
import { DAY_MS, median, round } from "./stats";

/* ------------------------------------------------------------------ raridade */

export type Rarity = "lendario" | "epico" | "raro" | null;

/**
 * Selo do canal pelo maior outlier de 30 dias. Épico e Lendário exigem canal pequeno
 * (inscritos ocultos contam como pequeno): canal grande com outlier alto é menos raro.
 */
export function rarityOf(maxOutlier30d: number | null, subs: number | null, rules: Rules): Rarity {
  if (maxOutlier30d === null) return null;
  const small = subs === null || subs <= rules.rarityMaxSubs;
  if (small && maxOutlier30d >= rules.rarityLegendaryOutlier) return "lendario";
  if (small && maxOutlier30d >= rules.rarityEpicOutlier) return "epico";
  if (maxOutlier30d >= rules.rarityRareOutlier) return "raro";
  return null;
}

/* ------------------------------------------------------------------ TOP do dia */

/**
 * Pontuação do TOP: outlier, com meia-vida de 7 dias (o recente vale mais) e bônus para
 * canal pequeno, que é o mais fácil de modelar.
 */
export function topScore(outlier: number, publishedAt: Date, subs: number | null, now: Date): number {
  const ageDays = Math.max(0, (now.getTime() - publishedAt.getTime()) / DAY_MS);
  const recency = 0.5 ** (ageDays / 7);
  const boost = subs === null || subs <= 10_000 ? 1.5 : subs <= 100_000 ? 1 : 0.6;
  return round(outlier * recency * boost, 2);
}

/* ------------------------------------------------------------------ fase do nicho */

export type NichePhase = "poucos_dados" | "nascendo" | "crescendo" | "estavel" | "lotado";

export interface NicheStats {
  channels: number;
  /** Canais com até 90 dias. */
  young: number;
  /** Canais com outlier de 30 dias ≥ 5×. */
  hot: number;
  /** Outliers de 30 dias dos canais (para a mediana). */
  outliers: number[];
}

export interface NicheAssessment {
  phase: NichePhase;
  /** 0 a 100: quanto o nicho parece valer a pena agora. */
  score: number;
  youngShare: number;
  hotShare: number;
  medianOutlier: number | null;
}

/**
 * Heurística própria (não há fonte oficial): nicho com muitos canais novos e muitos vídeos
 * estourando está crescendo; nicho grande, sem canais novos ou com outliers baixos, está lotado.
 */
export function nichePhase(s: NicheStats): NicheAssessment {
  const med = median(s.outliers);
  if (s.channels < 3) return { phase: "poucos_dados", score: 0, youngShare: 0, hotShare: 0, medianOutlier: med };
  const youngShare = s.young / s.channels;
  const hotShare = s.hot / s.channels;
  let phase: NichePhase = "estavel";
  if (youngShare >= 0.4 && s.channels < 15) phase = "nascendo";
  else if (youngShare >= 0.25 && hotShare >= 0.2) phase = "crescendo";
  else if (s.channels >= 30 && (youngShare < 0.15 || (med ?? 0) < 1.5)) phase = "lotado";

  const outlierPart = med === null ? 0 : Math.min(1, Math.max(0, (med - 1) / 4));
  const score = Math.round(100 * Math.min(1, 0.45 * Math.min(1, hotShare * 2) + 0.35 * Math.min(1, youngShare * 2) + 0.2 * outlierPart));
  return { phase, score, youngShare: round(youngShare, 2), hotShare: round(hotShare, 2), medianOutlier: med };
}
