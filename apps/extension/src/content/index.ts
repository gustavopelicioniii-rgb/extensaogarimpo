/**
 * Content script do YouTube: selos nas capas, painéis de vídeo/canal, resumo da busca,
 * filtros e esconder Shorts. O YouTube é uma SPA: a navegação não recarrega a página.
 */
import { pageKind, videoIdFromHref } from "../shared/parse";
import { changedFeatures, loadSettings } from "../shared/settings";
import { pullFeatures } from "../shared/sync";
import { badgeContent, findCards, setHideShorts, type FoundCard } from "./dom";
import { closeFilters, renderFab, renderFilters, renderSearchSummary } from "./filters";
import { clearPanel, renderChannelPanel, renderWatchPanel } from "./panels";
import { onLookupResult, queueLookups, retryLookups } from "./lookups";
import { state } from "./state";
import { h } from "./ui";
import { remount } from "./inline";
import { ensureLauncher } from "./launcher";
import { startMonetizationQueue } from "./monetization";

/* ------------------------------------------------------------ selos */

export function renderBadge(c: FoundCard) {
  const v = state.data.get(c.id);
  const marked = Boolean(state.settings.features.highlightChannels && v && state.savedChannels.has(v.channelId));
  const label = c.anchor.querySelector(":scope > .grm-saved-channel");
  if (marked && !label) {
    c.anchor.classList.add("grm-host");
    c.anchor.append(h("span", { class: "grm-saved-channel" }, "Canal salvo"));
  } else if (!marked) label?.remove();
  let badge = c.anchor.querySelector<HTMLElement>(":scope > .grm-badge");
  const content = state.settings.badges && v ? badgeContent(v) : null;
  // Enquanto o Garimpo responde, um selo cinza reserva o canto da capa (sem conexão, nada aparece).
  const waiting = !v && state.settings.badges && !state.lookupError && (state.pending.has(c.id) || state.inflight.has(c.id));
  if (!content && !waiting) {
    badge?.remove();
    return;
  }
  const stamp = content ? `${c.id}|${content.main}|${content.sub}` : `${c.id}|wait`;
  if (badge?.dataset.stamp === stamp) return;
  c.anchor.classList.add("grm-host");
  const wasWaiting = badge?.dataset.stamp === `${c.id}|wait`;
  if (!badge) {
    badge = h("div", { class: "grm-badge" });
    c.anchor.append(badge);
  }
  badge.dataset.stamp = stamp;
  if (!content) {
    badge.className = "grm-badge grm-sk";
    badge.title = "Consultando o Garimpo…";
    badge.setAttribute("aria-hidden", "true");
    badge.replaceChildren();
    return;
  }
  badge.removeAttribute("aria-hidden");
  badge.className = `grm-badge ${content.tier}${wasWaiting ? " grm-pop-in" : ""}`;
  badge.title = content.title;
  badge.replaceChildren(h("b", {}, content.main), ...(content.sub ? [h("span", {}, content.sub)] : []));
}

/* ------------------------------------------------------------ varredura */

function render() {
  if (state.dead) return;
  ensureLauncher();
  remount();
  const cards = findCards(document);
  for (const c of cards) renderBadge(c);
  const kind = pageKind(location.href);
  if (kind === "search") renderSearchSummary();
  renderFab(cards.length);
  renderFilters();
}

function scan() {
  if (state.dead) return;
  const cards = findCards(document);
  queueLookups(cards.map((c) => c.id));
  render();
}

let scanTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleScan() {
  if (scanTimer) return;
  scanTimer = setTimeout(() => {
    scanTimer = undefined;
    scan();
  }, 400);
}

/* ------------------------------------------------------------ navegação */

let lastUrl = "";

function route() {
  if (location.href === lastUrl) return;
  lastUrl = location.href;
  state.navToken++;
  state.pending.clear();
  clearPanel();
  closeFilters();
  document.getElementById("grm-summary")?.remove();
  const kind = pageKind(location.href);
  // Espera o YouTube trocar o conteúdo antes de ler a página nova.
  setTimeout(() => {
    if ((kind === "watch"||kind==="shorts") && state.settings.watchPanel) {
      // Caminho relativo: o content script só roda no YouTube; o domínio já está garantido.
      const id = videoIdFromHref(location.pathname + location.search);
      if (id) void renderWatchPanel(id);
    } else if (kind === "channel" && state.settings.channelPanel) {
      void renderChannelPanel();
    }
    scan();
  }, 700);
}

async function init() {
  if (document.documentElement.dataset.grm) return;
  document.documentElement.dataset.grm = "1";
  state.settings = await loadSettings();
  setHideShorts(state.settings.hideShorts);

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "local" || state.dead) return;
    // Diagnóstico, trava da fila e pausa também ficam no storage e não mudam nada na tela.
    if (!changes.serverUrl && !changes.connectedAt && !changes.features && !changes.panelCollapsed) return;
    const before = state.settings.features;
    state.settings = await loadSettings();
    setHideShorts(state.settings.hideShorts);
    const changed = changedFeatures(before, state.settings.features);
    const reconnected = Boolean(changes.serverUrl || changes.connectedAt);
    if (reconnected || (changed.includes("highlightChannels") && state.settings.features.highlightChannels)) {
      state.data.clear();state.requested.clear();state.pending.clear();state.observed.clear();state.savedChannels.clear();state.quotaExhausted=false;state.lookupError=null;
      retryLookups();
    }
    // Esconder Shorts é só estilo: refazer a página fecharia a janela em que a opção foi mudada.
    if (reconnected || changed.some((id) => id !== "hideShorts")) { lastUrl = ""; route(); }
    else render();
  });

  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", route);
  window.addEventListener("popstate", route);
  // Rede de segurança: nem toda navegação do YouTube dispara evento.
  setInterval(() => {
    if (state.dead) return;
    route();
    remount();
  }, 1000);
  onLookupResult(render);
  route();
  startMonetizationQueue();
  // Interruptores mudados no painel valem aqui na próxima página aberta.
  void pullFeatures();
}

void init();
