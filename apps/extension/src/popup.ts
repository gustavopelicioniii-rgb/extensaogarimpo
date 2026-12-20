import { ANCHOR_LABELS, clearHealth, failing, readHealth } from "./shared/health";
import { EXT_FEATURES, isSoonFeature, type ExtFeatureFlags, type ExtFeatureId } from "@minerador/core";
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
  $("dot").className = ok === undefined ? "dot" : ok ? "dot ok" : "dot bad";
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

function featureItem(f: (typeof EXT_FEATURES)[number], flags: ExtFeatureFlags): HTMLLIElement {
  const li = document.createElement("li");
  li.className = "feature";
  li.dataset.search = `${f.title} ${f.description}`.toLocaleLowerCase("pt-BR");
  const title = document.createElement("b");
  title.textContent = f.title;
  if (f.status === "painel") {
    const plan = document.createElement("span");
    plan.className = "plan";
    plan.textContent = "Painel";
    title.append(plan);
  }
  const desc = document.createElement("small");
  desc.textContent = isSoonFeature(f) ? ((f as { reason?: string }).reason ?? f.description) : f.description;
  li.append(title, desc);
  if (f.status === "painel" && "path" in f) {
    const a = document.createElement("a");
    a.href = new URL(`/#${f.path}`, connectedBase).href;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.textContent = "Abrir →";
    li.append(a);
  } else if (f.status === "youtube") {
    const sw = document.createElement("button");
    sw.type = "button";
    sw.className = "switch";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-label", f.title);
    sw.setAttribute("aria-checked", String(Boolean(flags[f.id as ExtFeatureId])));
    sw.addEventListener("click", async () => {
      const next = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(next));
      syncNote("Salvando…");
      const res = await saveFeatures({ [f.id]: next } as Partial<ExtFeatureFlags>);
      syncNote(res.synced ? "Salvo aqui e no painel." : `Salvo nesta extensão. Painel: ${res.error ?? "sem conexão"}`, !res.synced);
      void renderCount();
    });
    li.append(sw);
  } else if ("action" in f) {
    const link = document.createElement("a");
    link.href = new URL(`/#${(f as { action?: string }).action ?? ""}`, connectedBase).href;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "Conferir vídeo próprio →";
    li.append(link);
  }
  return li;
}

async function renderCount() {
  const { features } = await loadSettings();
  const on = EXT_FEATURES.filter((f) => f.status === "youtube" && features[f.id as ExtFeatureId]).length;
  const total = EXT_FEATURES.filter((f) => f.status === "youtube").length;
  $("featureCount").textContent = `${on} de ${total} ligados`;
}

async function renderFeatures() {
  const { features } = await loadSettings();
  const list = $("features");
  const soon = $("soonList");
  list.replaceChildren(...EXT_FEATURES.filter((f) => !isSoonFeature(f)).map((f) => featureItem(f, features)));
  const later = EXT_FEATURES.filter((f) => isSoonFeature(f));
  soon.replaceChildren(...later.map((f) => featureItem(f, features)));
  $("soonTitle").textContent = `Em breve (${later.length})`;
  ($("soonTitle").parentElement as HTMLElement).hidden = later.length === 0;
  await renderCount();
}

/* ------------------------------------------------------------ diagnóstico */

async function renderHealth() {
  const health = await readHealth();
  const entries = Object.entries(health).sort(([a], [b]) => (ANCHOR_LABELS[a] ?? a).localeCompare(ANCHOR_LABELS[b] ?? b));
  const bad = failing(health);
  const box = $("healthBox") as HTMLDetailsElement;
  $("health-title").textContent = bad.length ? `Diagnóstico no YouTube · ${bad.length} com falha` : "Diagnóstico no YouTube";
  if (bad.length) box.open = true;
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

  $<HTMLInputElement>("featureSearch").addEventListener("input", (e) => {
    const q = (e.target as HTMLInputElement).value.trim().toLocaleLowerCase("pt-BR");
    for (const li of document.querySelectorAll<HTMLLIElement>("li.feature")) li.hidden = Boolean(q) && !li.dataset.search?.includes(q);
    if (q) ($(("soonTitle")).parentElement as HTMLDetailsElement).open = true;
  });
  $("resetAll").addEventListener("click", async () => {
    syncNote("Redefinindo…");
    const res = await saveFeatures(defaultFeatures());
    syncNote(res.synced ? "Recursos redefinidos aqui e no painel." : "Recursos redefinidos nesta extensão.", !res.synced);
    await renderFeatures();
  });

  await renderFeatures();
  await renderHealth();
  $("healthReset").addEventListener("click", () => void clearHealth().then(renderHealth));
  if (await checkServer()) {
    if (await pullFeatures()) {
      await renderFeatures();
      syncNote("Recursos atualizados com o painel.");
    }
  }
}
void main();
