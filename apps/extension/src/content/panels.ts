import type { ChannelCard, ExtChannelResponse, ExtObserveResponse, ExtVideo, TaskApi } from "@minerador/core";
import type { CapturedCaption, CaptionTrack, PageChannel, PlayerInfo } from "../shared/messages";
import { channelRefFromUrl, fmtC, fmtN, fmtX, formatCues, parseTranscript, type Cue } from "../shared/parse";
import { saveSettings } from "../shared/settings";
import { api, bridge, lookupNow, panelUrl, sleep, state } from "./state";
import { busyButton, copyText, countUp, h, openModal, skeleton, toast } from "./ui";
import { libraryControl } from "./library";
import { faceLabel, metricSource, paceLabel } from "../shared/evidence";
import { icon, logo, type IconName } from "./icons";
import { clearInline, closePopover, mount, popover, waitFor } from "./inline";
import { clearSimilarChannels, openSimilarChannels } from "./similar-channels";
import {openComments} from "./comments-tools";
import { languageSearch } from "./language-search";
import {downloadMetricCard,sponsorshipEvidence,timelineTools} from "./video-tools";
import { earningsBlock, videoEarnings } from "./monetization";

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

const BLOCKED_NOTE = "Você bloqueou este canal. Para medir, desbloqueie em Canais bloqueados no painel.";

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

type Count = [number, (n: number) => string];

/** Caixa de métrica: rótulo, período, valor e variação. `count`: o valor sobe até o final ao chegar. */
function metric(label: string, value: string, opts: { period?: string; delta?: { text: string; up: boolean } | null; hint?: string; sub?: string; tone?: string; count?: Count | null } = {}) {
  const b = h("b", {}, value);
  if (opts.count) countUp(b, ...opts.count);
  return h(
    "div",
    { class: `grm-metric${opts.tone ? ` ${opts.tone}` : ""}`, title: opts.hint },
    h("div", { class: "grm-metric-top" }, h("span", {}, label), opts.period ? h("small", {}, opts.period) : null),
    h("div", { class: "grm-metric-val" }, b, opts.delta ? h("span", { class: `grm-delta ${opts.delta.up ? "up" : "down"}` }, opts.delta.text) : null, opts.sub ? h("small", {}, opts.sub) : null),
  );
}

const pct = (n: number) => `${n >= 0 ? "+" : ""}${(Math.round(n * 1000) / 10).toLocaleString("pt-BR")}%`;

/** Vermelho de destaque só para outliers altos (o mesmo corte dos selos vermelhos). */
const hot = (x: number | null) => (x !== null && x >= 10 ? " grm-hot" : "");

/** Os cartões de espera ficam com a classe grm-loading: quem os substitui entra com animação. */
const replacingSkeleton = (id: string) => Boolean(document.querySelector(`#${id}.grm-loading`));

/**
 * Coleta completa de um canal fora da base (~3 unidades); espera ficar pronto.
 * Com `btn`, o próprio botão mostra que está medindo e há quanto tempo.
 */
async function measure(channelId: string, onDone: () => void, btn?: HTMLButtonElement) {
  const work = btn ? busyButton(btn, "Medindo…") : null;
  const started = Date.now();
  const tick = work ? setInterval(() => (work.text.textContent = `Medindo… ${Math.round((Date.now() - started) / 1000)} s`), 1000) : undefined;
  try {
    const res = await api<TaskApi>("POST", "/api/ext/channel/track", { channelId });
    if (!res.ok) {
      toast(res.error);
      return;
    }
    if (!work) toast("Medindo o canal… (tarefa no Garimpo)");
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
  } finally {
    clearInterval(tick);
    work?.done();
  }
}

/* ------------------------------------------------------------ página do vídeo */

type MoreTab = "tools" | "data" | "tags";
/** A aba de "Mais" continua como a pessoa deixou enquanto ela troca de vídeo. */
let moreTab: MoreTab | null = null;

/** Quanto esperar pela coluna da direita antes de mostrar o cartão flutuando. */
const COLUMN_WAIT_MS = 8000;

/** O cartão mais recente (o de espera ou o definitivo): só ele pode passar a flutuar. */
let currentVideoCard: HTMLElement | null = null;

