/**
 * Estimativa de ganhos e sinais de monetização de canais de terceiros.
 *
 * O YouTube não publica receita nem status de monetização de canais alheios. Tudo aqui é
 * estimativa: views do mês × RPM (US$ por mil views) configurado pelo usuário, e um veredito
 * "provável / improvável / sem sinal" a partir de sinais públicos (anúncios nos vídeos,
 * botão de membros, mínimo de inscritos do Programa de Parcerias).
 */
import type { PublicEvidence } from "./api";

/** US$ por mil views. Longos e Shorts pagam muito diferente. */
export interface RpmRange {
  longMin: number;
  longMax: number;
  shortMin: number;
  shortMax: number;
}

export type MonthlyViewsSource = "measured-30d" | "projected-7d" | "recent-uploads";

export const MONTHLY_VIEWS_SOURCE_LABEL: Record<MonthlyViewsSource, string> = {
  "measured-30d": "medidas nos últimos 30 dias",
  "projected-7d": "últimos 7 dias projetados para 30",
  "recent-uploads": "soma dos vídeos publicados nos últimos 30 dias, um mínimo",
};

export interface MonthlyViews {
  views: number;
  /** Fração das views que vem de Shorts (0 a 1), pela amostra de vídeos recentes. */
  shortShare: number;
  source: MonthlyViewsSource;
}

export interface EarningsVideo {
  views: number | null;
  publishedAt: Date | string;
  isShort: boolean;
}

const DAY_MS = 86_400_000;

/** Fração das views vinda de Shorts nos vídeos dos últimos 90 dias (ou de todos, se não houver). */
export function shortViewsShare(videos: readonly EarningsVideo[], now: Date): number {
  const since = now.getTime() - 90 * DAY_MS;
  const counted = videos.filter((v) => v.views !== null && v.views > 0);
  const recent = counted.filter((v) => new Date(v.publishedAt).getTime() >= since);
  const sample = recent.length ? recent : counted;
  const total = sample.reduce((sum, v) => sum + (v.views ?? 0), 0);
  if (!total) return 0;
  return sample.filter((v) => v.isShort).reduce((sum, v) => sum + (v.views ?? 0), 0) / total;
}

/** Views de um mês: medido (30 d) → projetado (7 d) → soma dos uploads recentes (piso). */
export function monthlyViews(
  input: { viewsGrowth30d: number | null; viewsGrowth7d: number | null; videos: readonly EarningsVideo[] },
  now: Date,
): MonthlyViews | null {
  const shortShare = shortViewsShare(input.videos, now);
  if (input.viewsGrowth30d !== null && input.viewsGrowth30d >= 0)
    return { views: Math.round(input.viewsGrowth30d), shortShare, source: "measured-30d" };
  if (input.viewsGrowth7d !== null && input.viewsGrowth7d >= 0)
    return { views: Math.round((input.viewsGrowth7d * 30) / 7), shortShare, source: "projected-7d" };
  const since = now.getTime() - 30 * DAY_MS;
  const recent = input.videos.filter((v) => v.views !== null && new Date(v.publishedAt).getTime() >= since);
  if (!recent.length) return null;
  const views = recent.reduce((sum, v) => sum + (v.views ?? 0), 0);
  const shorts = recent.filter((v) => v.isShort).reduce((sum, v) => sum + (v.views ?? 0), 0);
  return { views, shortShare: views ? shorts / views : 0, source: "recent-uploads" };
}

export interface EarningsEstimate {
  monthlyViews: number;
  shortShare: number;
  source: MonthlyViewsSource;
  /** Faixa mensal em US$. */
  min: number;
  max: number;
  currency: "USD";
  rpm: RpmRange;
  /**
   * "niche": RPM próprio do nicho nas Configurações; "reference": faixa típica do nicho-mãe ajustada pelo país;
   * "default": padrão das Configurações (sem nicho reconhecível).
   */
  rpmSource: "niche" | "reference" | "default";
}

/** Arredonda para leitura: centavos abaixo de US$ 10, dólares inteiros acima. */
export function roundMoney(value: number): number {
  return value < 10 ? Math.round(value * 100) / 100 : Math.round(value);
}

export function estimateEarnings(mv: MonthlyViews, rpm: RpmRange, rpmSource: EarningsEstimate["rpmSource"]): EarningsEstimate {
  const longK = (mv.views * (1 - mv.shortShare)) / 1000;
  const shortK = (mv.views * mv.shortShare) / 1000;
  const a = longK * rpm.longMin + shortK * rpm.shortMin;
  const b = longK * rpm.longMax + shortK * rpm.shortMax;
  return {
    monthlyViews: mv.views,
    shortShare: Math.round(mv.shortShare * 1000) / 1000,
    source: mv.source,
    min: roundMoney(Math.min(a, b)),
    max: roundMoney(Math.max(a, b)),
    currency: "USD",
    rpm,
    rpmSource,
  };
}

