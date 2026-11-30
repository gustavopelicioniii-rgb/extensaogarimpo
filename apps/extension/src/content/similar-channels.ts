import type { LiveSimilarChannel, LiveSimilarResponse } from "@minerador/core";
import { fmtC } from "../shared/parse";
import { icon } from "./icons";
import { api, state } from "./state";
import { h } from "./ui";

const DIALOG_ID = "grm-similar-channels";
const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const outdated = "Atualize ou reinicie o servidor do Garimpo e tente novamente.";

function channelCard(channel: LiveSimilarChannel) {
  const avatar = h("span", { class: "grm-similar-avatar" }, icon("users", 20));
  if (channel.thumbnailUrl && /^https:\/\/(?:yt3\.googleusercontent\.com|yt3\.ggpht\.com)\//i.test(channel.thumbnailUrl)) {
    const image = h("img");
    image.src = channel.thumbnailUrl;
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
    avatar.append(image);
  }
  const score = channel.similarity > 80 && channel.similarity < 80.05 ? ">80%" : `${percent.format(channel.similarity)}%`;
  return h("li", { class: "grm-similar-card" },
    avatar,
    h("div", { class: "grm-similar-channel" },
      h("a", { class: "grm-similar-name", href: `https://www.youtube.com/channel/${encodeURIComponent(channel.channelId)}` }, channel.title),
      h("span", { class: "grm-similar-details" },
        `${channel.matchedVideos} de ${channel.sampledVideos} vídeos com temas em comum`,
        channel.subscribers === null ? null : ` · ${fmtC(channel.subscribers)} inscritos`,
      ),
      h("span", { class: "grm-similar-details" }, channel.sharedTerms.join(" · ")),
    ),
    h("span", { class: "grm-similar-score", title: "Score de similaridade" }, score),
  );
}

export function clearSimilarChannels() {
  document.getElementById(DIALOG_ID)?.remove();
}

export function openSimilarChannels(channelId: string, title: string, trigger?: HTMLElement) {
  if (document.getElementById(DIALOG_ID)) return;
  const token = state.navToken;
  const dialog = h("dialog", { id: DIALOG_ID, class: "grm-creator-dialog grm-similar-dialog" });
  const status = h("div", { class: "grm-similar-status" });
  status.setAttribute("role", "status");
  const formatInfo = h("p", { class: "grm-similar-details grm-similar-format" });
  const list = h("ul", { class: "grm-similar-list" });
  const retry = h("button", { class: "grm-btn", type: "button", onclick: () => void load() }, "Buscar novamente");
  let alternatives: LiveSimilarChannel[] = [];
  const broaden = h("button", { class: "grm-btn", type: "button", onclick: () => {
    status.textContent = `${alternatives.length} ${alternatives.length === 1 ? "alternativa" : "alternativas"} entre 70% e 80% de similaridade.`;
    list.replaceChildren(...alternatives.map(channelCard));
    broaden.hidden = true;
    retry.focus();
  } }, "Ampliar para 70%");
  broaden.hidden = true;
  const close = h("button", { class: "grm-ibtn grm-similar-close", type: "button", ariaLabel: "Fechar canais semelhantes", onclick: () => dialog.close() }, icon("x", 20));
  close.autofocus = true;
  dialog.setAttribute("aria-labelledby", "grm-similar-heading");
  dialog.append(
    h("header", {},
      h("div", {},
        h("h2", { id: "grm-similar-heading" }, "Canais semelhantes"),
        h("p", { class: "grm-similar-reference" }, title),
      ),
      close,
    ),
    status,
    formatInfo,
    list,
    h("footer", {},
      h("p", { class: "grm-similar-details" }, "Acima de 80% de similaridade pelos temas e formatos dos vídeos recentes. O idioma entra na comparação quando informado pelo YouTube."),
      broaden,
      retry,
    ),
  );
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (trigger?.isConnected) trigger.focus();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  void load();

  async function load() {
    retry.disabled = true;
    broaden.hidden = true;
    alternatives = [];
    list.replaceChildren();
    formatInfo.textContent = "";
    status.replaceChildren(h("span", { class: "grm-similar-spinner" }), "Buscando canais no YouTube…");
    const res = await api<LiveSimilarResponse>("POST", "/api/ext/channel/similar", { channelId });
    if (!dialog.open || !dialog.isConnected || state.navToken !== token) return;
    retry.disabled = false;
    if (!res.ok) {
      status.textContent = res.status === 404 && /^(HTTP 404|Rota não encontrada\.?)$/i.test(res.error.trim())
        ? outdated
        : res.error;
      return;
    }

    if (!res.data || !Array.isArray(res.data.channels)) {
      status.textContent = outdated;
      return;
    }
    const { channels, reference, status: resultStatus, checkedChannels, format } = res.data;
    if (resultStatus === "insufficient-reference") {
      status.textContent = "Os vídeos recentes do canal ainda têm pouca evidência de temas recorrentes para comparar.";
      return;
    }
    if (format) formatInfo.textContent = format === "up-to-three-minutes"
      ? "Comparação de vídeos de até 3 minutos."
      : "Comparação de vídeos com mais de 3 minutos.";
    const eligible = channels.filter(({ similarity }) => similarity > 80).sort((a, b) => b.similarity - a.similarity);
    const comparisons = `${checkedChannels} ${checkedChannels === 1 ? "canal comparado" : "canais comparados"}`;
    status.textContent = eligible.length
      ? `${eligible.length} ${eligible.length === 1 ? "resultado" : "resultados"} · ${comparisons} · ${reference.sampledVideos} vídeos do canal de referência`
      : `Nenhum canal passou de 80% nesta busca · ${comparisons}.`;
    list.replaceChildren(...eligible.map(channelCard));
    alternatives = (res.data.alternatives ?? [])
      .filter(({ similarity }) => similarity >= 70 && similarity <= 80)
      .sort((a, b) => b.similarity - a.similarity);
    broaden.hidden = eligible.length > 0 || alternatives.length === 0;
  }
}