/** Onde o cartão do vídeo fica: topo da coluna da direita; nos Shorts, flutuando. */
function placeVideoCard(card: HTMLElement, onShorts: boolean): void {
  // Se o cartão de espera já flutuava (a coluna não chegou), o definitivo flutua no mesmo lugar.
  const wasFloating = Boolean(document.querySelector("#grm-video.grm-float"));
  currentVideoCard = card;
  const ok = mount(card, () => {
    const col = document.querySelector("ytd-watch-flexy #secondary-inner") ?? document.querySelector("ytd-watch-flexy #secondary");
    return col && (col as HTMLElement).offsetParent !== null ? { parent: col, before: col.firstChild } : null;
  }, !onShorts); // Em Shorts não há coluna: flutuar é o esperado, não uma falha.
  if (ok) return;
  const token = state.navToken;
  const float = () => {
    if (token !== state.navToken || card.isConnected || currentVideoCard !== card) return;
    card.classList.add("grm-float");
    document.body.append(card);
  };
  // A coluna da direita costuma chegar depois: remount() encaixa o cartão quando ela aparecer.
  if (onShorts || wasFloating) float();
  else setTimeout(float, COLUMN_WAIT_MS);
}

/** Cartão de espera: aparece na abertura com o espaço já reservado, para nada pular quando os números chegam. */
function videoSkeleton(onShorts: boolean) {
  const f = state.settings.features;
  const root = h("section", { id: "grm-video", class: `grm-vcard grm-loading${state.settings.panelCollapsed ? " grm-collapsed" : ""}` });
  root.setAttribute("aria-label", "Análise do vídeo no Garimpo");
  root.setAttribute("aria-busy", "true");
  const tile = (label: string, wide = false) =>
    h("div", { class: `grm-vstat${wide ? " grm-wide" : ""}` }, h("span", {}, label), skeleton(wide ? "6.5em" : "3em", "grm-skval"), h("small", {}, skeleton(wide ? "6em" : "4.2em", "grm-skline")));
  // As abas já aparecem (desligadas), para o cartão definitivo não empurrar a página.
  const tabs = h("div", { class: "grm-vtabs" }, ...["Ferramentas", "Dados", "Tags"].map((t) => h("button", { class: "grm-vtab", type: "button", disabled: true }, t)));
  const act = (name: IconName, label: string) => h("button", { class: "grm-vaction", type: "button", disabled: true }, icon(name, 16), h("span", {}, label));
  const showStats = f.videoAnalytics || (onShorts && f.shortsAnalytics);
  root.append(
    h("header", { class: "grm-vhead" }, logo(24), h("span", { class: "grm-vtitle" }, h("b", {}, "Garimpo")), skeleton("7.5em", "grm-skchip"), collapseButton(root)),
    h(
      "div",
      { class: "grm-vbody" },
      showStats || f.monetization ? h("div", { class: "grm-vstats" }, showStats ? tile("Outlier") : null, showStats ? tile("Views/h") : null, f.monetization ? tile("Ganhos (est.)", true) : null) : null,
      h("div", { class: "grm-vactions" }, f.swipeFile ? act("bookmark", "Salvar") : null, f.transcript ? act("text", "Transcrição") : null, f.similarVideos ? act("search", "Parecidos") : null),
      tabs,
    ),
  );
  return root;
}

