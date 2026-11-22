/**
 * Content script do YouTube: selos nas capas, painéis de vídeo/canal, resumo da busca,
 * filtros e esconder Shorts. O YouTube é uma SPA: a navegação não recarrega a página.
 */
import { pageKind, videoIdFromHref } from "../shared/parse";
import { loadSettings } from "../shared/settings";
import { pullFeatures } from "../shared/sync";
import { badgeContent, findCards, setHideShorts, type FoundCard } from "./dom";
import { closeFilters, renderFab, renderFilters, renderSearchSummary } from "./filters";
import { clearPanel, renderChannelPanel, renderWatchPanel } from "./panels";
import { lookupChunk, state } from "./state";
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
  if (!content) {
    badge?.remove();
    return;
  }
  const stamp = `${c.id}|${content.main}|${content.sub}`;
  if (badge?.dataset.stamp === stamp) return;
  c.anchor.classList.add("grm-host");
  if (!badge) {
    badge = h("div", { class: "grm-badge" });
    c.anchor.append(badge);
  }
  badge.dataset.stamp = stamp;
  badge.className = `grm-badge ${content.tier}`;
  badge.title = content.title;
  badge.replaceChildren(h("b", {}, content.main), ...(content.sub ? [h("span", {}, content.sub)] : []));
}

/* ------------------------------------------------------------ consulta em lote */

let flushTimer: ReturnType<typeof setTimeout> | undefined;

function queue(ids: string[]) {
  for (const id of ids) if (!state.data.has(id) && !state.requested.has(id)) state.pending.add(id);
  if (state.pending.size && !flushTimer) flushTimer = setTimeout(() => void flush(), 250);
}

async function flush() {
  flushTimer = undefined;
  const ids = [...state.pending];
  state.pending.clear();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    chunk.forEach((id) => state.requested.add(id));
    const res = await lookupChunk(chunk);
    if (!res.ok) {
      chunk.forEach((id) => state.requested.delete(id));
      break;
    }
  }
  render();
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
  queue(cards.map((c) => c.id));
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
    const hadHighlight = state.settings.features.highlightChannels;
    state.settings = await loadSettings();
    setHideShorts(state.settings.hideShorts);
    if(changes.serverUrl||changes.cloudPassword||(!hadHighlight&&state.settings.features.highlightChannels)){
      state.data.clear();state.requested.clear();state.pending.clear();state.observed.clear();state.savedChannels.clear();state.quotaExhausted=false;
    }
    if(changes.serverUrl||changes.cloudPassword||changes.features){lastUrl="";route();}
    else render();
  });

  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", route);
  window.addEventListener("popstate", route);
  // Rede de segurança: nem toda navegação do YouTube dispara evento.
  setInterval(() => {
    if (state.dead) return;
    route();
  }, 1000);
  route();
  startMonetizationQueue();
  // Interruptores mudados no painel valem aqui na próxima página aberta.
  void pullFeatures();
}

void init();
