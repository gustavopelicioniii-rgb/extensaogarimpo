import type { IconName } from "../Icon";

/**
 * Mapa de navegação do painel (PRD docs/prd/redesign-garimpo.md, seção 4).
 * Quatro seções fixas na barra lateral (reorganizado em 05/12/2026); cada seção tem até cinco abas, e cada aba lista as
 * visões que viraram filtros de uma mesma tela. Toda rota existente pertence a alguma visão.
 */

/** O mínimo de rota que o mapa precisa (o `Route` de lib.ts serve). */
export interface RouteLike {
  path: string;
  params: URLSearchParams;
}

export interface SectionView {
  label: string;
  path: string;
  params?: Record<string, string>;
  /** Outras rotas que também acendem esta visão. */
  also?: (route: RouteLike) => boolean;
}
export interface SectionTab {
  id: string;
  label: string;
  views: SectionView[];
}
export interface Section {
  id: "inicio" | "descobrir" | "base" | "criar" | "configuracoes";
  label: string;
  icon: IconName;
  lede?: string;
  tabs: SectionTab[];
}

/** Aba da pesquisa quando a URL não diz (mesma regra de research/ResearchPage). */
export function researchTab(route: RouteLike): string {
  const aba = route.params.get("aba");
  if (aba) return aba;
  const modo = route.params.get("modo");
  if (modo === "canais") return "canais";
  if (modo === "videos" || route.params.has("q")) return "videos";
  return "para-voce";
}

const research = (aba: string, label: string, also?: SectionView["also"]): SectionView => ({ label, path: "/descoberta", params: { aba }, also });
const isDiscoveryHistory = (r: RouteLike) => r.path === "/descoberta/historico" || (r.path === "/descoberta" && r.params.has("run"));

export const SECTIONS: Section[] = [
  {
    id: "inicio",
    label: "Início",
    icon: "home",
    tabs: [
      { id: "resumo", label: "Resumo", views: [{ label: "Resumo", path: "/" }] },
      { id: "hoje", label: "Relatório do dia", views: [{ label: "Relatório do dia", path: "/hoje" }] },
    ],
  },
  {
    id: "descobrir",
    label: "Descobrir",
    icon: "search",
    lede: "Ache vídeos, canais e nichos novos, na sua base ou direto no YouTube.",
    tabs: [
      {
        id: "videos",
        label: "Vídeos",
        views: [
          research("para-voce", "Para você"),
          research("videos", "Pesquisar", (r) => r.path === "/buscar"),
          research("shorts", "Shorts"),
          research("miniaturas", "Grade de capas"),
          { label: "Em alta", path: "/videos" },
          { label: "Sem rosto", path: "/sem-rosto" },
        ],
      },
      {
        id: "canais",
        label: "Canais",
        views: [
          research("canais", "Pesquisar"),
          { label: "Formato longo", path: "/nicho/canais/longo" },
          { label: "Formato curto", path: "/nicho/canais/curto" },
          { label: "Tempo real", path: "/nicho/canais/tempo-real" },
          { label: "Encerrados", path: "/nicho/canais/encerrados" },
        ],
      },
      {
        id: "nichos",
        label: "Nichos",
        views: [
          { label: "Explorar nichos", path: "/nichos" },
          { label: "Visão geral", path: "/nicho" },
          { label: "Oportunidades", path: "/oportunidades" },
          { label: "Monetização", path: "/monetizacao" },
          { label: "Decks", path: "/nicho/decks" },
          research("palavras-chave", "Palavras-chave"),
        ],
      },
      {
        id: "parecidos",
        label: "Parecidos",
        views: [
          { label: "Canais parecidos", path: "/nicho/parecidos", also: (r) => r.path.startsWith("/canal/") && r.path.endsWith("/parecidos") },
          { label: "Vídeos parecidos", path: "/referencias" },
          { label: "Capas parecidas", path: "/capas-parecidas" },
        ],
      },
    ],
  },
  {
    id: "base",
    label: "Minha base",
    icon: "channels",
    lede: "Seus canais, o que você salvou e tudo o que já entrou na base.",
    tabs: [
      {
        id: "canais",
        label: "Canais",
        views: [
          { label: "Minha base", path: "/canais" },
          { label: "Analisar canal", path: "/analise", also: (r) => r.path.startsWith("/canal/") && !r.path.endsWith("/parecidos") },
          { label: "Comparar", path: "/comparar-canais" },
          { label: "Rastreador", path: "/nicho/rastreador" },
          { label: "Outliers dos meus canais", path: "/meus-outliers" },
        ],
      },
      {
        id: "salvos",
        label: "Salvos",
        views: [
          { label: "Pastas", path: "/pastas", also: (r) => r.path.startsWith("/pastas/") },
          { label: "Canais salvos", path: "/salvos" },
          { label: "Favoritos", path: "/favoritos" },
          { label: "Coleções", path: "/biblioteca" },
          { label: "Pesquisas acompanhadas", path: "/acompanhar" },
        ],
      },
      {
        id: "historico",
        label: "Histórico",
        views: [
          { label: "Novos na base", path: "/entraram" },
          { label: "Buscas", path: "/descoberta/historico", also: isDiscoveryHistory },
          { label: "Encontrados", path: "/acharam" },
          { label: "Qualidade da base", path: "/cobertura" },
          { label: "Bloqueados", path: "/bloqueados" },
        ],
      },
    ],
  },
  {
    id: "criar",
    label: "Criar",
    icon: "wand",
    lede: "Ferramentas para títulos, miniaturas e análise de vídeo.",
    tabs: [
      { id: "todas", label: "Todas", views: [{ label: "Todas", path: "/ferramentas" }] },
      { id: "titulos", label: "Títulos", views: [{ label: "Moldes de título", path: "/moldes" }] },
      { id: "miniaturas", label: "Miniaturas", views: [{ label: "Laboratório", path: "/thumbs" }, { label: "Testador", path: "/extensao/testador" }] },
      { id: "video", label: "Vídeo", views: [{ label: "Transcrição e análise", path: "/transcricao" }] },
      { id: "recursos", label: "Recursos do criador", views: [{ label: "Recursos do criador", path: "/extensao/recursos" }] },
    ],
  },
  {
    id: "configuracoes",
    label: "Configurações",
    icon: "settings",
    tabs: [
      { id: "config", label: "Configurações", views: [{ label: "Configurações", path: "/configuracoes" }, { label: "Plano de uso", path: "/regras" }, { label: "Extensão", path: "/extensao" }] },
    ],
  },
];

