/**
 * Requisitos do Programa de Parcerias do YouTube (YPP) e RPM de referência, por canal.
 *
 * O YouTube não publica horas assistidas nem receita de canais alheios: tudo aqui é ESTIMATIVA.
 * - Horas assistidas = views de cada vídeo longo × duração × retenção típica para aquela duração.
 * - Views de Shorts em 90 dias = soma dos Shorts publicados nesse período (um mínimo).
 * - RPM de referência = faixa típica do nicho-mãe para público dos EUA × peso do país do canal.
 * Regras do YPP: 1.000 inscritos + (4.000 horas públicas em 12 meses OU 10 milhões de views de Shorts em 90 dias).
 * Nível de entrada (recursos de fãs): 500 inscritos + 3 envios em 90 dias + (3.000 horas OU 3 milhões de views de Shorts).
 */
import { catalogNiche, type CatalogNiche } from "./niche-catalog";

export const YPP = {
  full: { subs: 1000, watchHours: 4000, shortsViews90d: 10_000_000 },
  entry: { subs: 500, uploads90d: 3, watchHours: 3000, shortsViews90d: 3_000_000 },
} as const;

/** Retenção média típica pela duração do vídeo (fração assistida). Vídeo longo segura proporcionalmente menos. */
export function typicalRetention(durationSec: number): number {
  const min = durationSec / 60;
  if (min <= 3) return 0.55;
  if (min <= 8) return 0.45;
  if (min <= 15) return 0.38;
  if (min <= 30) return 0.3;
  if (min <= 60) return 0.24;
  return 0.18;
}

/** Margem da estimativa de retenção: o pior e o melhor caso realistas. */
const LOW = 0.7, HIGH = 1.3;

/**
 * RPM de longos (US$ por mil views) com público dos EUA, faixa típica de mercado por nicho-mãe.
 * Referência para comparar canais; o RPM próprio do nicho nas Configurações sempre vale mais.
 */
export const NICHE_RPM_US: Record<CatalogNiche, [number, number]> = {
  "Finanças e negócios": [8, 20],
  "Tecnologia e IA": [5, 12],
  "Documentários e ciência": [4, 9],
  "História e civilizações": [4, 8],
  "Guerras e militar": [4, 8],
  "True crime": [3, 7],
  "Notícias e política": [2.5, 6],
  "Viagens e lugares": [2.5, 6],
  "Estilo de vida": [2.5, 6],
  "Mitologia e religião": [2.5, 5],
  "Natureza e animais": [2.5, 5],
  "Histórias de terror": [2, 5],
  "Esportes": [1.5, 4],
  "Games": [1.5, 4],
  "Animação e desenhos": [1.5, 4],
  "React e entretenimento": [1, 3],
  "Música": [0.5, 2],
  "Infantil": [0.5, 2],
  "Outros": [1.5, 4],
};

/** Peso do país sobre o RPM dos EUA (anunciantes pagam bem menos fora dos mercados mais ricos). */
const COUNTRY_WEIGHT: Record<string, number> = {
  US: 1, CA: 0.85, AU: 0.85, GB: 0.8, NZ: 0.75, CH: 0.85, NO: 0.8, DK: 0.75, SE: 0.7, DE: 0.75, NL: 0.7, AT: 0.7,
  BE: 0.65, IE: 0.7, FI: 0.65, FR: 0.6, JP: 0.6, KR: 0.55, SG: 0.55, AE: 0.5, IT: 0.5, ES: 0.45, IL: 0.45,
  PT: 0.35, PL: 0.35, CZ: 0.35, SA: 0.4, MX: 0.3, BR: 0.3, AR: 0.25, CL: 0.3, CO: 0.25, ZA: 0.3, TR: 0.2,
  RU: 0.2, UA: 0.15, ID: 0.15, PH: 0.15, VN: 0.12, TH: 0.18, MY: 0.2, EG: 0.12, NG: 0.1, IN: 0.12, PK: 0.08, BD: 0.08,
};
/** Sem país no canal, o idioma dá uma pista do público. */
const LANGUAGE_WEIGHT: Record<string, number> = { en: 0.8, de: 0.7, fr: 0.55, ja: 0.6, ko: 0.55, it: 0.5, es: 0.35, pt: 0.3, ru: 0.2, tr: 0.2, id: 0.15, hi: 0.12, ar: 0.25 };

