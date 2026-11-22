import type { MetaApi } from "@minerador/core";
import { useEffect, useState, type ReactNode } from "react";
import { useTasks } from "../components";
import { Icon, type IconName } from "../Icon";
import { href, useApi, useRoute, type Route } from "../lib";
import { readPreferences, savePreferences } from "../preferences";
import { useSeeds } from "./seeds";

/** Um item do menu: caminho + parâmetros que precisam bater para ficar ativo. */
export interface NxItem {
  label: string;
  path: string;
  params?: Record<string, string>;
  icon?: IconName;
  isNew?: boolean;
  /** Outros caminhos que também acendem este item. */
  also?: (path: string) => boolean;
}
export interface NxGroup {
  label: string;
  icon: IconName;
  items: NxItem[];
}
export interface NxTool {
  id: string;
  label: string;
  icon: IconName;
  /** Primeiro destino ao abrir a ferramenta. */
  home: NxItem;
  nav: (NxItem | NxGroup)[];
  footer?: NxItem;
}

const isGroup = (x: NxItem | NxGroup): x is NxGroup => "items" in x;

export const TOOLS: NxTool[] = [
  {
    id: "nicho",
    label: "Localizador de Nicho",
    icon: "target",
    home: { label: "Visão geral", path: "/nicho" },
    nav: [
      { label: "Visão geral", path: "/nicho", icon: "home" },
      { label: "Recomendações de IA", path: "/oportunidades", icon: "robot" },
      {
        label: "Canais",
        icon: "channels",
        items: [
          { label: "Canais de formato longo", path: "/nicho/canais/longo" },
          { label: "Canais de formato curto", path: "/nicho/canais/curto" },
          { label: "Canais em Tempo Real", path: "/nicho/canais/tempo-real" },
          { label: "Canais encerrados", path: "/nicho/canais/encerrados" },
        ],
      },
      { label: "Achar parecidos", path: "/nicho/parecidos", icon: "sparkle", isNew: true },
      { label: "Pesquisa de miniaturas", path: "/descoberta", params: { aba: "miniaturas" }, icon: "image" },
      { label: "Palavras-chave", path: "/descoberta", params: { aba: "palavras-chave" }, icon: "file" },
      { label: "Rastreador de Canal", path: "/nicho/rastreador", icon: "trend" },
      { label: "Exceções sem rosto", path: "/sem-rosto", icon: "eyeOff" },
      { label: "Niche Decks", path: "/nicho/decks", icon: "layers", isNew: true },
      { label: "Explorar nichos", path: "/nichos", icon: "grid" },
    ],
    footer: { label: "Não consegue encontrar um nicho?", path: "/oportunidades" },
  },
  {
    id: "pesquisa",
    label: "Pesquisa no YouTube",
    icon: "search",
    home: { label: "Pesquisa", path: "/descoberta" },
    nav: [
      { label: "Para você", path: "/descoberta", params: { aba: "para-voce" }, icon: "sparkle", also: (p) => p === "/buscar" },
      { label: "Vídeos", path: "/descoberta", params: { aba: "videos" }, icon: "play" },
      { label: "Shorts", path: "/descoberta", params: { aba: "shorts" }, icon: "screen" },
      { label: "Canais", path: "/descoberta", params: { aba: "canais" }, icon: "channels" },
      { label: "Em alta", path: "/videos", icon: "trend" },
      { label: "Pesquisas acompanhadas", path: "/acompanhar", icon: "bell" },
      { label: "Histórico de descobertas", path: "/descoberta/historico", icon: "clock" },
      { label: "Qualidade da base", path: "/cobertura", icon: "shield" },
    ],
  },
  {
    id: "extensao",
    label: "Extensão do Chrome",
    icon: "puzzle",
    home: { label: "Visão geral", path: "/extensao" },
    nav: [
      { label: "Visão geral", path: "/extensao", icon: "home" },
      { label: "Análises", path: "/canais", icon: "chart" },
      {
        label: "Arquivo de referência",
        icon: "bookmark",
        items: [
          { label: "Biblioteca", path: "/biblioteca" },
          { label: "Favoritos", path: "/favoritos" },
          { label: "Pastas", path: "/pastas", also: (p) => p.startsWith("/pastas/") },
          { label: "Canais salvos", path: "/salvos" },
          { label: "Descobertas", path: "/acharam" },
          { label: "Adicionados", path: "/entraram" },
          { label: "Meus destaques", path: "/meus-outliers" },
        ],
      },
      { label: "Laboratório de Miniaturas", path: "/thumbs", icon: "image" },
      {
        label: "Ferramentas de canal",
        icon: "gear",
        items: [
          { label: "Análise de Canal", path: "/analise", also: (p) => p.startsWith("/canal/") },
          { label: "Comparar canais", path: "/comparar-canais", also: (p) => p === "/referencias" },
        ],
      },
      { label: "Análise de vídeo", path: "/transcricao", icon: "play" },
      { label: "Testador de Miniaturas", path: "/extensao/testador", icon: "grid" },
      { label: "Ferramentas do Criador", path: "/extensao/recursos", icon: "puzzle" },
    ],
  },
  {
    id: "estudio",
    label: "Estúdio de vídeo",
    icon: "film",
    home: { label: "Projetos", path: "/estudio" },
    nav: [
      { label: "Projetos de vídeo", path: "/estudio", icon: "film", also: (p) => p.startsWith("/estudio/") },
      { label: "Títulos que rendem", path: "/moldes", icon: "text" },
    ],
  },
];