/** RPM do nicho (só longos) sobre a referência e o padrão; Shorts sempre seguem o padrão. */
export function resolveRpm(
  defaults: RpmRange,
  niche: { rpmMin: number | null; rpmMax: number | null } | null,
  reference?: { longMin: number; longMax: number } | null,
): { rpm: RpmRange; source: EarningsEstimate["rpmSource"] } {
  if (niche && niche.rpmMin !== null && niche.rpmMax !== null)
    return { rpm: { ...defaults, longMin: Math.min(niche.rpmMin, niche.rpmMax), longMax: Math.max(niche.rpmMin, niche.rpmMax) }, source: "niche" };
  if (reference) return { rpm: { ...defaults, longMin: reference.longMin, longMax: reference.longMax }, source: "reference" };
  return { rpm: defaults, source: "default" };
}

/* ---------------- monetização ---------------- */

export type MonetizationStatus = "likely" | "unlikely" | "unknown";

export const MONETIZATION_LABEL: Record<MonetizationStatus, string> = {
  likely: "Provavelmente monetizado",
  unlikely: "Provavelmente não monetizado",
  unknown: "Monetização sem sinal",
};

/** O Programa de Parcerias exige pelo menos mil inscritos. */
export const YPP_MIN_SUBS = 1000;

/** Resultado da conferência feita pela extensão nos vídeos recentes do canal. */
export interface MonetizationCheck {
  videosChecked: number;
  videosWithAds: number;
  /** Botão "Seja membro" na página do canal (recurso exclusivo de parceiros). */
  membership: boolean;
  checkedAt: string;
}

export interface MonetizationVerdict {
  status: MonetizationStatus;
  reasons: string[];
  check: MonetizationCheck | null;
}

export function monetizationVerdict(input: {
  subs: number | null;
  subsHidden: boolean;
  check: MonetizationCheck | null;
  evidence?: readonly PublicEvidence[];
}): MonetizationVerdict {
  const { check } = input;
  const reasons: string[] = [];
  const membership = Boolean(check?.membership) || Boolean(input.evidence?.some((e) => e.kind === "membership"));
  const small = !input.subsHidden && input.subs !== null && input.subs < YPP_MIN_SUBS;
  const ads = check ? check.videosWithAds : 0;

  if (membership) reasons.push("Tem assinatura de membros, recurso exclusivo do Programa de Parcerias");
  if (check && ads > 0) reasons.push(`Anúncios em ${ads} de ${check.videosChecked} vídeos conferidos`);
  if (check && check.videosChecked > 0 && ads === 0) reasons.push(`Nenhum anúncio nos ${check.videosChecked} vídeos longos conferidos`);
  if (check && check.videosChecked === 0) reasons.push("Nenhum vídeo longo para conferir: anúncios de Shorts não aparecem na página");
  if (small) reasons.push(`Menos de ${YPP_MIN_SUBS.toLocaleString("pt-BR")} inscritos, abaixo do mínimo do Programa de Parcerias`);

  let status: MonetizationStatus = "unknown";
  if (membership) status = "likely";
  else if (small) status = "unlikely";
  else if (check && ads > 0) status = "likely";
  else if (check && check.videosChecked >= 2 && ads === 0) status = "unlikely";

  if (status === "unknown" && !check) reasons.push("Abra o canal no YouTube com a extensão para conferir anúncios nos vídeos");
  return { status, reasons, check };
}

const playabilityStatus = (html: string) => /"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"(\w+)"/.exec(html);

/** A página pede para confirmar que não é um robô: o YouTube quer menos acessos, é hora de parar. */
export function youtubeAskedToStop(html: string): boolean {
  const status = playabilityStatus(html);
  if (status) return status[1] === "LOGIN_REQUIRED" && /\b(bot|robot|rob[oôó])\b|robô/i.test(html.slice(status.index, status.index + 1500));
  return /google\.com\/sorry|unusual traffic/i.test(html);
}

/**
 * Lê o HTML de uma página de vídeo (baixada sem login) e diz se o player traz anúncios programados.
 * `null` quando a página não parece um vídeo (bloqueio, consentimento, erro).
 */
export function adsFromWatchHtml(html: string): boolean | null {
  if (!/ytInitialPlayerResponse|"playabilityStatus"/.test(html)) return null;
  // Vídeo que não tocaria (privado, idade, "confirme que não é um robô") não diz nada sobre anúncios.
  const status = playabilityStatus(html);
  if (status && status[1] !== "OK") return null;
  return /"adPlacements"\s*:\s*\[\s*\{/.test(html) || /"playerAds"\s*:\s*\[\s*\{/.test(html);
}

/** Duração do vídeo pela página (`lengthSeconds`); anúncios de Shorts não aparecem no HTML, então Shorts não contam. */
export function watchLengthSec(html: string): number | null {
  const m = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
  return m ? Number(m[1]) : null;
}

/** Sinal de assinatura de membros no HTML da página do canal. */
export function membershipFromChannelHtml(html: string): boolean {
  return /"sponsorshipsPurchaseContext"/.test(html);
}

export interface ChannelEarnings {
  monetization: MonetizationVerdict;
  estimate: EarningsEstimate | null;
}
