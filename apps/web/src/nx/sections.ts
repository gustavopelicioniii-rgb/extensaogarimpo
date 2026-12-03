import type { IconName } from "../Icon";

/**
 * Mapa de navegação do painel (PRD docs/prd/redesign-garimpo.md, seção 4).
 * Cinco seções fixas na barra lateral; cada seção tem até quatro abas, e cada aba lista as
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
  id: "inicio" | "descobrir" | "canais" | "biblioteca" | "criar" | "configuracoes";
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
    lede: "Vídeos, canais, nichos e palavras-chave numa tela só.",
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
          { label: "Dos meus canais", path: "/meus-outliers" },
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
          { label: "Achar parecidos", path: "/nicho/parecidos" },
        ],
      },
      {
        id: "nichos",
        label: "Nichos",
        views: [
          { label: "Visão geral", path: "/nicho" },
          { label: "Oportunidades", path: "/oportunidades" },
          { label: "Monetização", path: "/monetizacao" },
          { label: "Capas parecidas", path: "/capas-parecidas" },
          { label: "Decks", path: "/nicho/decks" },
          { label: "Explorar nichos", path: "/nichos" },
        ],
      },
      { id: "palavras", label: "Palavras-chave", views: [research("palavras-chave", "Palavras-chave")] },
    ],
  },
  {
    id: "canais",
    label: "Canais",
    icon: "channels",
    lede: "Analise um canal, acompanhe a sua base e compare concorrentes.",
    tabs: [
      { id: "analisar", label: "Analisar", views: [{ label: "Analisar canal", path: "/analise", also: (r) => r.path.startsWith("/canal/") }] },
      { id: "base", label: "Minha base", views: [{ label: "Minha base", path: "/canais" }] },
      { id: "rastreador", label: "Rastreador", views: [{ label: "Rastreador", path: "/nicho/rastreador" }] },
      { id: "comparar", label: "Comparar", views: [{ label: "Comparar canais", path: "/comparar-canais" }, { label: "Vídeos parecidos", path: "/referencias" }] },
    ],
  },
  {
    id: "biblioteca",
    label: "Biblioteca",
    icon: "bookmark",
    lede: "Tudo o que você salvou, acompanha e já pesquisou.",
    tabs: [
      { id: "novos", label: "Novos na base", views: [{ label: "Novos na base", path: "/entraram" }] },
      {
        id: "salvos",
        label: "Salvos",
        views: [
          { label: "Coleções", path: "/biblioteca" },
          { label: "Favoritos", path: "/favoritos" },
          { label: "Pastas", path: "/pastas", also: (r) => r.path.startsWith("/pastas/") },
          { label: "Canais salvos", path: "/salvos" },
        ],
      },
      { id: "acompanhando", label: "Acompanhando", views: [{ label: "Pesquisas acompanhadas", path: "/acompanhar" }] },
      {
        id: "historico",
        label: "Histórico",
        views: [
          { label: "Buscas", path: "/descoberta/historico", also: isDiscoveryHistory },
          { label: "Encontrados", path: "/acharam" },
          { label: "Qualidade da base", path: "/cobertura" },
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

/** As cinco seções da barra lateral (Configurações fica no rodapé). */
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