/** Itens do painel principal (fora das ferramentas). */
export const DASHBOARD_NAV: NxItem[] = [
  { label: "Localizador de Nicho", path: "/nicho", icon: "target" },
  { label: "Pesquisa no YouTube", path: "/descoberta", icon: "search", isNew: true },
  { label: "Extensão do Chrome", path: "/extensao", icon: "puzzle" },
  { label: "Estúdio de vídeo", path: "/estudio", icon: "film" },
  { label: "API e MCP", path: "/configuracoes", params: { secao: "api" }, icon: "code" },
  { label: "Ferramentas gratuitas", path: "/ferramentas", icon: "wand" },
];

function itemMatches(item: NxItem, route: Route): boolean {
  if (item.also?.(route.path)) return true;
  if (route.path !== item.path) return false;
  if (!item.params) return true;
  return Object.entries(item.params).every(([k, v]) => (route.params.get(k) ?? defaultParam(item.path, k)) === v);
}
/** A pesquisa abre em "Para você" quando nenhuma aba está na URL. */
const defaultParam = (path: string, key: string) => (path === "/descoberta" && key === "aba" ? "para-voce" : null);

export function toolFor(route: Route): NxTool | null {
  if (route.path === "/" || route.path === "/configuracoes" || route.path === "/ferramentas" || route.path === "/regras") return null;
  const items = (tool: NxTool) => tool.nav.flatMap((entry) => (isGroup(entry) ? entry.items : [entry]));
  // Primeiro a correspondência exata (caminho + aba); depois só o caminho.
  return TOOLS.find((tool) => items(tool).some((i) => itemMatches(i, route))) ?? TOOLS.find((tool) => items(tool).some((i) => route.path === i.path)) ?? null;
}

/** Caminho legível da página: ferramenta · grupo · item. */
export function crumbsFor(route: Route): { tool: NxTool | null; trail: string[] } {
  const tool = toolFor(route);
  if (!tool) return { tool: null, trail: [] };
  for (const entry of tool.nav) {
    if (isGroup(entry)) {
      const hit = entry.items.find((i) => itemMatches(i, route));
      if (hit) return { tool, trail: [entry.label, hit.label] };
    } else if (itemMatches(entry, route)) return { tool, trail: [entry.label] };
  }
  const loose = tool.nav.flatMap((e) => (isGroup(e) ? e.items : [e])).find((i) => i.path === route.path);
  return { tool, trail: loose ? [loose.label] : [] };
}

const FAV_KEY = "garimpo.favorites";
export function readFavorites(): { label: string; target: string }[] {
  try {
    const list = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x?.label === "string" && typeof x?.target === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}
function writeFavorites(list: { label: string; target: string }[]) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(list));
    window.dispatchEvent(new Event("garimpo-favorites"));
  } catch {
    /* sem armazenamento: o favorito só não é lembrado */
  }
}
function useFavorites() {
  const [list, setList] = useState(readFavorites);
  useEffect(() => {
    const on = () => setList(readFavorites());
    window.addEventListener("garimpo-favorites", on);
    return () => window.removeEventListener("garimpo-favorites", on);
  }, []);
  return list;
}

