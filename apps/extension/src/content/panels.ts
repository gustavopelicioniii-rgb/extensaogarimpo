import type { ChannelCard, ExtChannelResponse, ExtObserveResponse, ExtVideo, TaskApi } from "@minerador/core";
import type { CaptionTrack, PageChannel, PlayerInfo } from "../shared/messages";
import { channelRefFromUrl, fmtC, fmtN, fmtX, formatCues, parseTranscript, clipText, type Cue } from "../shared/parse";
import { saveSettings } from "../shared/settings";
import { api, bridge, lookupNow, panelUrl, sleep, state } from "./state";
import { copyText, h, toast } from "./ui";
import { libraryControl } from "./library";
import { faceLabel, metricSource, paceLabel } from "../shared/evidence";
import { icon, logo, type IconName } from "./icons";
import { clearInline, closePopover, mount, popover, waitFor } from "./inline";
import { clearSimilarChannels, openSimilarChannels } from "./similar-channels";
import {openComments} from "./comments-tools";
import {downloadMetricCard,sponsorshipEvidence,timelineTools} from "./video-tools";
import { earningsBlock, videoEarningsBlock } from "./monetization";

const RARITY: Record<string, [string, string]> = { lendario: ["legend", "Lendário"], epico: ["epico", "Épico"], raro: ["raro", "Raro"] };

export function clearPanel() {
  clearInline();
  clearSimilarChannels();
  document.getElementById("grm-comments-tools")?.remove();
  document.getElementById("grm-root")?.remove();
}

/* ------------------------------------------------------------ peças comuns */

function rarityTag(r: string | null) {
  if (!r || !RARITY[r]) return null;
  const [cls, label] = RARITY[r]!;
  return h("span", { class: `grm-gem ${cls}` }, label);
}

function serverDownNote() {
  return h("p", { class: "grm-note" }, "Sem conexão com o Garimpo. Confira o status no menu da extensão e atualize a página.");
}

const tierOf = (x: number | null) => (x === null ? "t0" : x >= 30 ? "t3" : x >= 10 ? "t2" : x >= 5 ? "t1" : "t0");

/** Botão em forma de pílula, como os do YouTube. */
function pill(label: string, opts: { icon?: IconName; brand?: boolean; href?: string; onclick?: (e: MouseEvent) => void; tone?: string; title?: string; trailing?: IconName }) {
  const kids = [opts.brand ? logo(18) : null, opts.icon ? icon(opts.icon, 16) : null, h("span", {}, label), opts.trailing ? icon(opts.trailing, 16) : null];
  const cls = `grm-pill-btn${opts.tone ? ` ${opts.tone}` : ""}`;
  if (opts.href) return h("a", { class: cls, href: opts.href, target: "_blank", title: opts.title }, ...kids);
  return h("button", { class: cls, type: "button", title: opts.title, onclick: opts.onclick }, ...kids);
}

function menuItem(iconName: IconName, label: string, opts: { href?: string; onclick?: () => void; disabled?: boolean; title?: string }) {
  const kids = [icon(iconName, 16), h("span", {}, label)];
  if (opts.href) return h("a", { class: "grm-mitem", href: opts.href, target: "_blank" }, ...kids);
  return h("button", { class: "grm-mitem", type: "button", disabled: opts.disabled, title: opts.title, onclick: () => { closePopover(); opts.onclick?.(); } }, ...kids);
}

function collapseButton(root: HTMLElement) {
  const btn = h("button", { class: "grm-ibtn grm-collapse", type: "button", ariaLabel: "Recolher ou abrir", title: "Recolher" }, icon("chevronDown", 18));
  btn.addEventListener("click", () => {
    const now = !root.classList.contains("grm-collapsed");
    root.classList.toggle("grm-collapsed", now);
    state.settings.panelCollapsed = now;
    void saveSettings({ panelCollapsed: now });
  });
  return btn;
}

/** Caixa de métrica: rótulo, período, valor e variação. */
function metric(label: string, value: string, opts: { period?: string; delta?: { text: string; up: boolean } | null; hint?: string; sub?: string; tone?: string } = {}) {
  return h(
    "div",
    { class: `grm-metric${opts.tone ? ` ${opts.tone}` : ""}`, title: opts.hint },
    h("div", { class: "grm-metric-top" }, h("span", {}, label), opts.period ? h("small", {}, opts.period) : null),
    h("div", { class: "grm-metric-val" }, h("b", {}, value), opts.delta ? h("span", { class: `grm-delta ${opts.delta.up ? "up" : "down"}` }, opts.delta.text) : null, opts.sub ? h("small", {}, opts.sub) : null),
  );
}