export async function renderWatchPanel(videoId: string) {
  const token = state.navToken;
  // A página decide onde as peças ficam; o tipo do vídeo decide com o que ele se compara.
  const onShorts = location.pathname.startsWith("/shorts/");
  placeVideoCard(videoSkeleton(onShorts), onShorts);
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
  const blocked = Boolean(ch?.ok && ch.data.blocked);
  const card = ch?.ok ? ch.data.card : null;

  const views = info?.viewCount ?? look?.views ?? null;
  const published = info?.publishDate ?? look?.publishedAt ?? null;
  const hours = published ? Math.max(1, (Date.now() - new Date(published).getTime()) / 3_600_000) : null;
  const vph = look?.vph ?? (views !== null && hours ? views / hours : null);
  const isShort = onShorts || Boolean(look?.isShort);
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
  if (!onShorts) {
    const label = outlier !== null ? `${fmtX(outlier)}× o normal` : tracked ? "Na base" : blocked ? "Bloqueado" : "Fora da base";
    const ownerPill = pill(label, {
      brand: true,
      tone: outlier !== null && outlier >= 2 ? `ok ${tier}` : "muted",
      title: outlier !== null ? "Views deste vídeo ÷ normal (mediana) do canal" : blocked ? BLOCKED_NOTE : "Canal ainda não medido pelo Garimpo",
      ...(channelId ? { href: panelUrl(tracked ? `/#/canal/${channelId}` : `/#/comparar-canais?ids=${encodeURIComponent(channelId)}`) } : {}),
    });
    ownerPill.id = "grm-owner-pill";
    mount(ownerPill, () => {
      const owner = document.querySelector("ytd-watch-metadata #owner");
      return owner ? { parent: owner, before: null } : null;
    });
  }

  const malandro = title ? languageSearch(videoId, title) : null;
  // No vídeo comum fica ao lado de Inscrever-se (remount() encaixa se a área ainda não chegou); no Short, no cartão.
  if (malandro && !onShorts) mount(malandro, () => {
    const owner = document.querySelector("ytd-watch-metadata #owner");
    return owner ? { parent: owner } : null;
  });

  /* cartão da análise: três números, três ações e o resto em abas */
  const entering = replacingSkeleton("grm-video");
  const root = h("section", { id: "grm-video", class: `grm-vcard${state.settings.panelCollapsed ? " grm-collapsed" : ""}` });
  root.setAttribute("aria-label", "Análise do vídeo no Garimpo");
  const status = h(
    "span",
    { class: `grm-status ${tracked ? "ok" : blocked ? "off" : ""}${entering ? " grm-pop-in" : ""}`, title: tracked ? "O Garimpo já acompanha este canal" : blocked ? BLOCKED_NOTE : "Canal ainda não medido pelo Garimpo" },
    tracked ? "Canal na base" : blocked ? "Bloqueado" : "Fora da base",
  );
  const head = h(
    "header",
    { class: "grm-vhead" },
    logo(24),
    h("span", { class: "grm-vtitle" }, h("b", {}, "Garimpo")),
    status,
    channelId && h("a", { class: "grm-ibtn", href: panelUrl(tracked ? `/#/canal/${channelId}` : `/#/comparar-canais?ids=${encodeURIComponent(channelId)}`), target: "_blank", title: tracked ? "Abrir canal no Garimpo" : "Comparar canal no Garimpo" }, icon("external", 16)),
    collapseButton(root),
  );

  const earnings = f.monetization ? videoEarnings(videoId, views, isShort, ch?.ok ? ch.data : null) : null;
  // Cada número traz uma linha de contexto; ao substituir o cartão de espera, entra subindo até o valor.
  let order = 0;
  const tile = (label: string, value: string, hint: string, opts: { tone?: string; note?: Node | string | null; count?: Count | null } = {}) => {
    const b = h("b", {}, value);
    if (entering && opts.count) countUp(b, ...opts.count);
    const el = h("div", { class: `grm-vstat${opts.tone ? ` ${opts.tone}` : ""}${entering ? " grm-enter" : ""}`, title: hint }, h("span", {}, label), b, opts.note ? h("small", {}, opts.note) : null);
    if (entering) el.style.animationDelay = `${order++ * 60}ms`;
    return el;
  };
  const ratio = () => tile("Views ÷ insc.", vps !== null ? `${fmtX(vps)}×` : "—", "Views ÷ inscritos do canal", { note: subs !== null ? `${fmtC(subs)} inscritos` : null });
  // Sem o normal do canal não há outlier: mostra views ÷ inscritos, como nos selos das capas.
  const noNormal = outlier === null && vps !== null;
  const tiles = [
    ...(showStats
      ? [
          noNormal
            ? ratio()
            : tile("Outlier", outlier !== null ? `${fmtX(outlier)}×` : "—", outlier !== null ? "Views ÷ normal (mediana) do canal" : "Canal fora da base: sem o normal do canal", {
                tone: `${tier}${hot(outlier)}`,
                note: median ? `normal ${fmtC(median)}` : "sem o normal do canal",
                count: outlier !== null ? [outlier, (n) => `${fmtX(n)}×`] : null,
              }),
          tile("Views/h", fmtC(vph), paceLabel(look), { note: look?.vph != null ? "medidas" : "média desde a publicação", count: vph !== null ? [vph, fmtC] : null }),
        ]
      : []),
    ...(earnings ? [tile("Ganhos (est.)", earnings.value, earnings.hint, { tone: "grm-wide", note: earnings.ads })] : showStats && !noNormal ? [ratio()] : []),
  ];
  const stats = tiles.length ? h("div", { class: "grm-vstats" }, ...tiles) : null;

  const action = (iconName: IconName, label: string, opts: { href?: string; onclick?: () => void; disabled?: boolean; title?: string }, cls = "grm-vtool") =>
    opts.href
      ? h("a", { class: cls, href: opts.href, target: "_blank", title: opts.title ?? label }, icon(iconName, 16), h("span", {}, label))
      : h("button", { class: cls, type: "button", disabled: opts.disabled, title: opts.title ?? label, onclick: opts.onclick }, icon(iconName, 16), h("span", {}, label));

  /* salvar: o formulário só é montado (e só consulta o servidor) quando aberto */
  const saveBox = h("div", { class: "grm-vsave" });
  saveBox.hidden = true;
  const saveForm = () => [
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
    ...(channelId ? [lazyDetails("Salvar também o canal", () => libraryControl("channel", channelId, { title: card?.title || info?.author || look?.channelTitle || channelId, channelId }))] : []),
  ];
  const saveButton = f.swipeFile ? action("bookmark", "Salvar", {
    title: "Salvar nos Salvos do Garimpo",
    onclick: () => {
      if (!saveBox.childElementCount) saveBox.append(...saveForm());
      saveBox.hidden = !saveBox.hidden;
      saveButton!.setAttribute("aria-expanded", String(!saveBox.hidden));
    },
  }, "grm-vaction") : null;
  saveButton?.setAttribute("aria-expanded", "false");
  const mainActions = [
    saveButton,
    f.transcript ? action("text", "Transcrição", { disabled: !info?.tracks.length, title: info?.tracks.length ? "Ler e copiar a legenda" : "Vídeo sem legenda", onclick: () => info && void openTranscript(info) }, "grm-vaction") : null,
    title && f.similarVideos ? action("search", "Parecidos", { title: "Buscar vídeos parecidos no Garimpo", href: panelUrl(`/#/descoberta?aba=videos&q=${encodeURIComponent(Array.from(title).slice(0, 100).join(""))}`) }, "grm-vaction") : null,
  ].filter((el) => el !== null);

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
    action("image", "Capas parecidas", { href: panelUrl(`/#/thumbs?video=${encodeURIComponent(videoId)}`), title: "Ver miniaturas semelhantes no Garimpo" }),
    f.saveThumbnail && action("download", "Baixar miniatura", { href: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`, title: "Capa em tamanho real" }),
    f.copyTitle && action("copy", "Copiar título", { onclick: () => void copyText(title).then((ok) => toast(ok ? "Título copiado." : "Não deu para copiar.")) }),
    channelId && action("columns", "Comparar canal", { href: panelUrl(`/#/comparar-canais?ids=${encodeURIComponent(channelId)}`) }),
    commentButton && !onShorts && action("comment", "Comentários", {onclick:()=>openComments(f.commentFilter||f.communityActions?"filter":"analysis", commentsOptions)}),
    f.videoCardShot && action("image", "Imagem (PNG)", {title:"Baixar uma imagem com o título e os números",onclick:()=>saveCard(false)}),
    f.performanceShot && action("chart", "PNG sem nome", {title:"Baixar os números sem título nem canal",onclick:()=>saveCard(true)}),
  );

  const tagBox = h("div", { class: "grm-tags" });
  for (const t of tags.slice(0, 40)) tagBox.append(h("button", { class: "grm-chip", title: "Copiar", onclick: () => void copyText(t).then(() => toast(`Copiado: ${t}`)) }, t));

  /* "Mais" em três abas: clicar na aba aberta fecha */
  const panels: Record<MoreTab, HTMLElement | null> = {
    tools: h("div", { class: "grm-vpanel" }, tools, f.timelineTools ? timelineTools(videoId, onShorts) : null, f.sponsorship && !onShorts ? sponsorshipEvidence() : null),
    data: h(
      "div",
      { class: "grm-vpanel" },
      h(
        "div",
        { class: "grm-grid" },
        stat("Views", fmtN(views), info?.viewCount != null ? "Número que a página aberta informa" : "Visualizações da última coleta disponível"),
        stat("Normal do canal", fmtC(median), "Mediana de views dos vídeos recentes do canal"),
        stat("Inscritos", fmtC(subs)),
        stat("Views ÷ insc.", vps !== null ? `${fmtX(vps)}×` : "—", "Views ÷ inscritos do canal"),
        stat("Publicado", published ? new Date(published).toLocaleDateString("pt-BR") : "—"),
        stat("Áudio", look?.audioLanguage ?? "—", "Declarado pelo canal; não verificado por escuta"),
      ),
      h("div", { class: "grm-row" }, rarityTag(card?.rarity ?? look?.rarity ?? null), card?.nicheName ? h("span", { class: "grm-pill" }, card.nicheName) : null, h("span", { class: "grm-pill" }, faceLabel(card, ch?.ok ? ch.data.assessment : null))),
      h("p", { class: "grm-note" }, `${metricSource(look)}. ${info?.viewCount != null ? "Views atualizadas pela página aberta. " : ""}${paceLabel(look)}.`),
    ),
    tags: tags.length ? h("div", { class: "grm-vpanel" }, tagBox, h("button", { class: "grm-link", type: "button", onclick: () => void copyText(tags.join(", ")).then(() => toast("Tags copiadas.")) }, "Copiar todas")) : null,
  };
  const tabLabel: Record<MoreTab, string> = { tools: "Ferramentas", data: "Dados", tags: `Tags (${tags.length})` };
  const tabBar = h("div", { class: "grm-vtabs" });
  tabBar.setAttribute("role", "tablist");
  tabBar.setAttribute("aria-label", "Mais sobre o vídeo");
  const tabButtons: HTMLButtonElement[] = [];
  const showTab = (name: MoreTab | null, animate: boolean) => {
    moreTab = name;
    for (const b of tabButtons) {
      const on = b.dataset.tab === name;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on || (!name && b === tabButtons[0]) ? 0 : -1;
    }
    for (const [key, panel] of Object.entries(panels) as [MoreTab, HTMLElement | null][]) {
      if (!panel) continue;
      panel.hidden = key !== name;
      if (key === name && animate) {
        panel.classList.remove("grm-enter");
        void panel.offsetWidth;
        panel.classList.add("grm-enter");
      }
    }
  };
  for (const [key, panel] of Object.entries(panels) as [MoreTab, HTMLElement | null][]) {
    if (!panel) continue;
    panel.id = `grm-vpanel-${key}`;
    panel.setAttribute("role", "tabpanel");
    const b = h("button", { class: "grm-vtab", type: "button", onclick: () => showTab(moreTab === key ? null : key, true) }, tabLabel[key]);
    b.dataset.tab = key;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", panel.id);
    tabButtons.push(b);
    tabBar.append(b);
  }
  // Setas trocam de aba, como em qualquer lista de abas.
  tabBar.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = tabButtons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const next = tabButtons[(i + (e.key === "ArrowRight" ? 1 : tabButtons.length - 1)) % tabButtons.length]!;
    next.focus();
    showTab(next.dataset.tab as MoreTab, true);
  });
  showTab(moreTab && panels[moreTab] ? moreTab : null, false);

  const footer = state.serverDown
    ? serverDownNote()
    : blocked
      ? h("p", { class: "grm-note" }, BLOCKED_NOTE)
    : channelId && !tracked
      ? h("button", { class: "grm-btn grm-block", onclick: (e) => void measure(channelId, () => void renderWatchPanel(videoId), e.currentTarget as HTMLButtonElement) }, icon("pulse", 15), "Medir este canal (≈3 unidades)")
      : null;

  root.append(
    head,
    h(
      "div",
      { class: "grm-vbody" },
      state.quotaExhausted ? h("p", { class: "grm-note" }, "Cota do YouTube atingida. Exibindo os dados disponíveis; salvar referências continua funcionando.") : null,
      stats,
      mainActions.length ? h("div", { class: "grm-vactions" }, ...mainActions) : null,
      saveBox,
      onShorts ? malandro : null,
      footer,
      tabBar,
      ...Object.values(panels),
    ),
  );
  placeVideoCard(root, onShorts);
}