function Mark() {
  return (
    <svg className="nx-brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#1631a9" />
      <path d="M10 9.5v13l11-6.5z" fill="#ffffff" />
      <path d="M21 9l3-3" stroke="#7cf29a" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function NavLink({ item, route, sub, onGo }: { item: NxItem; route: Route; sub?: boolean; onGo: () => void }) {
  const active = itemMatches(item, route);
  return (
    <a href={href(item.path, item.params)} className={sub ? "nx-sub" : undefined} aria-current={active ? "page" : undefined} onClick={onGo}>
      {!sub && item.icon && <Icon name={item.icon} />}
      <span>{item.label}</span>
      {item.isNew && <span className="nx-new">Novo</span>}
    </a>
  );
}

function Group({ group, route, onGo }: { group: NxGroup; route: Route; onGo: () => void }) {
  const inside = group.items.some((i) => itemMatches(i, route));
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={group.icon} />
        <span>{group.label}</span>
        <svg className="icon nx-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && group.items.map((i) => <NavLink key={i.label} item={i} route={route} sub onGo={onGo} />)}
    </>
  );
}

export function Sidebar({ meta, open, onClose }: { meta: MetaApi; open: boolean; onClose: () => void }) {
  const route = useRoute();
  const tool = toolFor(route);
  const favorites = useFavorites();
  return (
    <aside className={`nx-side${open ? " open" : ""}`} aria-label="Menu">
      <a className="nx-brand" href={href("/")} onClick={onClose}>
        <Mark />
        <span className="nx-brand-name">garimpo</span>
        <span className="nx-brand-tag">pessoal</span>
      </a>
      {tool ? (
        <>
          <a className="nx-back" href={href("/")} onClick={onClose}><Icon name="back" /> Voltar ao Painel</a>
          <div className="nx-side-title">{tool.label}</div>
          <nav className="nx-nav" aria-label={tool.label}>
            {tool.nav.map((entry) =>
              isGroup(entry) ? <Group key={entry.label} group={entry} route={route} onGo={onClose} /> : <NavLink key={entry.label} item={entry} route={route} onGo={onClose} />,
            )}
          </nav>
        </>
      ) : (
        <nav className="nx-nav" aria-label="Painel">
          <NavLink item={{ label: "Painel de controle", path: "/", icon: "grid" }} route={route} onGo={onClose} />
          <div className="nx-side-group">Ferramentas</div>
          {DASHBOARD_NAV.map((i) => <NavLink key={i.label} item={i} route={route} onGo={onClose} />)}
          {favorites.length > 0 && (
            <>
              <div className="nx-side-group">Favoritos</div>
              {favorites.map((f) => (
                <a key={f.target} href={f.target} onClick={onClose}><Icon name="star" /><span>{f.label}</span></a>
              ))}
            </>
          )}
          <div className="nx-side-group">Minha base</div>
          <a href={href("/salvos")} onClick={onClose}><Icon name="bookmark" /><span>Canais salvos</span>{meta.counts.saved ? <span className="nx-count">{meta.counts.saved}</span> : null}</a>
          <a href={href("/entraram")} onClick={onClose}><Icon name="plus" /><span>Entraram hoje</span>{meta.counts.addedToday ? <span className="nx-count">{meta.counts.addedToday}</span> : null}</a>
        </nav>
      )}
      <div className="nx-side-foot">
        {tool?.footer && (
          <a className="nx-side-card" href={href(tool.footer.path, tool.footer.params)} onClick={onClose}>
            {tool.footer.label} <Icon name="sparkle" />
          </a>
        )}
        <a className="nx-help" href={href("/configuracoes", { secao: "ajuda" })} onClick={onClose}>
          <Icon name="book" /> Documentação
        </a>
        <a className="nx-help" href={href("/configuracoes", { secao: "ajuda" })} onClick={onClose}>
          <Icon name="help" /> Ajuda e suporte <Icon name="chevron" />
        </a>
      </div>
    </aside>
  );
}

function ThemeButton() {
  const [theme, setTheme] = useState(readPreferences().theme);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="nx-icon-btn"
      aria-label={next === "dark" ? "Usar tema escuro" : "Usar tema claro"}
      title="Alternar tema"
      onClick={() => {
        savePreferences({ ...readPreferences(), theme: next });
        setTheme(next);
      }}
    >
      <Icon name={next === "dark" ? "moon" : "sun"} />
    </button>
  );
}

