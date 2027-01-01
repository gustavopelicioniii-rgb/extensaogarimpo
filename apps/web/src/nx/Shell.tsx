import type { MetaApi } from "@minerador/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTasks } from "../components";
import { Icon, type IconName } from "../Icon";
import { fmt, href, useApi, useRoute } from "../lib";
import { readPreferences, savePreferences } from "../preferences";
import { useSeeds } from "./seeds";
import { activeSideItem, globalSearchTarget, locate, MAIN_SECTIONS, pinMatches, SIDE_PINS, viewHref, viewMatches, type Section, type SectionTab } from "./sections";

/* ------------------------------------------------------------ atalhos (páginas com estrela) */

const FAV_KEY = "garimpo.favorites";
const MAX_SHORTCUTS = 5;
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
    /* sem armazenamento: o atalho só não é lembrado */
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

/* ------------------------------------------------------------ barra lateral */

function Mark() {
  return (
    <svg className="nx-brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#dc2626" />
      <path d="M11.5 9.5v13l11-6.5z" fill="#ffffff" />
    </svg>
  );
}

const COLLAPSED_KEY = "garimpo.menu.fechadas";
function useCollapsed(): [Set<string>, (id: string) => void] {
  const [closed, setClosed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]"));
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        /* sem armazenamento: só não lembra */
      }
      return next;
    });
  return [closed, toggle];
}

interface SideItem {
  key: string;
  label: string;
  icon: IconName;
  href: string;
  count?: { value: number; title: string };
}

/** Itens de uma seção do menu: os atalhos fixos primeiro, depois as abas. */
function sideItems(section: Section, meta: MetaApi): SideItem[] {
  const pins = SIDE_PINS.filter((p) => p.section === section.id).map<SideItem>((p) => ({
    key: `pin:${p.id}`,
    label: p.label,
    icon: p.icon,
    href: href(p.path, p.params),
    count: p.id === "novos-hoje" ? { value: meta.counts.addedToday, title: `${meta.counts.addedToday} canais entraram na base hoje` } : undefined,
  }));
  const tabs = section.tabs.map<SideItem>((t) => ({
    key: `${section.id}/${t.id}`,
    label: t.label,
    icon: t.icon,
    href: viewHref(t.views[0]!),
    count: section.id === "base" && t.id === "salvos" ? { value: meta.counts.saved, title: `${meta.counts.saved} canais salvos nas pastas` } : undefined,
  }));
  return [...pins, ...tabs];
}