/** Seção recolhida que só monta o conteúdo quando alguém abre. */
function lazyDetails(label: string, build: () => Node) {
  const box = h("details", { class: "grm-secondary" }, h("summary", {}, label));
  box.addEventListener("toggle", () => { if (box.open && box.childElementCount === 1) box.append(build()); });
  return box;
}

const stat = (label: string, value: string, hint?: string) => h("div", { class: "grm-stat", title: hint }, h("span", {}, label), h("b", {}, value));

/* ------------------------------------------------------------ transcrição */

const sameTrack = (a: { languageCode: string; kind: string | null }, b: { languageCode: string; kind: string | null }) =>
  a.languageCode === b.languageCode && (a.kind ?? "") === (b.kind ?? "");

/** Legendas que o player já baixou (quando o CC foi ligado), a mais recente primeiro. */
async function capturedCues(videoId: string): Promise<(CapturedCaption & { cues: Cue[] })[]> {
  const captured = (await bridge<CapturedCaption[]>("captions", videoId)) ?? [];
  return captured.flatMap((c) => {
    try {
      const cues = parseTranscript(c.text);
      return cues.length ? [{ ...c, cues }] : [];
    } catch {
      return [];
    }
  });
}

/** A mesma URL que o player usa. O YouTube costuma devolver vazio fora do player. */
async function fetchTrack(track: CaptionTrack): Promise<Cue[]> {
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
  document.querySelector<HTMLDialogElement>("dialog.grm-transcript-modal")?.close();
  const tracks = [...info.tracks].sort((a, b) => Number(a.kind === "asr") - Number(b.kind === "asr"));
  let withTime = true;
  let cues: Cue[] = [];
  let revision = 0;
  let sending = false;
  // Linhas cinza no lugar do texto enquanto a legenda chega.
  const waiting = () => h("div", { class: "grm-transcript-wait" }, ...["92%", "78%", "86%", "64%", "81%"].map((w) => skeleton(w, "grm-skline")));
  const body = h("div", { class: "grm-transcript" }, waiting());
  body.setAttribute("aria-busy", "true");
  const select = h("select", { class: "grm-select", ariaLabel: "Legenda" });
  tracks.forEach((t, i) => select.append(h("option", { value: String(i) }, `${t.name}${t.kind === "asr" ? " (automática)" : ""}`)));
  const copy = h("button", { class: "grm-btn grm-primary", type: "button", disabled: true, onclick: () => {
    if (cues.length) void copyText(formatCues(cues, withTime)).then((ok) => toast(ok ? "Transcrição copiada." : "Não deu para copiar."));
  } }, "Copiar");
  const times = h("button", { class: "grm-btn", type: "button", disabled: true, onclick: () => ((withTime = !withTime), show()) }, "Tempos on/off");
  const save = h("button", { class: "grm-btn", type: "button", disabled: true, onclick: async () => {
    if (!cues.length || sending) return;
    sending = true;
    save.disabled = true;
    try {
      const res = await api("POST", "/api/ext/production/transcript", { videoId: info.videoId, text: formatCues(cues, withTime) });
      toast(res.ok ? "Legenda salva. Abra Transcrição no painel do Garimpo." : res.error);
    } finally { sending = false; save.disabled = !cues.length; }
  } }, "Salvar no Garimpo");
  const show = () => {
    copy.disabled = times.disabled = !cues.length;
    save.disabled = sending || !cues.length;
    const name = tracks[Number(select.value)]?.name;
    body.removeAttribute("aria-busy");
    body.classList.remove("grm-enter");
    void body.offsetWidth;
    body.classList.add("grm-enter");
    body.textContent = cues.length
      ? formatCues(cues, withTime)
      : `O YouTube só libera a legenda${name ? ` em ${name}` : ""} quando ela está ligada no player. Feche esta janela, ligue a legenda (CC)${tracks.length > 1 ? " no idioma que você quer" : ""}, espere aparecer uma fala e clique em Transcrição de novo.`;
  };
  const load = async (first = false) => {
    const current = ++revision;
    cues = [];
    copy.disabled = times.disabled = save.disabled = true;
    body.setAttribute("aria-busy", "true");
    body.replaceChildren(waiting());
    const captured = await capturedCues(info.videoId);
    if (current !== revision) return;
    // Na abertura, começa pela legenda que está ligada no player: é a que temos certeza de ler.
    if (first) {
      const index = captured[0] ? tracks.findIndex((t) => sameTrack(t, captured[0]!)) : -1;
      if (index >= 0) select.value = String(index);
    }
    const track = tracks[Number(select.value)]!;
    const next = captured.find((c) => sameTrack(c, track))?.cues ?? (await fetchTrack(track));
    if (current !== revision) return;
    cues = next;
    show();
  };
  select.addEventListener("change", () => void load());
  const modal = h(
    "dialog",
    { class: "grm-modal grm-transcript-modal", ariaLabel: "Transcrição do vídeo" },
    h(
      "div",
      { class: "grm-dialog" },
      h("header", { class: "grm-dhead" }, logo(24), h("span", { class: "grm-vtitle" }, h("b", {}, "Transcrição"), h("small", {}, info.title)), h("button", { class: "grm-ibtn", type: "button", ariaLabel: "Fechar", onclick: () => modal.close() }, icon("x", 18))),
      h("div", { class: "grm-actions grm-dbar" }, select, times, copy, save),
      body,
    ),
  );
  openModal(modal);
  await load(true);
}