export function TopBar({ onMenu }: { onMenu: () => void }) {
  const route = useRoute();
  const { tool, trail } = crumbsFor(route);
  const { tasks } = useTasks();
  const running = tasks.some((t) => t.status === "running" || t.status === "queued");
  const alerts = useApi<{ unseen: number }>(`/api/alerts?r=${route.path === "/configuracoes" ? route.params.toString() : "x"}`);
  const unseen = alerts.data?.unseen ?? 0;
  const name = readPreferences().name.trim();
  const target = `#${route.path}${route.params.toString() ? `?${route.params}` : ""}`;
  const favorites = useFavorites();
  const fav = favorites.some((f) => f.target === target);
  const label = trail[trail.length - 1] ?? tool?.label ?? "";
  return (
    <header className="nx-top">
      <button type="button" className="nx-icon-btn nx-mobile-menu" aria-label="Abrir menu" onClick={onMenu}><Icon name="menu" /></button>
      {tool ? (
        <div className="nx-crumbs">
          <Icon name={tool.icon} />
          <b>{tool.label}</b>
          {trail.map((t, i) => (
            <span key={t} className={i === trail.length - 1 ? "cur" : undefined}><span className="sep">·</span> {t}</span>
          ))}
          <button
            type="button"
            className="nx-star"
            aria-pressed={fav}
            aria-label={fav ? "Tirar dos favoritos" : "Guardar nos favoritos"}
            title={fav ? "Tirar dos favoritos" : "Guardar nos favoritos"}
            onClick={() => writeFavorites(fav ? favorites.filter((f) => f.target !== target) : [...favorites, { label, target }])}
          >
            <Icon name="star" />
          </button>
        </div>
      ) : (
        <div className="nx-welcome">Bem-vindo(a){name ? ` ${name.split(/\s+/)[0]}` : ""}!</div>
      )}
      <div className="nx-top-actions">
        <a className="nx-btn outline-primary nx-hide-sm" href={href("/extensao")}><Icon name="puzzle" /> Instalar extensão</a>
        <a className="nx-btn primary nx-hide-sm" href={href("/descoberta", { aba: "canais" })}><Icon name="search" /> Buscar canais</a>
        <a className="nx-icon-btn" href={unseen ? href("/configuracoes", { secao: "alertas" }) : href("/acompanhar")} aria-label={unseen ? `${unseen} alertas novos` : running ? "Tarefas em andamento" : "Novidades e tarefas"} title={unseen ? `${unseen} alertas novos` : running ? "Tarefas em andamento" : "Novidades e tarefas"}>
          <Icon name="bell" />
          {unseen > 0 ? <span className="nx-count">{unseen > 99 ? "99+" : unseen}</span> : running && <span className="nx-dot" />}
        </a>
        <ThemeButton />
        <a className="nx-avatar" href={href("/configuracoes")} aria-label="Configurações da conta" title="Configurações da conta">
          {(name[0] ?? "G").toUpperCase()}
        </a>
      </div>
    </header>
  );
}

/** Barra fixa com os canais escolhidos para "Achar parecidos". */
function SeedBar() {
  const { seeds, clear } = useSeeds();
  if (!seeds.length) return null;
  return (
    <div className="nx-seedbar" role="region" aria-label="Canais escolhidos para achar parecidos">
      <span className="nx-seedbar-faces">
        {seeds.map((s) => (s.avatarUrl ? <img key={s.id} src={s.avatarUrl} alt="" referrerPolicy="no-referrer" title={s.title} /> : <span key={s.id} className="nx-ph" title={s.title} />))}
      </span>
      <span><b>{seeds.length}</b> {seeds.length === 1 ? "canal escolhido" : "canais escolhidos"}</span>
      <button className="nx-btn sm ghost" type="button" onClick={clear}>Limpar</button>
      <a className="nx-btn sm primary" href={href("/nicho/parecidos", { ids: seeds.map((s) => s.id).join(",") })}>
        <Icon name="sparkle" /> Achar parecidos
      </a>
    </div>
  );
}

export function NxShell({ meta, children }: { meta: MetaApi; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const route = useRoute();
  useEffect(() => setOpen(false), [route.path]);
  return (
    <div className="nx-shell">
      <Sidebar meta={meta} open={open} onClose={() => setOpen(false)} />
      <div className="nx-main">
        <TopBar onMenu={() => setOpen(true)} />
        <main className="nx-content" id="app-content" tabIndex={-1}>{children}</main>
        {route.path !== "/nicho/parecidos" && <SeedBar />}
      </div>
    </div>
  );
}