export type RpmBasis = "country" | "language" | "unknown";

export interface ReferenceRpm {
  longMin: number;
  longMax: number;
  niche: CatalogNiche;
  weight: number;
  basis: RpmBasis;
}

const cents = (v: number) => Math.round(v * 100) / 100;

export function referenceRpm(nicheName: string | null | undefined, country: string | null | undefined, language: string | null | undefined): ReferenceRpm {
  const niche = catalogNiche(nicheName);
  const [min, max] = NICHE_RPM_US[niche];
  const cc = country?.toUpperCase() ?? "";
  const lang = (language ?? "").toLowerCase().split(/[-_]/)[0] ?? "";
  const byCountry = cc ? (COUNTRY_WEIGHT[cc] ?? 0.3) : undefined;
  const byLanguage = LANGUAGE_WEIGHT[lang];
  const weight = byCountry ?? byLanguage ?? 0.4;
  const basis: RpmBasis = byCountry !== undefined ? "country" : byLanguage !== undefined ? "language" : "unknown";
  return { longMin: cents(min * weight), longMax: cents(max * weight), niche, weight, basis };
}

export interface YppVideo {
  views: number | null;
  durationSec: number | null;
  isShort: boolean;
  publishedAt: Date | string;
}

export type YppStatus = "monetized" | "eligible" | "likely" | "near" | "far" | "unknown";

export const YPP_STATUS_LABEL: Record<YppStatus, string> = {
  monetized: "Monetizado (anúncios ou membros vistos)",
  eligible: "Já cumpre os requisitos",
  likely: "Provavelmente cumpre",
  near: "Perto de cumprir",
  far: "Longe dos requisitos",
  unknown: "Sem dados suficientes",
};

export interface YppEstimate {
  status: YppStatus;
  subs: number | null;
  /** Horas assistidas estimadas nos últimos 12 meses (vídeos longos). */
  watchHours: { low: number; mid: number; high: number; source: "uploads-12m" | "growth-30d" };
  shortsViews90d: number;
  uploads90d: number;
  longUploads12m: number;
  /** Mediana de views dos longos publicados em 12 meses. */
  medianViewsLong: number | null;
  /** Progresso no melhor caminho (0 a 1+): horas ou Shorts, o que estiver mais perto. */
  progress: { subs: number | null; watchHours: number; shorts: number };
  /** Nível de entrada (recursos de fãs) atingido. */
  entryTier: boolean;
  /** A base não tem todos os vídeos do ano do canal: os números são um mínimo. */
  partial: boolean;
  reasons: string[];
}

const DAY = 86_400_000;
const round = (v: number) => Math.round(v);