/* ------------------------------------------------------------ página do canal */

/** Botões ao lado de Inscrever-se. Com o cartão rápido na tela, o que ele já mostra não se repete aqui. */
function channelActions(channelId: string, card: ChannelCard | null, folders: ExtChannelResponse["folders"], title: string, quick: boolean, blocked = false) {
  const f = state.settings.features;
  const wrap = h("div", { id: "grm-ch-actions", class: "grm-ch-actions" });
  if (quick) {
    // Números, medição e bloqueio aparecem no cartão logo abaixo.
  } else if (card) {
    const x = card.maxOutlier30d;
    wrap.append(
      pill(x !== null ? `Pico ${fmtX(x)}× em 30 d` : "Na base", {
        brand: true,
        tone: x !== null && x >= 5 ? `ok ${tierOf(x)}` : "muted",
        href: panelUrl(`/#/canal/${channelId}`),
        title: "Maior outlier dos últimos 30 dias (views ÷ normal do canal)",
      }),
    );
  } else if (blocked) {
    wrap.append(pill("Bloqueado", { brand: true, tone: "muted", href: panelUrl("/#/bloqueados"), title: BLOCKED_NOTE }));
  } else {
    wrap.append(pill("Medir canal", { brand: true, tone: "primary", title: "Coleta completa do canal (≈3 unidades de cota)", onclick: (e) => void measure(channelId, () => void renderChannelPanel(), e.currentTarget as HTMLButtonElement) }));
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
      !quick && f.channelAnalyzer && card && menuItem("chart", "Abrir análise no Garimpo", { href: panelUrl(`/#/canal/${channelId}`) }),
      !quick && f.similarChannels && menuItem("users", "Canais semelhantes", { onclick: () => openSimilarChannels(channelId, title, toolsBtn) }),
      menuItem("columns", "Comparar canal", { href: panelUrl(`/#/comparar-canais?ids=${encodeURIComponent(channelId)}`) }),
      menuItem("target", "Visão do nicho", { href: panelUrl(card?.nicheId ? `/#/nicho/canais/longo?niche=${card.nicheId}` : "/#/nicho") }),
      folders.length ? h("div", { class: "grm-msection" }, h("div", { class: "grm-label" }, "Pastas"), folderBox) : null,
      saveBox,
    );
    popover(toolsBtn, menu);
  });
  wrap.append(toolsBtn);
  return wrap;
}

