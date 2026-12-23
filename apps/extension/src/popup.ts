import { ANCHOR_LABELS, clearHealth, failing, readHealth } from "./shared/health";
import { EXT_MENU, type ExtFeatureFlags, type ExtMenuItem } from "@minerador/core";
import { icon, logo, type IconName } from "./content/icons";
import type { ApiResult, ConnectResult } from "./shared/messages";
import { CLOUD_SERVER, defaultFeatures, loadSettings, normalizeServerUrl, saveSettings } from "./shared/settings";
import { pullFeatures, saveFeatures } from "./shared/sync";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let connectedBase = CLOUD_SERVER;

const LINKS: Record<string, string> = {
  open: "/",
  "tool-niche": "/#/nicho",
  "tool-search": "/#/descoberta",
  "tool-library": "/#/biblioteca",
  "tool-tester": "/#/extensao/testador",
  "tool-settings": "/#/extensao",
};

function links(base: string) {
  connectedBase = base;
  for (const [id, path] of Object.entries(LINKS)) $<HTMLAnchorElement>(id).href = new URL(path, base).href;
}

function status(text: string, ok?: boolean) {
  $("status").textContent = text;
  // Sem resultado ainda: o ponto pulsa enquanto a conexão é conferida.
  $("dot").className = ok === undefined ? "dot wait" : ok ? "dot ok" : "dot bad";
}

function syncNote(text: string, bad = false) {
  const el = $("sync");
  el.textContent = text;
  el.className = bad ? "sync bad" : "sync";
}

async function checkServer(): Promise<boolean> {
  status("Verificando conexão…");
  try {
    const res = (await chrome.runtime.sendMessage({ type: "grm-api", method: "GET", path: "/api/ext/ping" })) as ApiResult<{ youtubeKey: boolean; lookups: boolean; extensionApi?: number }>;
    if (!res?.ok) {
      status(res?.error ?? "Sem resposta da extensão. Atualize a página e tente novamente.", false);
      ($("connectionBox") as HTMLDetailsElement).open = true;
      return false;
    }
    const name = connectedBase === CLOUD_SERVER ? "Site oficial" : "Servidor local";
    status(
      `${name} conectado${!res.data.extensionApi ? " · servidor antigo: atualize para salvar referências" : !res.data.youtubeKey ? " · somente dados da base" : !res.data.lookups ? " · consultas externas desligadas" : ""}`,
      true,
    );
    return true;
  } catch {
    status("Extensão recarregada. Feche e abra este menu novamente.", false);
    return false;
  }
}

/* ------------------------------------------------------------ recursos */

const isOn = (item: ExtMenuItem, flags: ExtFeatureFlags) => item.ids.some((id) => flags[id]);

/** Interruptor de um item; os que controlam a mesma peça na tela mudam juntos. */
function featureItem(item: ExtMenuItem, flags: ExtFeatureFlags): HTMLLIElement {
  const li = document.createElement("li");
  const title = document.createElement("b");
  title.textContent = item.title;
  const desc = document.createElement("small");
  desc.textContent = item.description;
  const sw = document.createElement("button");
  sw.type = "button";
  sw.className = "switch";
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-label", item.title);
  sw.setAttribute("aria-checked", String(isOn(item, flags)));
  sw.addEventListener("click", async () => {
    const next = sw.getAttribute("aria-checked") !== "true";
    sw.setAttribute("aria-checked", String(next));
    syncNote("Salvando…");
    const res = await saveFeatures(Object.fromEntries(item.ids.map((id) => [id, next])) as Partial<ExtFeatureFlags>);
    syncNote(res.synced ? "Salvo aqui e no painel." : `Salvo nesta extensão. Painel: ${res.error ?? "sem conexão"}`, !res.synced);
    renderCounts((await loadSettings()).features);
  });
  li.append(title, desc, sw);
  return li;
}

/** Enquanto as escolhas são conferidas com o painel, as contagens esperam em cinza. */
let syncing = true;

function renderCounts(features: ExtFeatureFlags) {
  for (const group of EXT_MENU) {
    const el = document.querySelector(`[data-count="${group.id}"]`);
    if (!el) continue;
    el.textContent = `${group.items.filter((item) => isOn(item, features)).length} de ${group.items.length}`;
    el.classList.toggle("sk", syncing);
  }
}

function doneSyncing(features: ExtFeatureFlags) {
  syncing = false;
  renderCounts(features);
}

async function renderFeatures() {
  const { features } = await loadSettings();
  const open = new Set([...document.querySelectorAll<HTMLDetailsElement>("#features details[open]")].map((d) => d.dataset.group));
  $("features").replaceChildren(...EXT_MENU.map((group) => {
    const box = document.createElement("details");
    box.className = "box";
    box.dataset.group = group.id;
    box.open = open.has(group.id);
    const summary = document.createElement("summary");
    const name = document.createElement("span");
    name.textContent = group.title;
    const count = document.createElement("small");
    count.dataset.count = group.id;
    summary.append(name, count);
    const list = document.createElement("ul");
    list.append(...group.items.map((item) => featureItem(item, features)));
    box.append(summary, list);
    return box;
  }));
  renderCounts(features);
}