/** As quatro seções da barra lateral (Configurações fica no rodapé). */
export const MAIN_SECTIONS = SECTIONS.filter((s) => s.id !== "configuracoes");

export function viewMatches(view: SectionView, route: RouteLike): boolean {
  if (view.also?.(route)) return true;
  if (route.path !== view.path) return false;
  // "/descoberta?run=…" é o histórico de uma busca, não a pesquisa.
  if (view.path === "/descoberta" && isDiscoveryHistory(route)) return false;
  if (!view.params) return true;
  return Object.entries(view.params).every(([key, value]) => (key === "aba" && view.path === "/descoberta" ? researchTab(route) : route.params.get(key)) === value);
}

export interface Located {
  section: Section;
  tab: SectionTab;
  view: SectionView;
}

/** Em que seção, aba e visão a rota está. `null` para rota desconhecida. */
export function locate(route: RouteLike): Located | null {
  for (const section of SECTIONS)
    for (const tab of section.tabs)
      for (const view of tab.views) if (viewMatches(view, route)) return { section, tab, view };
  return null;
}

/** Endereço (hash) de uma visão. */
export function viewHref(view: SectionView): string {
  const q = new URLSearchParams(view.params ?? {}).toString();
  return `#${view.path}${q ? `?${q}` : ""}`;
}

/* ------------------------------------------------------------ busca global */

export type GlobalTarget = { path: string; params: Record<string, string> };

/**
 * Para onde vai o texto da busca do topo: link de vídeo abre a análise do vídeo;
 * link de canal, @nome ou ID de canal abre a análise do canal; o resto vira tema no Descobrir.
 */
export function globalSearchTarget(input: string): GlobalTarget | null {
  const text = input.trim();
  if (!text) return null;
  // Só link: um ID solto de 11 caracteres se confunde com palavras comuns.
  const video = text.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/i)?.[1];
  if (video) return { path: "/transcricao", params: { video } };
  if (/youtube\.com\/(?:channel\/|c\/|user\/|@)/i.test(text) || /^@[\w.-]{2,}$/.test(text) || /^UC[\w-]{22}$/.test(text))
    return { path: "/analise", params: { q: text } };
  return { path: "/descoberta", params: { aba: "videos", q: text } };
}