function similarButton(channelId: string, title: string) {
  if (!state.settings.features.similarChannels) return null;
  return h("button", { class: "grm-btn", type: "button", onclick: (event) => openSimilarChannels(channelId, title, event.currentTarget as HTMLButtonElement) }, icon("users", 15), "Canais semelhantes");
}

/** "coletado hoje", "coletado ontem", "coletado há 5 dias". */
export function collectedAgo(iso: string | null, now = new Date()): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "sem data de coleta";
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  return days <= 0 ? "coletado hoje" : days === 1 ? "coletado ontem" : `coletado há ${days} dias`;
}

/** Cartão de espera da análise rápida: mesma altura do definitivo, para a página não pular. */
function quickSkeleton() {
  const root = h("section", { id: "grm-quick", class: `grm-quick grm-loading${state.settings.panelCollapsed ? " grm-collapsed" : ""}` });
  root.setAttribute("aria-label", "Análise rápida do canal no Garimpo");
  root.setAttribute("aria-busy", "true");
  const box = (label: string, period: string) =>
    h("div", { class: "grm-metric" }, h("div", { class: "grm-metric-top" }, h("span", {}, label), h("small", {}, period)), h("div", { class: "grm-metric-val" }, skeleton("5.5em", "grm-skval")));
  root.append(
    h("header", { class: "grm-qhead" }, logo(22), h("b", {}, "Análise rápida do canal"), skeleton("10em", "grm-skchip"), h("span", { class: "grm-spacer" }), collapseButton(root)),
    h("div", { class: "grm-qgrid" }, box("Views ganhas", "7 dias"), box("Inscritos", "30 dias"), box("Normal por vídeo", "longos"), box("Maior outlier", "30 dias"), box("Postagens", "30 dias")),
  );
  if (state.settings.features.monetization) root.append(h("div", { class: "grm-earn" }, h("div", { class: "grm-earn-row" }, skeleton("11em", "grm-skchip"), skeleton("8em", "grm-skval"))));
  root.append(h("footer", { class: "grm-qfoot" }, skeleton("4.5em", "grm-skchip"), skeleton("5.5em", "grm-skchip"), skeleton("8em", "grm-skchip")));
  return root;
}

