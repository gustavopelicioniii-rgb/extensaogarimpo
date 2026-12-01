/**
 * Botão redondo do Garimpo na barra superior do YouTube (ao lado de "Criar") com o menu de
 * ferramentas, e o botão "Filtros" ao lado da caixa de busca.
 */
import { pageKind, videoIdFromHref } from "../shared/parse";
import { saveFeatures } from "../shared/sync";
import { setHideShorts } from "./dom";
import { icon, logo, type IconName } from "./icons";
import { closePopover, mount, popover } from "./inline";
import { panelUrl, state } from "./state";
import { h } from "./ui";

let openFiltersFn: (() => void) | null = null;
/** filters.ts registra quem abre a janela de filtros (evita import circular). */
export function onOpenFilters(fn: () => void) {
  openFiltersFn = fn;
}

function currentVideoId(): string | null {
  const kind = pageKind(location.href);
  return kind === "watch" || kind === "shorts" ? videoIdFromHref(location.pathname + location.search) : null;
}

function tool(iconName: IconName, label: string, opts: { href?: string; onclick?: () => void; hint?: string }) {
  const body = [h("span", { class: "grm-tool-ic" }, icon(iconName, 17)), h("span", { class: "grm-tool-txt" }, h("b", {}, label), opts.hint ? h("small", {}, opts.hint) : null)];
  if (opts.href) return h("a", { class: "grm-tool", href: opts.href, target: "_blank" }, ...body, h("span", { class: "grm-tool-end" }, icon("external", 14)));
  return h("button", { class: "grm-tool", type: "button", onclick: () => { closePopover(); opts.onclick?.(); } }, ...body);
}

function shortsSwitch() {
  const sw = h("button", { class: "grm-switch", type: "button", ariaLabel: "Ocultar Shorts" });
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", String(state.settings.hideShorts));
  sw.addEventListener("click", (e) => {
    e.stopPropagation();
    const next = sw.getAttribute("aria-checked") !== "true";
    sw.setAttribute("aria-checked", String(next));
    state.settings.hideShorts = next;
    setHideShorts(next);
    void saveFeatures({ hideShorts: next });
  });
  return h("div", { class: "grm-tool grm-tool-static" }, h("span", { class: "grm-tool-ic" }, icon("eyeOff", 17)), h("span", { class: "grm-tool-txt" }, h("b", {}, "Ocultar Shorts"), h("small", {}, "Some com os Shorts das listas")), sw);
}

function menu(): HTMLElement {
  const videoId = currentVideoId();
  const online = !state.serverDown;
  const f = state.settings.features;
  return h(
    "div",
    { class: "grm-menu" },
    h("header", { class: "grm-menu-head" }, logo(26, true), h("b", {}, "Garimpo"), h("button", { class: "grm-menu-x", type: "button", ariaLabel: "Fechar", onclick: closePopover }, icon("x", 16))),
    h(
      "div",
      { class: "grm-menu-body" },
      h(
        "a",
        { class: "grm-menu-hero", href: panelUrl("/#/"), target: "_blank" },
        h("span", { class: "grm-menu-hero-ic" }, icon("home", 18)),
        h("span", {}, h("b", {}, "Painel do Garimpo"), h("small", {}, online ? "Pesquisa, análise e referências" : "Sem conexão: confira o menu da extensão")),
        h("span", { class: "grm-menu-cta" }, "Abrir"),
      ),
      h("div", { class: "grm-menu-label" }, "Ferramentas"),
      h(
        "div",
        { class: "grm-tools" },
        state.settings.filters && tool("filter", "Filtros avançados", { hint: "Ordenar e filtrar os vídeos desta página", onclick: () => openFiltersFn?.() }),
        tool("grid", "Testador de miniatura e título", { href: panelUrl("/#/extensao/testador") }),
        f.thumbCompressor && tool("image", "Compressor de miniaturas", { href: panelUrl("/#/extensao/recursos?f=compressor") }),
        tool("image", "Miniaturas semelhantes", { href: panelUrl(videoId ? `/#/thumbs?video=${encodeURIComponent(videoId)}` : "/#/thumbs") }),
        f.swipeFile && tool("bookmark", "Biblioteca", { href: panelUrl("/#/biblioteca") }),
        tool("target", "Nichos", { href: panelUrl("/#/nicho") }),
        shortsSwitch(),
      ),
      h(
        "footer",
        { class: "grm-menu-foot" },
        h("a", { href: panelUrl("/#/"), target: "_blank" }, "Painel"),
        h("a", { href: panelUrl("/#/extensao"), target: "_blank" }, "Recursos"),
        h("a", { href: panelUrl("/#/configuracoes?secao=ajuda"), target: "_blank" }, "Ajuda"),
      ),
    ),
  );
}

/** Garante o botão na barra superior (o YouTube às vezes refaz a barra). */
export function ensureLauncher() {
  if (document.getElementById("grm-nav")?.isConnected) return;
  const btn = h("button", { id: "grm-nav", class: "grm-nav", type: "button", title: "Garimpo", ariaLabel: "Abrir ferramentas do Garimpo" }, logo(22));
  btn.setAttribute("aria-haspopup", "dialog");
  btn.addEventListener("click", () => popover(btn, menu(), "right"));
  btn.dataset.grmGlobal = "1";
  mount(btn, () => {
    const buttons = document.querySelector("ytd-masthead #end #buttons");
    return buttons ? { parent: buttons, before: buttons.firstChild } : null;
  });
}

/** Botão "Filtros" ao lado da busca, com a quantidade de vídeos da página. */
export function renderFilterButton(count: number) {
  let btn = document.getElementById("grm-filter-btn");
  if (!state.settings.filters || count === 0) {
    btn?.remove();
    return;
  }
  if (!btn?.isConnected) {
    btn = h("button", { id: "grm-filter-btn", class: "grm-filter-btn", type: "button", title: "Ordenar e filtrar os vídeos desta página", onclick: () => openFiltersFn?.() }, logo(18), h("span", {}, "Filtros"), icon("filter", 15), h("span", { class: "grm-count" }));
    btn.dataset.grmGlobal = "1";
    const ok = mount(btn, () => {
      const center = document.querySelector("ytd-masthead #center");
      return center ? { parent: center, before: null } : null;
    });
    if (!ok) {
      btn.classList.add("grm-floating");
      document.body.append(btn);
    }
  }
  const c = btn.querySelector(".grm-count");
  if (c && c.textContent !== String(count)) c.textContent = String(count);
}
