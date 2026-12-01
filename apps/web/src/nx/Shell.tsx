import type { MetaApi } from "@minerador/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTasks } from "../components";
import { Icon } from "../Icon";
import { href, useApi, useRoute } from "../lib";
import { readPreferences, savePreferences } from "../preferences";
import { useSeeds } from "./seeds";
import { globalSearchTarget, locate, MAIN_SECTIONS, viewHref, viewMatches, type Section } from "./sections";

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

const sectionHome = (section: Section) => viewHref(section.tabs[0]!.views[0]!);

export function Sidebar({ meta, open, onClose }: { meta: MetaApi; open: boolean; onClose: () => void }) {
  const route = useRoute();
  const here = locate(route)?.section.id;
  const shortcuts = useFavorites().slice(0, MAX_SHORTCUTS);
  const current = `#${route.path}${route.params.toString() ? `?${route.params}` : ""}`;
  const help = route.path === "/configuracoes" && route.params.get("secao") === "ajuda";
  return (
    <aside className={`nx-side${open ? " open" : ""}`} aria-label="Menu">
      <a className="nx-brand" href={href("/")} onClick={onClose}>
        <Mark />
        <span className="nx-brand-name">garimpo</span>
      </a>
      <nav className="nx-nav nx-main-nav" aria-label="Seções">
        {MAIN_SECTIONS.map((section) => (
          <a key={section.id} href={sectionHome(section)} aria-current={here === section.id ? "page" : undefined} onClick={onClose}>
            <Icon name={section.icon} />
            <span>{section.label}</span>
            {section.id === "biblioteca" && meta.counts.addedToday > 0 && (
              <span className="nx-count" title={`${meta.counts.addedToday} canais entraram na base hoje`}>{meta.counts.addedToday}</span>
            )}
          </a>
        ))}
      </nav>
      {shortcuts.length > 0 && (
        <>
          <div className="nx-side-group">Atalhos</div>
          <nav className="nx-nav nx-shortcuts" aria-label="Atalhos">
            {shortcuts.map((f) => (
              <a key={f.target} href={f.target} aria-current={f.target === current ? "page" : undefined} onClick={onClose}>
                <span className="nx-dot-mark" aria-hidden="true" />
                <span>{f.label}</span>
              </a>
            ))}
          </nav>
        </>
      )}
      <div className="nx-side-foot nx-nav">
        <a href={href("/configuracoes")} aria-current={here === "configuracoes" && !help ? "page" : undefined} onClick={onClose}>
          <Icon name="settings" /><span>Configurações</span>
        </a>
        <a href={href("/configuracoes", { secao: "ajuda" })} aria-current={help ? "page" : undefined} onClick={onClose}>
          <Icon name="help" /><span>Ajuda</span>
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

/** Busca do topo: link de canal ou vídeo abre a análise; texto vira tema no Descobrir. */
function GlobalSearch() {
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
      className="nx-global-search"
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
      <GlobalSearch />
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

/** Título da seção, abas e, quando a aba reúne várias visões, os filtros em pílula. */
export function SectionHeader() {
  const route = useRoute();
  const here = locate(route);
  // Início e Configurações têm cabeçalho próprio.
  if (!here || here.section.id === "configuracoes" || here.section.id === "inicio") return null;
  const { section, tab } = here;
  return (
    <div className="nx-section">
      <div className="nx-section-head">
        <h1 className="nx-section-title">{section.label}</h1>
        {section.lede && <p className="nx-sub-line">{section.lede}</p>}
      </div>
      {section.tabs.length > 1 && (
        <nav className="nx-section-tabs" aria-label={`Abas de ${section.label}`}>
          {section.tabs.map((t) => (
            <a key={t.id} href={viewHref(t.views[0]!)} aria-current={t.id === tab.id ? "page" : undefined}>{t.label}</a>
          ))}
        </nav>
      )}
      {tab.views.length > 1 && (
        <nav className="nx-section-views" aria-label={`Filtros de ${tab.label}`}>
          {tab.views.map((v) => (
            <a key={v.label} className="nx-chip" href={viewHref(v)} aria-current={viewMatches(v, route) ? "page" : undefined}>{v.label}</a>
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