const pct = (n: number) => `${n >= 0 ? "+" : ""}${(Math.round(n * 1000) / 10).toLocaleString("pt-BR")}%`;

/** Coleta completa de um canal fora da base (~3 unidades); espera ficar pronto. */
async function measure(channelId: string, onDone: () => void) {
  const res = await api<TaskApi>("POST", "/api/ext/channel/track", { channelId });
  if (!res.ok) {
    toast(res.error);
    return;
  }
  toast("Medindo o canal… (tarefa no Garimpo)");
  const token = state.navToken;
  for (let i = 0; i < 25; i++) {
    await sleep(3000);
    if (token !== state.navToken) return;
    const ch = await api<ExtChannelResponse>("GET", `/api/ext/channel?id=${channelId}`);
    if (ch.ok && ch.data.tracked && ch.data.card?.lastRefreshedAt) {
      toast("Canal medido.");
      onDone();
      return;
    }
  }
  toast("A medição está demorando — veja as tarefas no painel do Garimpo.");
}

/* ------------------------------------------------------------ página do vídeo */

/** Onde o cartão do vídeo fica: topo da coluna da direita; nos Shorts, flutuando. */
function placeVideoCard(card: HTMLElement): void {
  const ok = mount(card, () => {
    const col = document.querySelector("ytd-watch-flexy #secondary-inner") ?? document.querySelector("ytd-watch-flexy #secondary");
    return col && (col as HTMLElement).offsetParent !== null ? { parent: col, before: col.firstChild } : null;
  });
  if (!ok) {
    card.classList.add("grm-float");
    document.body.append(card);
  }
}

