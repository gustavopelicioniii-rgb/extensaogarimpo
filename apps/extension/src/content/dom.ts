/**
 * Tudo que depende da estrutura HTML do YouTube fica aqui. O YouTube muda nomes de componentes
 * com frequência; a estratégia principal é procurar LINKS DE VÍDEO QUE TÊM MINIATURA
 * (estável há anos) e só usar nomes de componentes para achar o "cartão" ao redor.
 */
import type { ExtVideo } from "@minerador/core";
import { fmtC, fmtN, fmtX, outlierTier, parseAgo, parseCount, videoIdFromHref } from "../shared/parse";

export const LINK_SELECTOR = 'a[href*="/watch?v="], a[href*="/shorts/"]';

const CARD_SELECTOR = [
  "ytd-rich-item-renderer",
  "ytd-video-renderer",
  "ytd-compact-video-renderer",
  "ytd-grid-video-renderer",
  "ytd-playlist-video-renderer",
  "ytd-playlist-panel-video-renderer",
  "ytd-reel-item-renderer",
  "yt-lockup-view-model",
  "ytm-shorts-lockup-view-model",
  "ytm-shorts-lockup-view-model-v2",
  "ytd-rich-grid-media",
].join(", ");

/** Links que não são cartões de vídeo: player, tela final, a própria extensão. */
const SKIP = "#movie_player, ytd-player, .ytp-ce-element, ytd-miniplayer, #grm-root, #grm-video, .grm-pop, .grm-modal, #grm-summary";

const THUMB_INSIDE = "img, yt-image, yt-thumbnail-view-model, ytd-thumbnail, .ytThumbnailViewModelImage";
const THUMB_ANCHOR = ".yt-lockup-view-model__content-image, .yt-lockup-view-model-wiz__content-image, .reel-item-endpoint, .shortsLockupViewModelHostEndpoint";

export interface FoundCard {
  id: string;
  anchor: HTMLAnchorElement;
  card: Element;
  isShort: boolean;
}

export function isThumbLink(a: HTMLAnchorElement): boolean {
  return a.id === "thumbnail" || a.matches(THUMB_ANCHOR) || a.querySelector(THUMB_INSIDE) !== null;
}

/** Cartões de vídeo visíveis na página (um por cartão, mesmo que haja vários links nele). */
export function findCards(root: ParentNode): FoundCard[] {
  const out: FoundCard[] = [];
  const seen = new Set<Element>();
  for (const a of root.querySelectorAll<HTMLAnchorElement>(LINK_SELECTOR)) {
    if (a.closest(SKIP) || !isThumbLink(a)) continue;
    const href = a.getAttribute("href");
    const id = videoIdFromHref(href);
    if (!id) continue;
    const card = a.closest(CARD_SELECTOR) ?? a.parentElement ?? a;
    if (seen.has(card)) continue;
    seen.add(card);
    out.push({ id, anchor: a, card, isShort: Boolean(href?.includes("/shorts/")) });
  }
  return out;
}

const VIEWS_WORD = /visualiza|views?\b|vistas|reproducciones|exibi/i;

/** Views escritas no cartão (fallback quando o servidor não responde). */
export function cardViewsFromDom(card: Element): number | null {
  for (const el of card.querySelectorAll("span, yt-formatted-string")) {
    if (el.children.length > 0) continue;
    const text = el.textContent ?? "";
    if (text.length < 60 && VIEWS_WORD.test(text)) {
      const n = parseCount(text);
      if (n !== null) return n;
    }
  }
  return null;
}

/** Data aproximada escrita no cartão ("há 3 dias"), para quando o servidor não conhece o vídeo. */
export function cardAgeFromDom(card: Element, now = new Date()): Date | null {
  for (const el of card.querySelectorAll("span, yt-formatted-string")) {
    if (el.children.length > 0) continue;
    const text = el.textContent ?? "";
    if (text.length < 60) {
      const d = parseAgo(text, now);
      if (d) return d;
    }
  }
  return null;
}

/* ------------------------------------------------------------ selo */

export interface BadgeContent {
  main: string;
  sub: string | null;
  /** ox0…ox5 (escala do outlier) ou vps (views ÷ inscritos, canal fora da base). */
  tier: string;
  title: string;
}

/**
 * O que o selo mostra: outlier quando o canal está na base; senão views ÷ inscritos
 * (o sinal possível sem a mediana do canal). null = sem selo.
 */
export function badgeContent(v: ExtVideo): BadgeContent | null {
  const vph = v.vph ?? v.vphLifetime;
  const sub = vph !== null ? `${fmtC(vph)}/h` : null;
  if (v.outlier !== null) {
    const tier = outlierTier(v.outlier);
    return {
      main: `${fmtX(v.outlier)}×`,
      sub,
      tier,
      title:
        `${fmtX(v.outlier)}× o normal do canal (${fmtN(v.channelMedian)} views)` +
        ` · ${fmtN(v.views)} views · ${vph !== null ? `${fmtN(vph)} views/h${v.vph === null ? " (média desde a publicação)" : ""}` : ""}` +
        ` · ${v.subs !== null ? `${fmtN(v.subs)} inscritos` : "inscritos ocultos"}`,
    };
  }
  if (v.viewsPerSub !== null) {
    return {
      main: `${fmtX(v.viewsPerSub)}× insc.`,
      sub,
      tier: "vps",
      title: `Views = ${fmtX(v.viewsPerSub)}× os inscritos (${fmtN(v.views)} views, ${fmtN(v.subs)} inscritos) · canal fora da sua base: meça para ver o outlier`,
    };
  }
  return null;
}

/* ------------------------------------------------------------ lugares fixos */

/** Onde a faixa de resumo da busca entra. */
export function searchSummaryHost(): Element | null {
  return document.querySelector("ytd-search ytd-section-list-renderer > #contents") ?? document.querySelector("ytd-search #primary");
}

/** Shorts escondidos via classe no <html> (as regras ficam no content.css). */
export function setHideShorts(on: boolean) {
  document.documentElement.classList.toggle("grm-hide-shorts", on);
}