/** Cartão "Análise rápida do canal" abaixo do cabeçalho. */
function quickCard(channelId: string, title: string, card: ChannelCard, assessment: ExtChannelResponse["assessment"], earnings?: ExtChannelResponse["earnings"]) {
  const entering = replacingSkeleton("grm-quick");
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
      logo(22),
      h("b", {}, "Análise rápida do canal"),
      h(
        "span",
        { class: `grm-status ok${entering ? " grm-pop-in" : ""}`, title: `Coleta: ${card.lastRefreshedAt ? new Date(card.lastRefreshedAt).toLocaleString("pt-BR") : "data indisponível"}` },
        `Na base · ${collectedAgo(card.lastRefreshedAt)}`,
      ),
      h("span", { class: "grm-spacer" }),
      similarButton(channelId, title),
      h("a", { class: "grm-btn", href: panelUrl(`/#/canal/${channelId}`), target: "_blank" }, "Relatório completo", icon("external", 14)),
      collapseButton(root),
    ),
    h(
      "div",
      { class: "grm-qgrid" },
      metric("Views ganhas", card.viewsGrowth7d === null ? "—" : `${card.viewsGrowth7d >= 0 ? "+" : ""}${fmtN(card.viewsGrowth7d)}`, {
        period: "7 dias",
        delta: viewsDelta,
        hint: "Variação comparada à média semanal dos últimos 30 dias",
        count: entering && card.viewsGrowth7d !== null && card.viewsGrowth7d > 0 ? [card.viewsGrowth7d, (n) => `+${fmtN(Math.round(n))}`] : null,
      }),
      metric("Inscritos", card.subsHidden ? "ocultos" : fmtC(card.subs), { period: "30 dias", delta: subsDelta, hint: "Variação de inscritos nos últimos 30 dias" }),
      metric("Normal por vídeo", fmtC(card.medianViewsLong), { period: "longos", hint: "Mediana de views dos vídeos longos recentes", sub: card.medianViewsShort != null ? `Shorts: ${fmtC(card.medianViewsShort)}` : undefined }),
      metric("Maior outlier", x === null ? "—" : `${fmtX(x)}×`, { period: "30 dias", tone: `${tierOf(x)}${hot(x)}`, hint: "Views do melhor vídeo ÷ normal do canal", count: entering && x !== null ? [x, (n) => `${fmtX(n)}×`] : null }),
      metric("Postagens", card.uploadsLast30d === null ? "—" : `${card.uploadsLast30d} vídeos`, { period: "30 dias", sub: card.ageDays === null ? undefined : `canal com ${Math.round(card.ageDays)} dias`, hint: card.ageSource === "first_video" ? "Idade contada desde o 1º vídeo" : "Idade contada desde a criação do canal" }),
    ),
    h(
      "footer",
      { class: "grm-qfoot" },
      rarityTag(card.rarity),
      card.nicheName ? h("span", { class: "grm-pill" }, card.nicheName) : null,
      card.subniche ? h("span", { class: "grm-pill" }, card.subniche) : null,
      h("span", { class: "grm-pill" }, faceLabel(card, assessment)),
    ),
  );
  if (entering) root.querySelectorAll<HTMLElement>(".grm-metric").forEach((m, i) => {
    m.classList.add("grm-enter");
    m.style.animationDelay = `${i * 50}ms`;
  });
  if (state.settings.features.monetization) root.querySelector(".grm-qgrid")?.after(earningsBlock(channelId, earnings));
  return root;
}