/* ------------------------------------------------------------ diagnóstico */

async function renderHealth() {
  const health = await readHealth();
  const entries = Object.entries(health).sort(([a], [b]) => (ANCHOR_LABELS[a] ?? a).localeCompare(ANCHOR_LABELS[b] ?? b));
  const bad = failing(health);
  $("health-title").textContent = bad.length ? `Diagnóstico no YouTube · ${bad.length} com falha` : "Diagnóstico no YouTube";
  $("health-title").className = bad.length ? "health-bad" : "";
  $("healthNote").textContent = entries.length
    ? bad.length
      ? "O YouTube pode ter mudado a página. Atualize a aba; se continuar, avise para ajustar a extensão."
      : "Todas as peças encontraram o lugar na última visita."
    : "Abra um vídeo e um canal no YouTube para gerar o diagnóstico.";
  $("healthList").replaceChildren(...entries.map(([id, st]) => {
    const li = document.createElement("li");
    li.textContent = `${st.ok ? "✓" : "✗"} ${ANCHOR_LABELS[id] ?? id} · ${new Date(st.at).toLocaleString("pt-BR")}`;
    li.className = st.ok ? "" : "health-bad";
    return li;
  }));
}

/* ------------------------------------------------------------ início */

async function main() {
  $("logo").append(logo(26));
  for (const a of document.querySelectorAll<HTMLElement>("[data-icon]")) a.prepend(icon(a.dataset.icon as IconName, 18));
  const settings = await loadSettings();
  const mode = $<HTMLSelectElement>("serverMode");
  const url = $<HTMLInputElement>("serverUrl");
  const password = $<HTMLInputElement>("cloudPassword");
  const button = $<HTMLButtonElement>("connect");
  mode.value = settings.serverUrl === CLOUD_SERVER ? "cloud" : "local";
  url.value = settings.serverUrl === CLOUD_SERVER ? "http://127.0.0.1:5177" : settings.serverUrl;
  links(settings.serverUrl);
  $("version").textContent = `v${chrome.runtime.getManifest().version}`;
  const toggle = () => {
    $("localServer").hidden = mode.value !== "local";
    $("credentials").hidden = mode.value !== "cloud";
  };
  toggle();
  mode.addEventListener("change", toggle);

  $("connection").addEventListener("submit", async (event) => {
    event.preventDefault();
    const base = mode.value === "cloud" ? CLOUD_SERVER : normalizeServerUrl(url.value);
    url.classList.toggle("err", !base);
    if (!base) {
      status("Use o endereço local do Garimpo, por exemplo http://127.0.0.1:5177.", false);
      return;
    }
    button.disabled = true;
    button.textContent = "Conectando…";
    try {
      if (base === CLOUD_SERVER) {
        const allowed = await chrome.permissions.request({ origins: [`${CLOUD_SERVER}/*`] }).catch(() => false);
        if (!allowed) {
          status("Permita o acesso ao domínio oficial para conectar a extensão.", false);
          return;
        }
        if (password.value) {
          const result = (await chrome.runtime.sendMessage({ cloudPassword: password.value })) as ConnectResult | undefined;
          if (!result?.ok) {
            status(result?.error ?? "Não foi possível conectar com essa senha.", false);
            return;
          }
          password.value = "";
        }
      }
      await saveSettings({ serverUrl: base });
      links(base);
      if (await checkServer()) {
        await pullFeatures();
        await renderFeatures();
      }
    } catch {
      status("Não foi possível salvar a conexão. Abra novamente a extensão.", false);
    } finally {
      button.disabled = false;
      button.textContent = "Salvar e conectar";
    }
  });
  $("reconnect").addEventListener("click", () => void checkServer());

  // Desfaz todas as escolhas: só vale no segundo clique.
  const reset = $<HTMLButtonElement>("resetAll");
  const resetLabel = reset.textContent;
  reset.addEventListener("blur", () => { reset.dataset.sure = ""; reset.textContent = resetLabel; });
  reset.addEventListener("click", async () => {
    if (!reset.dataset.sure) {
      reset.dataset.sure = "1";
      reset.textContent = "Clique de novo para confirmar";
      return;
    }
    reset.dataset.sure = "";
    reset.textContent = resetLabel;
    syncNote("Voltando ao padrão…");
    const res = await saveFeatures(defaultFeatures());
    syncNote(res.synced ? "Recursos no padrão, aqui e no painel." : "Recursos no padrão nesta extensão.", !res.synced);
    await renderFeatures();
  });

  await renderFeatures();
  await renderHealth();
  $("healthReset").addEventListener("click", () => void clearHealth().then(renderHealth));
  try {
    if (await checkServer()) {
      if (await pullFeatures()) {
        await renderFeatures();
        syncNote("Recursos atualizados com o painel.");
      }
    }
  } finally {
    doneSyncing((await loadSettings()).features);
  }
}
void main();