export async function renderWatchPanel(videoId: string) {
  const token = state.navToken;
  let info: PlayerInfo | null = null;
  for (let i = 0; i < 12 && token === state.navToken; i++) {
    const p = await bridge<PlayerInfo>("player");
    if (p?.videoId === videoId) {
      info = p;
      break;
    }
    await sleep(500);
  }
  if (token !== state.navToken) return;
  const look: ExtVideo | undefined = (await lookupNow([videoId])).get(videoId);
  if (token !== state.navToken) return;
  const channelId = info?.channelId || look?.channelId || null;
  const ch = channelId ? await api<ExtChannelResponse>("GET", `/api/ext/channel?id=${channelId}`) : null;
  if (token !== state.navToken) return;
  const tracked = Boolean(ch?.ok && ch.data.tracked);
  const card = ch?.ok ? ch.data.card : null;

  const views = info?.viewCount ?? look?.views ?? null;
  const published = info?.publishDate ?? look?.publishedAt ?? null;
  const hours = published ? Math.max(1, (Date.now() - new Date(published).getTime()) / 3_600_000) : null;
  const vph = look?.vph ?? (views !== null && hours ? views / hours : null);
  const isShort = look?.isShort ?? location.pathname.startsWith("/shorts/");
  // Short compara com a mediana de Shorts, que só vem na consulta do vídeo.
  const median = look?.channelMedian ?? (isShort ? null : (card?.medianViewsLong ?? null));
  let outlier = tracked && views !== null && median ? Math.round((views / median) * 100) / 100 : look?.outlier ?? null;
  const subs = card?.subs ?? look?.subs ?? null;
  const vps = views !== null && subs ? views / subs : null;
  const title = info?.title ?? look?.title ?? "";
  const tags = info?.keywords.length ? info.keywords : look?.tags ?? [];

  // Captura passiva: views exatas que a página já mostra viram snapshot (sem cota).
  if (tracked && state.settings.passiveCapture && info && info.viewCount !== null && !state.observed.has(videoId)) {
    state.observed.add(videoId);
    const obs = await api<ExtObserveResponse>("POST", "/api/ext/observe", {
      videoId,
      channelId: info.channelId,
      views: info.viewCount,
      title: info.title,
      publishedAt: info.publishDate,
      durationSec: info.lengthSeconds,
      tags: info.keywords,
    });
    if (obs.ok && obs.data.outlier !== null) outlier = obs.data.outlier;
    if (token !== state.navToken) return;
  }

  const f = state.settings.features;
  const showStats = f.videoAnalytics || (isShort && f.shortsAnalytics);
  const tier = tierOf(outlier);

  /* pílula ao lado do botão Inscrever-se */
  if (!isShort) {
    const label = outlier !== null ? `${fmtX(outlier)}× o normal` : tracked ? "Na base" : "Fora da base";
    const ownerPill = pill(label, {
      brand: true,
      tone: outlier !== null && outlier >= 2 ? `ok ${tier}` : "muted",
      title: outlier !== null ? "Views deste vídeo ÷ normal (mediana) do canal" : "Canal ainda não medido pelo Garimpo",
      ...(channelId ? { href: panelUrl(tracked ? `/#/canal/${channelId}` : `/#/comparar-canais?ids=${encodeURIComponent(channelId)}`) } : {}),
    });
    ownerPill.id = "grm-owner-pill";
    mount(ownerPill, () => {
      const owner = document.querySelector("ytd-watch-metadata #owner");
      return owner ? { parent: owner, before: null } : null;
    });
  }

  /* atalho "Vídeos semelhantes" nos filtros da coluna da direita */
  if (title && f.similarVideos && !isShort) {
    const chip = h("a", { id: "grm-similar-chip", class: "grm-yt-chip", href: panelUrl(`/#/descoberta?aba=videos&q=${encodeURIComponent(Array.from(title).slice(0, 100).join(""))}`), target: "_blank" }, logo(14), "Vídeos semelhantes");
    void waitFor("ytd-watch-flexy yt-chip-cloud-renderer #chips", token).then((chips) => {
      if (chips) mount(chip, () => {
        const c = document.querySelector("ytd-watch-flexy yt-chip-cloud-renderer #chips");
        return c ? { parent: c, before: c.children[1] ?? null } : null;
      });
    });
  }

  /* cartão da análise */
  const root = h("section", { id: "grm-video", class: `grm-vcard${state.settings.panelCollapsed ? " grm-collapsed" : ""}` });
  root.setAttribute("aria-label", "Análise do vídeo no Garimpo");
  const head = h(
    "header",
    { class: "grm-vhead" },
    logo(24, true),
    h("span", { class: "grm-vtitle" }, h("b", {}, "Garimpo"), h("small", {}, isShort ? "análise do Short" : "análise do vídeo")),
    channelId && h("a", { class: "grm-ibtn", href: panelUrl(tracked ? `/#/canal/${channelId}` : `/#/comparar-canais?ids=${encodeURIComponent(channelId)}`), target: "_blank", title: tracked ? "Abrir canal no Garimpo" : "Comparar canal no Garimpo" }, icon("external", 16)),
    collapseButton(root),
  );

  const stats = showStats
    ? h(
        "div",
        { class: "grm-vstats" },
        h("div", { class: `grm-vstat ${tier}`, title: outlier !== null ? "Views ÷ normal (mediana) do canal" : "Canal fora da base: sem o normal do canal" }, h("span", {}, "Outlier"), h("b", {}, outlier !== null ? `${fmtX(outlier)}×` : "—")),
        h("div", { class: "grm-vstat", title: paceLabel(look) }, h("span", {}, look?.vph != null ? "Views/h" : "Views/h (média)"), h("b", {}, fmtC(vph))),
        h("div", { class: "grm-vstat", title: "Views ÷ inscritos do canal" }, h("span", {}, "Views ÷ insc."), h("b", {}, vps !== null ? `${fmtX(vps)}×` : "—")),
      )
    : null;

  const thumb = h("img", { class: "grm-vthumb-img" });
  thumb.src = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  thumb.alt = "";
  const thumbRow = h(
    "div",
    { class: "grm-vthumb" },
    thumb,
    h(
      "div",
      { class: "grm-vthumb-side" },
      h("b", {}, title || "Vídeo"),
      h("a", { class: "grm-btn grm-primary grm-block", href: panelUrl(`/#/thumbs?video=${encodeURIComponent(videoId)}`), target: "_blank" }, "Ver miniaturas semelhantes", icon("external", 14)),
    ),
  );

  const toolButton = (iconName: IconName, label: string, opts: { href?: string; onclick?: () => void; disabled?: boolean; title?: string }) =>
    opts.href
      ? h("a", { class: "grm-vtool", href: opts.href, target: "_blank", title: opts.title ?? label }, icon(iconName, 16), h("span", {}, label))
      : h("button", { class: "grm-vtool", type: "button", disabled: opts.disabled, title: opts.title ?? label, onclick: opts.onclick }, icon(iconName, 16), h("span", {}, label));

  const commentsOptions = {filter:f.commentFilter,analysis:f.commentAnalyzer,select:f.communityActions};
  const commentButton = f.commentFilter || f.commentAnalyzer || f.communityActions;
  const saveCard = (anonymous: boolean) => downloadMetricCard({
    title: anonymous ? "Desempenho do vídeo" : title || "Vídeo do YouTube",
    subtitle: anonymous ? "Métricas sem identificação" : info?.author || look?.channelTitle || "YouTube",
    metrics: [["Visualizações",fmtN(views)], [look?.vph != null?"Views/h medidas":"Views/h médias",fmtC(vph)], ["Outlier",outlier===null?"—":`${fmtX(outlier)}×`]],
    footer: info?.viewCount != null ? "Views da página aberta · Outlier compara com a mediana do canal" : metricSource(look),
    filename: anonymous ? "garimpo-desempenho.png" : `garimpo-video-${videoId}.png`,
  });
  const tools = h(
    "div",
    { class: "grm-vtools" },
    f.transcript && toolButton("text", "Transcrição", { disabled: !info?.tracks.length, title: info?.tracks.length ? "Ler e copiar a legenda" : "Vídeo sem legenda", onclick: () => info && void openTranscript(info) }),
    f.copyTitle && toolButton("copy", "Copiar título", { onclick: () => void copyText(title).then((ok) => toast(ok ? "Título copiado." : "Não deu para copiar.")) }),
    f.saveThumbnail && toolButton("download", "Miniatura", { href: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`, title: "Capa em tamanho real" }),
    toolButton("film", "Estúdio", { title: "Preparar projeto no Estúdio com este vídeo como referência", href: panelUrl(`/#/estudio?referencia=${videoId}&titulo=${encodeURIComponent(clipText(title, 150))}`) }),
    channelId && toolButton("columns", "Comparar", { href: panelUrl(`/#/comparar-canais?ids=${encodeURIComponent(channelId)}`) }),
    title && f.similarVideos && toolButton("search", "Parecidos", { href: panelUrl(`/#/descoberta?aba=videos&q=${encodeURIComponent(Array.from(title).slice(0, 100).join(""))}`) }),
    commentButton && !isShort && toolButton("text", "Comentários", {onclick:()=>openComments(f.commentFilter||f.communityActions?"filter":"analysis", commentsOptions)}),
    f.videoCardShot && toolButton("download", "Cartão PNG", {onclick:()=>saveCard(false)}),
    f.performanceShot && toolButton("chart", "Desempenho PNG", {onclick:()=>saveCard(true)}),
  );

  const tagBox = h("div", { class: "grm-tags" });
  for (const t of tags.slice(0, 40)) tagBox.append(h("button", { class: "grm-chip", title: "Copiar", onclick: () => void copyText(t).then(() => toast(`Copiado: ${t}`)) }, t));

  const more = h(
    "details",
    { class: "grm-secondary" },
    h("summary", {}, "Mais dados do vídeo"),
    h(
      "div",
      { class: "grm-grid" },
      stat("Views", fmtN(views), info?.viewCount != null ? "Número que a página aberta informa" : "Visualizações da última coleta disponível"),
      stat("Normal do canal", fmtC(median), "Mediana de views dos vídeos recentes do canal"),
      stat("Inscritos", fmtC(subs)),
      stat("Publicado", published ? new Date(published).toLocaleDateString("pt-BR") : "—"),
    ),
    h("div", { class: "grm-row" }, rarityTag(card?.rarity ?? look?.rarity ?? null), card?.nicheName ? h("span", { class: "grm-pill" }, card.nicheName) : null, h("span", { class: "grm-pill" }, faceLabel(card, ch?.ok ? ch.data.assessment : null))),
    h(
      "p",
      { class: "grm-note" },
      `${metricSource(look)}. ${info?.viewCount != null ? "Views atualizadas pela página aberta. " : ""}${paceLabel(look)}. Áudio: ${look?.audioLanguage ?? "não informado"}${look?.audioLanguage ? " (declarado pelo canal; não verificado por escuta)" : ""}.`,
    ),
    tags.length ? h("div", { class: "grm-section" }, h("div", { class: "grm-label" }, `Tags (${tags.length})`, h("button", { class: "grm-link", onclick: () => void copyText(tags.join(", ")).then(() => toast("Tags copiadas.")) }, "copiar todas")), tagBox) : null,
  );

  const save = f.swipeFile
    ? h(
        "details",
        { class: "grm-secondary" },
        h("summary", {}, "Salvar no arquivo de referência"),
        libraryControl("video", videoId, {
          title: title || videoId,
          views,
          durationSec: info?.lengthSeconds ?? look?.durationSec ?? null,
          publishedAt: published && !Number.isNaN(Date.parse(published)) ? new Date(published).toISOString() : null,
          thumbUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          outlier,
          vph: look?.vph ?? null,
          vphLifetime: look?.vphLifetime ?? (look?.vph == null ? vph : null),
          ...(channelId ? { channelId } : {}),
          ...(info?.author || look?.channelTitle ? { channelTitle: info?.author || look!.channelTitle! } : {}),
          ...(info?.viewCount != null ? { metricsCollectedAt: new Date().toISOString() } : look?.collectedAt ? { metricsCollectedAt: look.collectedAt } : {}),
        }),
        channelId ? h("details", { class: "grm-secondary" }, h("summary", {}, "Salvar também o canal"), libraryControl("channel", channelId, { title: card?.title || info?.author || look?.channelTitle || channelId, channelId })) : null,
      )
    : null;

  const footer = state.serverDown
    ? serverDownNote()
    : channelId && !tracked
      ? h("button", { class: "grm-btn grm-block", onclick: () => void measure(channelId, () => void renderWatchPanel(videoId)) }, icon("pulse", 15), "Medir este canal (≈3 unidades)")
      : null;

  root.append(
    head,
    h(
      "div",
      { class: "grm-vbody" },
      state.quotaExhausted ? h("p", { class: "grm-note" }, "Cota do YouTube atingida. Exibindo os dados disponíveis; salvar referências continua funcionando.") : null,
      stats,
      f.monetization ? videoEarningsBlock(videoId, views, isShort, ch?.ok ? ch.data : null) : null,
      thumbRow,
      tools,
      f.timelineTools ? timelineTools(videoId, isShort) : null,
      f.sponsorship && !isShort ? sponsorshipEvidence() : null,
      more,
      save,
      footer,
    ),
  );
  placeVideoCard(root);
}

const stat = (label: string, value: string, hint?: string) => h("div", { class: "grm-stat", title: hint }, h("span", {}, label), h("b", {}, value));

/* ------------------------------------------------------------ transcrição */

async function loadTrack(videoId: string, track: CaptionTrack, useCaptured: boolean): Promise<Cue[]> {
  // 1) a legenda que o player já baixou (quando o CC foi ligado)
  if (useCaptured) {
    const captured = await bridge<string>("captions", videoId);
    if (captured) {
      try { const cues = parseTranscript(captured); if (cues.length) return cues; } catch { /* tenta a faixa escolhida abaixo */ }
    }
  }
  // 2) a mesma URL que o player usa
  try {
    const url = new URL(track.baseUrl, location.href);
    if (url.hostname !== location.hostname) return [];
    url.searchParams.set("fmt", "json3");
    const res = await fetch(url.href, { credentials: "include" });
    return res.ok ? parseTranscript(await res.text()) : [];
  } catch {
    return [];
  }
}

async function openTranscript(info: PlayerInfo) {
  document.querySelector(".grm-modal")?.remove();
  const tracks = [...info.tracks].sort((a, b) => Number(a.kind === "asr") - Number(b.kind === "asr"));
  let withTime = true;
  let cues: Cue[] = [];
  let revision = 0;
  let sending = false;
  const body = h("div", { class: "grm-transcript" }, "Carregando…");
  const select = h("select", { class: "grm-select", ariaLabel: "Legenda" });
  tracks.forEach((t, i) => select.append(h("option", { value: String(i) }, `${t.name}${t.kind === "asr" ? " (automática)" : ""}`)));
  const save = h("button", { class: "grm-btn", disabled: true, onclick: async () => {
    if (!cues.length || sending) return;
    sending = true;
    save.disabled = true;
    try {
      const res = await api("POST", "/api/ext/production/transcript", { videoId: info.videoId, text: formatCues(cues, withTime) });
      toast(res.ok ? "Legenda salva. Abra Transcrição no painel do Garimpo." : res.error);
    } finally { sending = false; save.disabled = !cues.length; }
  } }, "Salvar no Garimpo");
  const show = () => {
    body.textContent = cues.length ? formatCues(cues, withTime) : "O YouTube não liberou esta legenda. Ligue a legenda (CC) no player uma vez e clique em Transcrição de novo.";
  };
  const load = async () => {
    const current = ++revision;
    cues = [];
    save.disabled = true;
    body.textContent = "Carregando…";
    const track = tracks[Number(select.value)]!;
    const next = await loadTrack(info.videoId, track, tracks.length === 1);
    if (current !== revision) return;
    cues = next;
    save.disabled = sending || !cues.length;
    show();
  };
  select.addEventListener("change", () => void load());
  const modal: HTMLDivElement = h(
    "div",
    { class: "grm-modal", onclick: (e) => e.target === modal && modal.remove() },
    h(
      "div",
      { class: "grm-dialog" },
      h("header", { class: "grm-dhead" }, logo(24, true), h("span", { class: "grm-vtitle" }, h("b", {}, "Transcrição"), h("small", {}, info.title)), h("button", { class: "grm-ibtn", ariaLabel: "Fechar", onclick: () => modal.remove() }, icon("x", 18))),
      h(
        "div",
        { class: "grm-actions grm-dbar" },
        select,
        h("button", { class: "grm-btn", onclick: () => ((withTime = !withTime), show()) }, "Tempos on/off"),
        h("button", { class: "grm-btn grm-primary", onclick: () => void copyText(formatCues(cues, withTime)).then((ok) => toast(ok ? "Transcrição copiada." : "Não deu para copiar.")) }, "Copiar"),
        save,
      ),
      body,
    ),
  );
  document.body.append(modal);
  await load();
}

/* ------------------------------------------------------------ página do canal */

/** Pílulas ao lado do botão Inscrever-se. */
function channelActions(channelId: string, card: ChannelCard | null, folders: ExtChannelResponse["folders"], title: string) {
  const f = state.settings.features;
  const wrap = h("div", { id: "grm-ch-actions", class: "grm-ch-actions" });
  if (card) {
    const x = card.maxOutlier30d;
    wrap.append(
      pill(x !== null ? `Pico ${fmtX(x)}× em 30 d` : "Na base", {
        brand: true,
        tone: x !== null && x >= 5 ? `ok ${tierOf(x)}` : "muted",
        href: panelUrl(`/#/canal/${channelId}`),
        title: "Maior outlier dos últimos 30 dias (views ÷ normal do canal)",
      }),
    );
  } else {
    wrap.append(pill("Medir canal", { brand: true, tone: "primary", title: "Coleta completa do canal (≈3 unidades de cota)", onclick: () => void measure(channelId, () => void renderChannelPanel()) }));
  }
  const toolsBtn = pill("Ferramentas do canal", { brand: true, trailing: "more" });
  toolsBtn.setAttribute("aria-haspopup", "dialog");
  toolsBtn.addEventListener("click", () => {
    const folderBox = h("div", { class: "grm-tags" });
    for (const fo of folders) {
      const chip = h("button", { class: `grm-chip${fo.member ? " on" : ""}`, onclick: async () => {
        const r = fo.member ? await api("DELETE", `/api/folders/${fo.id}/channels/${channelId}`) : await api("POST", `/api/folders/${fo.id}/channels`, { channelId });
        if (r.ok) {
          fo.member = !fo.member;
          chip.classList.toggle("on", fo.member);
          chip.textContent = `${fo.member ? "✓" : "+"} ${fo.name}`;
        } else toast(r.error);
      } }, `${fo.member ? "✓" : "+"} ${fo.name}`);
      folderBox.append(chip);
    }
    const saveBox = h("div", { class: "grm-mextra" });
    // "Salvar" abre o formulário dentro do próprio menu, sem fechá-lo.
    const saveItem = f.swipeFile
      ? h("button", { class: "grm-mitem", type: "button", onclick: () => {
          if (saveBox.childElementCount) saveBox.replaceChildren();
          else saveBox.append(libraryControl("channel", channelId, { title, channelId }));
        } }, icon("bookmark", 16), h("span", {}, "Salvar no arquivo de referência"))
      : null;
    const menu = h(
      "div",
      { class: "grm-mlist" },
      h("div", { class: "grm-mhead" }, logo(18), h("b", {}, "Ferramentas do canal")),
      saveItem,
      card && menuItem("chart", "Abrir análise no Garimpo", { href: panelUrl(`/#/canal/${channelId}`) }),
      f.similarChannels && menuItem("users", "Canais semelhantes", { onclick: () => openSimilarChannels(channelId, title, toolsBtn) }),
      menuItem("columns", "Comparar canal", { href: panelUrl(`/#/comparar-canais?ids=${encodeURIComponent(channelId)}`) }),
      !card && menuItem("pulse", "Medir este canal (≈3 unidades)", { onclick: () => void measure(channelId, () => void renderChannelPanel()) }),
      folders.length ? h("div", { class: "grm-msection" }, h("div", { class: "grm-label" }, "Pastas"), folderBox) : null,
      saveBox,
    );
    popover(toolsBtn, menu);
  });
  wrap.append(toolsBtn);
  return wrap;
}

/** Cartão "Análise rápida do canal" abaixo do cabeçalho. */
function quickCard(channelId: string, card: ChannelCard, assessment: ExtChannelResponse["assessment"], earnings?: ExtChannelResponse["earnings"]) {
  const root = h("section", { id: "grm-quick", class: `grm-quick${state.settings.panelCollapsed ? " grm-collapsed" : ""}` });
  root.setAttribute("aria-label", "Análise rápida do canal no Garimpo");
  const weekAvg = card.viewsGrowth30d !== null ? (card.viewsGrowth30d / 30) * 7 : null;
  const viewsDelta = card.viewsGrowth7d !== null && weekAvg ? { text: pct(card.viewsGrowth7d / weekAvg - 1), up: card.viewsGrowth7d >= weekAvg } : null;
  const prevSubs = card.subs !== null && card.subsGrowth30d !== null ? card.subs - card.subsGrowth30d : null;
  const subsDelta = prevSubs && card.subsGrowth30d !== null ? { text: pct(card.subsGrowth30d / prevSubs), up: card.subsGrowth30d >= 0 } : null;
  const x = card.maxOutlier30d;
  root.append(
    h(
      "header",
      { class: "grm-qhead" },
      logo(20),
      h("b", {}, "Análise rápida do canal"),
      h("span", { class: "grm-tag" }, "Garimpo"),
      h("span", { class: "grm-spacer" }),
      h("a", { class: "grm-qlink", href: panelUrl(`/#/canal/${channelId}`), target: "_blank" }, "Relatório completo"),
      h("a", { class: "grm-ibtn", href: panelUrl("/#/extensao"), target: "_blank", title: "Recursos da extensão" }, icon("gear", 16)),
      collapseButton(root),
    ),
    h(
      "div",
      { class: "grm-qgrid" },
      metric("Views ganhas", card.viewsGrowth7d === null ? "—" : `${card.viewsGrowth7d >= 0 ? "+" : ""}${fmtN(card.viewsGrowth7d)}`, { period: "7 dias", delta: viewsDelta, hint: "Variação comparada à média semanal dos últimos 30 dias" }),
      metric("Inscritos", card.subsHidden ? "ocultos" : fmtC(card.subs), { period: "30 dias", delta: subsDelta, hint: "Variação de inscritos nos últimos 30 dias" }),
      metric("Normal por vídeo", fmtC(card.medianViewsLong), { period: "longos", hint: "Mediana de views dos vídeos longos recentes", sub: card.medianViewsShort != null ? `Shorts: ${fmtC(card.medianViewsShort)}` : undefined }),
      metric("Maior outlier", x === null ? "—" : `${fmtX(x)}×`, { period: "30 dias", tone: tierOf(x), hint: "Views do melhor vídeo ÷ normal do canal" }),
      metric("Postagens", card.uploadsLast30d === null ? "—" : `${card.uploadsLast30d} vídeos`, { period: "30 dias", sub: card.ageDays === null ? undefined : `canal com ${Math.round(card.ageDays)} dias`, hint: card.ageSource === "first_video" ? "Idade contada desde o 1º vídeo" : "Idade contada desde a criação do canal" }),
    ),
    h(
      "footer",
      { class: "grm-qfoot" },
      rarityTag(card.rarity),
      card.nicheName ? h("span", { class: "grm-pill" }, card.nicheName) : null,
      card.subniche ? h("span", { class: "grm-pill" }, card.subniche) : null,
      h("span", { class: "grm-pill" }, faceLabel(card, assessment)),
      h("span", { class: "grm-qnote" }, `Coleta: ${card.lastRefreshedAt ? new Date(card.lastRefreshedAt).toLocaleString("pt-BR") : "data indisponível"}`),
    ),
  );
  if (state.settings.features.monetization) root.querySelector(".grm-qgrid")?.after(earningsBlock(channelId, earnings));
  return root;
}

/** Cartão para canal fora da base ou sem identificação. */
function quickEmpty(message: string, ...actions: (Node | null | false)[]) {
  const root = h("section", { id: "grm-quick", class: "grm-quick" });
  root.append(
    h("header", { class: "grm-qhead" }, logo(20), h("b", {}, "Análise rápida do canal"), h("span", { class: "grm-tag" }, "Garimpo")),
    h("div", { class: "grm-qempty" }, h("p", {}, message), h("div", { class: "grm-actions" }, ...actions.filter((a): a is Node => Boolean(a)))),
  );
  return root;
}

function mountQuick(node: HTMLElement) {
  mount(node, () => {
    const header = document.querySelector("ytd-tabbed-page-header #page-header yt-page-header-renderer") ?? document.querySelector("yt-page-header-renderer");
    return header?.parentElement ? { parent: header.parentElement, before: header.nextSibling } : null;
  });
}

/** Abas extras na barra Início · Vídeos · Shorts… */
function channelTabs(channelId: string, card: ChannelCard | null, title: string) {
  const f = state.settings.features;
  const tab = (label: string, href: string) => h("a", { class: "grm-tab", href, target: "_blank" }, logo(16), h("span", {}, label));
  const wrap = h(
    "div",
    { id: "grm-tabs", class: "grm-tabs" },
    f.similarChannels && h("button", {
      class: "grm-tab grm-tab-button", type: "button",
      onclick: (event) => openSimilarChannels(channelId, title, event.currentTarget as HTMLButtonElement),
    }, logo(16), h("span", {}, "Canais semelhantes")),
    (f.channelAnalyzer || f.channelAnalytics) && tab("Análise", panelUrl(card ? `/#/canal/${channelId}` : `/#/comparar-canais?ids=${encodeURIComponent(channelId)}`)),
    tab("Visão do nicho", panelUrl(card?.nicheId ? `/#/nicho/canais/longo?niche=${card.nicheId}` : "/#/nicho")),
  );
  mount(wrap, () => {
    const tabs = document.querySelector("ytd-tabbed-page-header yt-tab-group-shape .tabGroupShapeTabs") ?? document.querySelector("ytd-tabbed-page-header #tabsContent");
    return tabs ? { parent: tabs, before: null } : null;
  });
}

export async function renderChannelPanel() {
  const token = state.navToken;
  const ref = channelRefFromUrl(location.href);
  const fromPage = await bridge<PageChannel>("channel");
  if (token !== state.navToken) return;
  // O dado da página pode ser do canal anterior logo após a navegação: confere com a URL.
  const pageMatches = fromPage && (!ref || ("id" in ref ? ref.id === fromPage.id : fromPage.vanityUrl?.toLowerCase().endsWith(ref.handle.toLowerCase())));
  const query = pageMatches ? `id=${fromPage.id}` : ref ? ("id" in ref ? `id=${ref.id}` : `handle=${encodeURIComponent(ref.handle)}`) : null;
  if (!query) return;
  const [res] = await Promise.all([api<ExtChannelResponse>("GET", `/api/ext/channel?${query}`), waitFor("yt-page-header-renderer yt-flexible-actions-view-model, ytd-tabbed-page-header", token)]);
  if (token !== state.navToken) return;
  const f = state.settings.features;
  const showQuick = f.channelAnalytics || f.quickChannel;
  if (!res.ok) {
    if (showQuick) mountQuick(quickEmpty(state.serverDown ? "Sem conexão com o Garimpo. Confira o status no menu da extensão e atualize a página." : res.error));
    return;
  }
  const { tracked, card, channelId, folders } = res.data;
  if (!channelId) {
    if (showQuick) mountQuick(quickEmpty("Este canal não está na sua base e o servidor não conseguiu identificá-lo. Para medir canais novos daqui, configure a YOUTUBE_API_KEY no .env do Garimpo."));
    return;
  }
  const title = card?.title || document.querySelector("yt-page-header-renderer h1, ytd-c4-tabbed-header-renderer #channel-name, h1")?.textContent?.trim().slice(0, 500) || channelId;
  const actions = channelActions(channelId, tracked ? card : null, folders, title);
  mount(actions, () => {
    const row = document.querySelector("yt-page-header-renderer yt-flexible-actions-view-model");
    return row ? { parent: row, before: null } : null;
  });
  channelTabs(channelId, tracked ? card : null, title);

  if (!tracked || !card) {
    const btn = h("button", { class: "grm-btn grm-primary", onclick: () => void measure(channelId, () => void renderChannelPanel()) }, icon("pulse", 15), "Medir este canal (≈3 unidades)");
    if (showQuick) mountQuick(quickEmpty("Canal fora da sua base. Meça para ver views ganhas, inscritos, normal por vídeo e outliers — ou salve como referência sem gastar cota.", btn, h("a", { class: "grm-btn", href: panelUrl(`/#/comparar-canais?ids=${channelId}`), target: "_blank" }, "Abrir comparação")));
    if (state.settings.autoMeasure) btn.click();
    return;
  }
  if (showQuick) mountQuick(quickCard(channelId, card, res.data.assessment, res.data.earnings));
}