/** Cartão para canal fora da base ou sem identificação. */
function quickEmpty(message: string, ...actions: (Node | null | false)[]) {
  const root = h("section", { id: "grm-quick", class: "grm-quick" });
  root.append(
    h("header", { class: "grm-qhead" }, logo(22), h("b", {}, "Análise rápida do canal")),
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

export async function renderChannelPanel() {
  const token = state.navToken;
  const ref = channelRefFromUrl(location.href);
  const fromPage = await bridge<PageChannel>("channel");
  if (token !== state.navToken) return;
  // O dado da página pode ser do canal anterior logo após a navegação: confere com a URL.
  const pageMatches = fromPage && (!ref || ("id" in ref ? ref.id === fromPage.id : fromPage.vanityUrl?.toLowerCase().endsWith(ref.handle.toLowerCase())));
  const query = pageMatches ? `id=${fromPage.id}` : ref ? ("id" in ref ? `id=${ref.id}` : `handle=${encodeURIComponent(ref.handle)}`) : null;
  if (!query) return;
  const pending = api<ExtChannelResponse>("GET", `/api/ext/channel?${query}`);
  const header = await waitFor("yt-page-header-renderer yt-flexible-actions-view-model, ytd-tabbed-page-header", token);
  if (token !== state.navToken) return;
  const f = state.settings.features;
  const showQuick = f.channelAnalytics || f.quickChannel;
  // O cabeçalho chegou antes da resposta: reserva o espaço do cartão com blocos cinza.
  if (showQuick && header) mountQuick(quickSkeleton());
  const res = await pending;
  if (token !== state.navToken) return;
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
  const actions = channelActions(channelId, tracked ? card : null, folders, title, showQuick, res.data.blocked);
  mount(actions, () => {
    const row = document.querySelector("yt-page-header-renderer yt-flexible-actions-view-model");
    return row ? { parent: row, before: null } : null;
  });

  if (res.data.blocked) {
    if (showQuick) mountQuick(quickEmpty(BLOCKED_NOTE, h("a", { class: "grm-btn", href: panelUrl("/#/bloqueados"), target: "_blank" }, "Abrir Canais bloqueados")));
    return;
  }
  if (!tracked || !card) {
    const btn = h("button", { class: "grm-btn grm-primary", onclick: () => void measure(channelId, () => void renderChannelPanel(), btn) }, icon("pulse", 15), "Medir este canal (≈3 unidades)");
    if (showQuick) mountQuick(quickEmpty("Canal fora da sua base. Meça para ver views ganhas, inscritos, normal por vídeo e outliers — ou salve como referência sem gastar cota.", btn, similarButton(channelId, title)));
    if (state.settings.autoMeasure) btn.click();
    return;
  }
  if (showQuick) mountQuick(quickCard(channelId, title, card, res.data.assessment, res.data.earnings));
}
