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
  /** Linha de apoio só desta visão (senão, vale a da aba). */
  lede?: string;
  /** Outras rotas que também acendem esta visão. */
  also?: (route: RouteLike) => boolean;
}
export interface SectionTab {
  id: string;
  label: string;
  /** Ícone do item no menu lateral. */
  icon: IconName;
  /** Linha curta em cinza abaixo do título da página. */
  lede?: string;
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
      { id: "resumo", label: "Resumo", icon: "home", views: [{ label: "Resumo", path: "/" }] },
      { id: "hoje", label: "Relatório do dia", icon: "calendar", views: [{ label: "Relatório do dia", path: "/hoje" }] },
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
        icon: "play",
        lede: "Vídeos que passaram do normal do canal, na sua base ou direto no YouTube.",
        views: [
          research("para-voce", "Para você"),
          research("videos", "Pesquisar", (r) => r.path === "/buscar"),
          research("shorts", "Shorts"),
          research("miniaturas", "Grade de capas"),
          { label: "Em alta", path: "/videos", lede: "Os vídeos que mais passaram do normal nos últimos dias." },
          { label: "Sem rosto", path: "/sem-rosto", lede: "Vídeos de canais sem rosto que passaram muito do normal do próprio canal." },
        ],
      },
      {
        id: "canais",
        label: "Canais",
        icon: "grid",
        lede: "Canais para modelar, filtrados por formato, ritmo e tamanho.",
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
        icon: "target",
        lede: "Nichos, oportunidades e palavras-chave que estão rendendo.",
        views: [
          { label: "Explorar nichos", path: "/nichos", lede: "Temas que estão subindo e os nichos que você acompanha." },
          { label: "Visão geral", path: "/nicho" },
          { label: "Oportunidades", path: "/oportunidades" },
          { label: "Monetização", path: "/monetizacao" },
          { label: "Decks", path: "/nicho/decks", lede: "Cada nicho em um cartão: capas que mais renderam, canal líder e números do grupo." },
          research("palavras-chave", "Palavras-chave"),
        ],
      },
      {
        id: "parecidos",
        label: "Parecidos",
        icon: "layers",
        lede: "Canais, vídeos e capas parecidos com os que você escolheu.",
        views: [
          { label: "Canais parecidos", path: "/nicho/parecidos", lede: "Escolha até 5 canais e veja os parecidos da base. Para trazer novos, busque no YouTube.", also: (r) => r.path.startsWith("/canal/") && r.path.endsWith("/parecidos") },
          { label: "Vídeos parecidos", path: "/referencias" },
          { label: "Capas parecidas", path: "/capas-parecidas", lede: "Cole um vídeo que bombou e veja capas no mesmo estilo que também deram certo." },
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
        label: "Meus canais",
        icon: "channels",
        lede: "Os canais da sua base, com os números de cada um hoje.",
        views: [
          { label: "Minha base", path: "/canais" },
          { label: "Analisar canal", path: "/analise", also: (r) => r.path.startsWith("/canal/") && !r.path.endsWith("/parecidos") },
          { label: "Comparar", path: "/comparar-canais" },
          { label: "Rastreador", path: "/nicho/rastreador", lede: "Os canais que você acompanha, com as métricas da última coleta." },
          { label: "Outliers dos meus canais", path: "/meus-outliers", lede: "Os vídeos que mais passaram do normal nos canais que você salvou nas pastas." },
        ],
      },
      {
        id: "salvos",
        label: "Salvos",
        icon: "bookmark",
        lede: "Os canais e vídeos que você guardou, com os números de cada um hoje.",
        views: [
          { label: "Pastas", path: "/pastas", lede: "Cada pasta guarda seus canais e mostra os da base mais parecidos com o conjunto.", also: (r) => r.path.startsWith("/pastas/") },
          { label: "Canais salvos", path: "/salvos" },
          { label: "Favoritos", path: "/favoritos" },
          { label: "Coleções", path: "/biblioteca" },
          { label: "Pesquisas acompanhadas", path: "/acompanhar" },
        ],
      },
      {
        id: "historico",
        label: "Histórico",
        icon: "clock",
        lede: "O que entrou na base, por onde entrou e o que ficou de fora.",
        views: [
          { label: "Novos na base", path: "/entraram" },
          { label: "Buscas", path: "/descoberta/historico", lede: "Buscas salvas e os canais que cada uma encontrou.", also: isDiscoveryHistory },
          { label: "Encontrados", path: "/acharam" },
          { label: "Qualidade da base", path: "/cobertura" },
          { label: "Bloqueados", path: "/bloqueados", lede: "Canais que você tirou da base e nenhuma descoberta traz de volta. TV e notícias já são recusados sozinhos." },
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
      { id: "todas", label: "Todas as ferramentas", icon: "wand", lede: "Tudo aqui usa só a sua base ou o seu computador: não gasta cota do YouTube.", views: [{ label: "Todas", path: "/ferramentas" }] },
      { id: "titulos", label: "Títulos", icon: "text", lede: "Estruturas que se repetem nos títulos que mais se destacaram.", views: [{ label: "Moldes de título", path: "/moldes" }] },
      { id: "miniaturas", label: "Miniaturas", icon: "image", views: [{ label: "Laboratório", path: "/thumbs", lede: "Escolha um vídeo e transforme a ideia visual em uma capa sua." }, { label: "Testador", path: "/extensao/testador", lede: "Veja sua capa e seu título no meio dos vídeos em alta da sua base." }] },
      { id: "video", label: "Vídeo", icon: "film", lede: "A legenda ou a transcrição completa do vídeo, para copiar ou baixar.", views: [{ label: "Transcrição e análise", path: "/transcricao" }] },
      { id: "recursos", label: "Recursos do criador", icon: "puzzle", views: [{ label: "Recursos do criador", path: "/extensao/recursos" }] },
    ],
  },
  {
    id: "configuracoes",
    label: "Configurações",
    icon: "settings",
    tabs: [
      { id: "config", label: "Configurações", icon: "settings", views: [{ label: "Configurações", path: "/configuracoes" }, { label: "Plano de uso", path: "/regras" }, { label: "Extensão", path: "/extensao" }] },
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

/* ------------------------------------------------------------ menu lateral */

/** Atalho fixo no menu para uma visão com filtro já escolhido (ex.: os canais novos de hoje). */
export interface SidePin {
  id: string;
  section: Section["id"];
  label: string;
  icon: IconName;
  lede: string;
  path: string;
  params: Record<string, string>;
}

export const SIDE_PINS: SidePin[] = [
  { id: "novos-hoje", section: "base", label: "Novos hoje", icon: "sparkle", lede: "Canais que entraram na sua base hoje. Acabaram de chegar.", path: "/entraram", params: { days: "1" } },
];

export function pinMatches(pin: SidePin, route: RouteLike): boolean {
  return route.path === pin.path && Object.entries(pin.params).every(([key, value]) => route.params.get(key) === value);
}

/** Item aceso no menu: o atalho fixo vence a aba que o contém. "pin:<id>", "<seção>/<aba>" ou null. */
export function activeSideItem(route: RouteLike): string | null {
  const pin = SIDE_PINS.find((p) => pinMatches(p, route));
  if (pin) return `pin:${pin.id}`;
  const here = locate(route);
  return here ? `${here.section.id}/${here.tab.id}` : null;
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