export function Sidebar({ meta, open, onClose }: { meta: MetaApi; open: boolean; onClose: () => void }) {
  const route = useRoute();
  const active = activeSideItem(route);
  const shortcuts = useFavorites().slice(0, MAX_SHORTCUTS);
  const [closed, toggle] = useCollapsed();
  const current = `#${route.path}${route.params.toString() ? `?${route.params}` : ""}`;
  const help = route.path === "/configuracoes" && route.params.get("secao") === "ajuda";
  return (
    <aside className={`nx-side${open ? " open" : ""}`} aria-label="Menu">
      <a className="nx-brand" href={href("/")} onClick={onClose}>
        <Mark />
        <span className="nx-brand-name">garimpo</span>
      </a>
      <nav className="nx-side-nav" aria-label="Seções">
        {MAIN_SECTIONS.map((section) => {
          const items = sideItems(section, meta);
          const hasActive = items.some((i) => i.key === active);
          const isOpen = !closed.has(section.id) || hasActive;
          return (
            <div key={section.id} className="nx-side-section">
              <button type="button" className="nx-side-group" aria-expanded={isOpen} onClick={() => toggle(section.id)} disabled={hasActive} title={hasActive ? undefined : isOpen ? `Recolher ${section.label}` : `Abrir ${section.label}`}>
                <span>{section.label}</span>
                {!hasActive && <Icon name={isOpen ? "up" : "down"} />}
              </button>
              {isOpen && (
                <div className="nx-nav">
                  {items.map((item) => (
                    <a key={item.key} href={item.href} aria-current={item.key === active ? "page" : undefined} onClick={onClose}>
                      <Icon name={item.icon} />
                      <span className="nx-nav-label">{item.label}</span>
                      {item.count && item.count.value > 0 && (
                        <span className="nx-count num" title={item.count.title}>{fmt(item.count.value)}</span>
                      )}
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {shortcuts.length > 0 && (
          <div className="nx-side-section">
            <div className="nx-side-group static">Atalhos</div>
            <div className="nx-nav nx-shortcuts">
              {shortcuts.map((f) => (
                <a key={f.target} href={f.target} aria-current={f.target === current ? "page" : undefined} onClick={onClose}>
                  <span className="nx-dot-mark" aria-hidden="true" />
                  <span className="nx-nav-label">{f.label}</span>
                </a>
              ))}
            </div>
          </div>
        )}
      </nav>
      <div className="nx-side-foot nx-nav">
        <a href={href("/configuracoes")} aria-current={active?.startsWith("configuracoes/") && !help ? "page" : undefined} onClick={onClose}>
          <Icon name="settings" /><span className="nx-nav-label">Configurações</span>
        </a>
        <a href={href("/configuracoes", { secao: "ajuda" })} aria-current={help ? "page" : undefined} onClick={onClose}>
          <Icon name="help" /><span className="nx-nav-label">Ajuda</span>
        </a>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------ barra superior */

function ThemeButton() {
  const [theme, setTheme] = useState(readPreferences().theme);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="nx-icon-btn nx-theme"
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

/** Busca do painel: link de canal ou vídeo abre a análise; texto vira tema no Descobrir. No Início ela fica grande, no meio da tela. */
export function GlobalSearch({ hero = false }: { hero?: boolean }) {
  const route = useRoute();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setText(""), [route.path]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form
      className={`nx-global-search${hero ? " hero" : ""}`}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const target = globalSearchTarget(text);
        if (target) window.location.hash = href(target.path, target.params);
      }}
    >
      <Icon name="search" />
      <input ref={input} type="search" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Cole um canal, um vídeo ou digite um tema…" aria-label="Buscar canal, vídeo ou tema" />
      <kbd aria-hidden="true">Ctrl K</kbd>
      {hero && <button className="nx-btn primary" type="submit">Buscar</button>}
    </form>
  );
}

export function TopBar({ onMenu }: { onMenu: () => void }) {
  const route = useRoute();
  const { tasks } = useTasks();
  const running = tasks.some((t) => t.status === "running" || t.status === "queued");
  const alerts = useApi<{ unseen: number }>(`/api/alerts?r=${route.path === "/configuracoes" ? route.params.toString() : "x"}`);
  const unseen = alerts.data?.unseen ?? 0;
  const name = readPreferences().name.trim();
  const target = `#${route.path}${route.params.toString() ? `?${route.params}` : ""}`;
  const favorites = useFavorites();
  const fav = favorites.some((f) => f.target === target);
  const here = locate(route);
  const label = !here
    ? "Página"
    : here.tab.views.length > 1
      ? `${here.tab.label} · ${here.view.label}`
      : here.section.tabs.length > 1
        ? `${here.section.label} · ${here.tab.label}`
        : here.section.label;
  return (
    <header className="nx-top">
      <button type="button" className="nx-icon-btn nx-mobile-menu" aria-label="Abrir menu" onClick={onMenu}><Icon name="menu" /></button>
      {route.path !== "/" && <GlobalSearch />}
      <div className="nx-top-actions">
        {route.path !== "/" && (
          <button
            type="button"
            className="nx-icon-btn nx-star"
            aria-pressed={fav}
            aria-label={fav ? "Tirar dos atalhos" : "Guardar esta página nos atalhos"}
            title={fav ? "Tirar dos atalhos" : "Guardar esta página nos atalhos"}
            onClick={() => writeFavorites(fav ? favorites.filter((f) => f.target !== target) : [...favorites, { label, target }])}
          >
            <Icon name="star" />
          </button>
        )}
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

/* ------------------------------------------------------------ cabeçalho da seção */

/** Em Descobrir, o seletor Canais | Vídeos troca entre as duas abas. */
function KindSwitch({ section, tab }: { section: Section; tab: SectionTab }) {
  if (section.id !== "descobrir" || (tab.id !== "canais" && tab.id !== "videos")) return null;
  const pair = (["canais", "videos"] as const).map((id) => section.tabs.find((t) => t.id === id)!);
  return (
    <nav className="nx-kind" aria-label="Canais ou vídeos">
      {pair.map((t) => (
        <a key={t.id} href={viewHref(t.views[0]!)} aria-current={t.id === tab.id ? "page" : undefined}>
          <Icon name={t.icon} /> {t.label}
        </a>
      ))}
    </nav>
  );
}

/** Topo da página: título grande do item do menu, subtítulo curto e as visões da aba. */
export function SectionHeader() {
  const route = useRoute();
  const here = locate(route);
  // Início e Configurações têm cabeçalho próprio.
  if (!here || here.section.id === "configuracoes" || here.section.id === "inicio") return null;
  const { section, tab } = here;
  const pin = SIDE_PINS.find((p) => pinMatches(p, route));
  // No celular a faixa rola de lado: a visão aberta precisa aparecer.
  const showActive = (nav: HTMLElement | null) => {
    const active = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && active) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  };
  return (
    <div className="nx-section">
      <div className="nx-section-head">
        <div>
          <h1 className="nx-section-title">{pin?.label ?? tab.label}</h1>
          <p className="nx-sub-line">{pin?.lede ?? here.view.lede ?? tab.lede ?? section.lede}</p>
        </div>
        <KindSwitch section={section} tab={tab} />
      </div>
      {tab.views.length > 1 && !pin && (
        <nav className="nx-section-tabs" ref={showActive} aria-label={`Visões de ${tab.label}`}>
          {tab.views.map((v) => (
            <a key={v.label} href={viewHref(v)} aria-current={viewMatches(v, route) ? "page" : undefined}>{v.label}</a>
          ))}
        </nav>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ achar parecidos */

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
  const here = locate(route);
  const sectioned = Boolean(here) && here?.section.id !== "configuracoes" && here?.section.id !== "inicio";
  return (
    <div className="nx-shell">
      <Sidebar meta={meta} open={open} onClose={() => setOpen(false)} />
      {open && <button type="button" className="nx-scrim" aria-label="Fechar menu" onClick={() => setOpen(false)} />}
      <div className="nx-main">
        <TopBar onMenu={() => setOpen(true)} />
        <main className={`nx-content${sectioned ? " nx-sectioned" : ""}`} id="app-content" tabIndex={-1}>
          <SectionHeader />
          {children}
        </main>
        {route.path !== "/nicho/parecidos" && <SeedBar />}
      </div>
    </div>
  );
}