function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function estimateYpp(input: {
  subs: number | null;
  subsHidden: boolean;
  videoCount: number | null;
  storedVideos: number;
  oldestStoredAt: Date | string | null;
  viewsGrowth30d: number | null;
  videos: readonly YppVideo[];
  monetizedSignal: boolean;
}, now: Date): YppEstimate {
  const t = now.getTime();
  const inDays = (v: YppVideo, d: number) => t - new Date(v.publishedAt).getTime() <= d * DAY;
  const longs12 = input.videos.filter(v => !v.isShort && (v.durationSec ?? 0) > 0 && inDays(v, 365));
  const shorts90 = input.videos.filter(v => v.isShort && inDays(v, 90));
  const uploads90d = input.videos.filter(v => inDays(v, 90)).length;

  let hours = 0, longViews = 0;
  for (const v of longs12) {
    const views = Math.max(0, v.views ?? 0), dur = v.durationSec ?? 0;
    hours += (views * dur * typicalRetention(dur)) / 3600;
    longViews += views;
  }
  // Canal com vídeos antigos ainda rendendo: a alta de views dos últimos 30 dias, projetada para o ano,
  // pode passar da soma dos envios do ano. Usa a mesma média de horas por view dos longos.
  let source: YppEstimate["watchHours"]["source"] = "uploads-12m";
  const allViews = input.videos.filter(v => inDays(v, 90)).reduce((s, v) => s + Math.max(0, v.views ?? 0), 0);
  const shortShare = allViews ? shorts90.reduce((s, v) => s + Math.max(0, v.views ?? 0), 0) / allViews : 0;
  if (input.viewsGrowth30d !== null && input.viewsGrowth30d > 0 && longViews > 0) {
    const projected = input.viewsGrowth30d * 12 * (1 - shortShare) * (hours / longViews);
    if (projected > hours) { hours = projected; source = "growth-30d"; }
  }
  const shortsViews90d = shorts90.reduce((s, v) => s + Math.max(0, v.views ?? 0), 0);
  const watchHours = { low: round(hours * LOW), mid: round(hours), high: round(hours * HIGH), source };
  const subs = input.subsHidden ? null : input.subs;
  // Parcial: o canal tem mais vídeos do que a base guardou e o mais antigo guardado é deste ano (pode faltar vídeo do período).
  const partial = input.videoCount !== null && input.storedVideos < input.videoCount
    && input.oldestStoredAt !== null && t - new Date(input.oldestStoredAt).getTime() < 365 * DAY;

  const progress = {
    subs: subs === null ? null : subs / YPP.full.subs,
    watchHours: watchHours.mid / YPP.full.watchHours,
    shorts: shortsViews90d / YPP.full.shortsViews90d,
  };
  const reasons: string[] = [];
  const fmt = (n: number) => n.toLocaleString("pt-BR");
  if (subs === null) reasons.push("Inscritos ocultos");
  else reasons.push(`${fmt(subs)} inscritos (mínimo ${fmt(YPP.full.subs)})`);
  reasons.push(`~${fmt(watchHours.mid)} horas assistidas em 12 meses (faixa ${fmt(watchHours.low)}–${fmt(watchHours.high)}; mínimo ${fmt(YPP.full.watchHours)})`);
  if (shortsViews90d > 0) reasons.push(`${fmt(shortsViews90d)} views de Shorts em 90 dias (mínimo ${fmt(YPP.full.shortsViews90d)})`);
  if (partial) reasons.push("A base não tem todos os vídeos do canal: os números são um mínimo");

  const subsOk = subs !== null && subs >= YPP.full.subs;
  const entryTier = subs !== null && subs >= YPP.entry.subs && uploads90d >= YPP.entry.uploads90d
    && (watchHours.mid >= YPP.entry.watchHours || shortsViews90d >= YPP.entry.shortsViews90d);

  let status: YppStatus;
  if (input.monetizedSignal) status = "monetized";
  else if (!input.videos.length) status = "unknown";
  else if (subsOk && (watchHours.low >= YPP.full.watchHours || shortsViews90d >= YPP.full.shortsViews90d)) status = "eligible";
  else if ((subsOk || subs === null) && (watchHours.mid >= YPP.full.watchHours || shortsViews90d >= YPP.full.shortsViews90d)) status = "likely";
  else if ((subs === null || subs >= YPP.entry.subs) && Math.max(progress.watchHours, progress.shorts) >= 0.5) status = "near";
  else status = "far";

  return {
    status, subs, watchHours, shortsViews90d, uploads90d, longUploads12m: longs12.length,
    medianViewsLong: medianOf(longs12.map(v => Math.max(0, v.views ?? 0))),
    progress: {
      subs: progress.subs === null ? null : Math.round(progress.subs * 100) / 100,
      watchHours: Math.round(progress.watchHours * 100) / 100,
      shorts: Math.round(progress.shorts * 100) / 100,
    },
    entryTier, partial, reasons,
  };
}

/** Resultado gravado pela varredura (channel_ypp), como a API devolve. */
export interface YppRecord {
  status: YppStatus;
  subs: number | null;
  watchHours: { low: number; mid: number; high: number };
  shortsViews90d: number;
  uploads90d: number;
  medianViewsLong: number | null;
  entryTier: boolean;
  partial: boolean;
  rpm: { min: number; max: number; source: string };
  monthlyViews: number | null;
  earnings: { min: number; max: number } | null;
  reasons: string[];
  computedAt: string;
}
