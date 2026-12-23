import { fmtC, fmtX, isSmallHit, outlierTier, parseCount, summarize, toCsv, type SummaryItem } from "../shared/parse";
import { saveFeatures } from "../shared/sync";
import { cardAgeFromDom, cardViewsFromDom, findCards, searchSummaryHost, setHideShorts, type FoundCard } from "./dom";
import { state } from "./state";
import { busyButton, h, openModal, skeleton } from "./ui";
import { retryLookups } from "./lookups";
import {audioCode,metricSource} from "../shared/evidence";
import {libraryControl} from "./library";
import { icon as svgIcon, logo, type IconName } from "./icons";
import { onOpenFilters, renderFilterButton } from "./launcher";

export interface Row extends SummaryItem {
  id: string;
  /** Posição na página (ordem "YouTube"). */
  order: number;
  title: string;
  channel: string;
  isShort: boolean;
  durationSec: number | null;
  vph: number | null;
  tracked: boolean;
  audioLanguage?:string|null;
  channelId?:string|null;
}

/** Vídeos da página com o que se sabe deles (servidor ou, sem ele, o texto do cartão). */
export function pageRows(cards: FoundCard[], now = new Date()): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const c of cards) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const v = state.data.get(c.id);
    const views = v?.views ?? cardViewsFromDom(c.card);
    const published = v?.publishedAt ?? cardAgeFromDom(c.card, now)?.toISOString() ?? null;
    const hours = published ? Math.max(1, (now.getTime() - new Date(published).getTime()) / 3_600_000) : null;
    rows.push({
      id: c.id,
      order: rows.length,
      title: v?.title ?? c.anchor.getAttribute("title") ?? c.card.querySelector("#video-title, #video-title-link, h3")?.textContent?.trim() ?? c.id,
      channel: v?.channelTitle ?? "",
      isShort: v?.isShort ?? c.isShort,
      durationSec: v?.durationSec ?? null,
      views,
      publishedAt: published,
      subs: v?.subs ?? null,
      outlier: v?.outlier ?? null,
      viewsPerSub: v?.viewsPerSub ?? null,
      vph: v?.vph ?? v?.vphLifetime ?? (views !== null && hours ? Math.round((views / hours) * 10) / 10 : null),
      tracked: v?.tracked ?? false,
      audioLanguage: v?.audioLanguage ?? null,
      channelId: v?.channelId ?? null,
    });
  }
  return rows;
}

/** Avisa que os números do Garimpo não chegaram e deixa tentar na hora. */
function offlineNote() {
  return h("span", { class: "grm-offline" }, `Só dados da página: ${state.lookupError}`, h("button", { class: "grm-link", type: "button", onclick: retryLookups }, "Tentar agora"));
}

/* ------------------------------------------------------------ resumo da busca */

export function renderSearchSummary() {
  const host = searchSummaryHost();
  if (!host || !state.settings.searchSummary) {
    document.getElementById("grm-summary")?.remove();
    return;
  }
  const rows = pageRows(findCards(host));
  const s = summarize(rows, new Date());
  let strip = document.getElementById("grm-summary");
  if (!strip) {
    strip = h("div", { id: "grm-summary" });
    host.prepend(strip);
  } else if (strip.parentElement !== host) host.prepend(strip);
  const best =
    s.maxOutlier !== null ? `maior outlier ${fmtX(s.maxOutlier)}×` : s.maxViewsPerSub !== null ? `maior views÷insc. ${fmtX(s.maxViewsPerSub)}×` : null;
  const stamp=JSON.stringify([s,state.quotaExhausted,state.lookupError]);
  if(strip.dataset.stamp===stamp)return;
  strip.dataset.stamp=stamp;
  strip.replaceChildren(
    h("b", { class: "grm-sum-brand" }, logo(18), "Garimpo"),
    h("span", {}, `${s.count} vídeos`),
    h("span", {}, `média ${fmtC(s.mean)}`),
    h("span", {}, `mediana ${fmtC(s.median)}`),
    h("span", {}, `${s.last30d} nos últimos 30 dias`),
    h("span", { title: "Vídeos com 100 mil+ views em canais de até 50 mil inscritos" }, `${s.smallHits} canais pequenos com 100 mil+`),
    ...(best ? [h("span", { class: "grm-hot" }, best)] : []),
    ...(state.quotaExhausted?[h("span",{},"Cota YouTube atingida · dados disponíveis")]:[]),
    ...(state.lookupError?[offlineNote()]:[]),
  );
}

/* ------------------------------------------------------------ filtros: estado e regras */

export type SortKey = "youtube" | "recent" | "subs" | "views" | "vph" | "outlier";
export type Published = "all" | "1h" | "24h" | "7d" | "30d" | "60d" | "90d" | "365d";

export interface FilterState {
  query: string;
  sort: SortKey;
  onlySmallHits: boolean;
  subsMin: number;
  subsMax: number;
  viewsMin: number;
  viewsMax: number;
  published: Published;
  format:"all"|"long"|"shorts";
  audioLanguage:string;
  includeUnknownAudio:boolean;
}

export const SUBS_TOP = 5_000_000;
export const VIEWS_TOP = 20_000_000;
export const DEFAULT_FILTERS: Readonly<FilterState> = Object.freeze({
  query: "",
  sort: "outlier",
  onlySmallHits: false,
  subsMin: 0,
  subsMax: Infinity,
  viewsMin: 0,
  viewsMax: Infinity,
  published: "all",
  format:"all",
  audioLanguage:"",
  includeUnknownAudio:false,
});
const PUBLISHED_HOURS: Record<Published, number> = { all: Infinity, "1h": 1, "24h": 24, "7d": 168, "30d": 720, "60d":1440,"90d":2160, "365d": 8760 };

const f: FilterState = { ...DEFAULT_FILTERS };

/** Aplica filtros e ordenação (puro: testável). */
export function applyFilters(rows: Row[], s: FilterState, hideShorts: boolean, now = new Date()): Row[] {
  const maxAge = PUBLISHED_HOURS[s.published] * 3_600_000;
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const words = normalize(s.query).trim().split(/\s+/).filter(Boolean);
  const out = rows.filter((r) => {
    if (words.length && !words.every((word) => normalize(`${r.title} ${r.channel}`).includes(word))) return false;
    if (hideShorts && s.format!=="shorts" && r.isShort) return false;
    if(s.format==="shorts"&&!r.isShort)return false;
    if(s.format==="long"&&(r.isShort||r.durationSec===null))return false;
    const language=audioCode(s.audioLanguage),actual=audioCode(r.audioLanguage);
    if(language&&(actual?actual!==language:!s.includeUnknownAudio))return false;
    if (s.onlySmallHits && !isSmallHit(r)) return false;
    // Sem o número, o vídeo só sai quando o filtro exige um mínimo.
    if (r.subs === null ? s.subsMin > 0 : r.subs < s.subsMin || r.subs > s.subsMax) return false;
    if (r.views === null ? s.viewsMin > 0 : r.views < s.viewsMin || r.views > s.viewsMax) return false;
    if (maxAge !== Infinity && (!r.publishedAt || now.getTime() - new Date(r.publishedAt).getTime() > maxAge)) return false;
    return true;
  });
  const key: Record<SortKey, (r: Row) => number> = {
    youtube: (r) => -r.order,
    recent: (r) => (r.publishedAt ? new Date(r.publishedAt).getTime() : -Infinity),
    subs: (r) => r.subs ?? -1,
    views: (r) => r.views ?? -1,
    vph: (r) => r.vph ?? -1,
    // Sem outlier (canal fora da base), views ÷ inscritos entra depois de todos os outliers.
    outlier: (r) => (r.outlier !== null ? 1e6 + r.outlier : (r.viewsPerSub ?? -1)),
  };
  return [...out].sort((a, b) => key[s.sort](b) - key[s.sort](a));
}

/** Escala logarítmica do controle deslizante: 0…1000 ↔ 0…teto (1000 = sem limite). */
export function sliderToValue(pos: number, top: number): number {
  if (pos <= 0) return 0;
  if (pos >= 1000) return Infinity;
  const raw = 10 ** ((pos / 1000) * Math.log10(top));
  const mag = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  return Math.round(raw / mag) * mag;
}

export function valueToSlider(value: number, top: number): number {
  if (value <= 0) return 0;
  if (!Number.isFinite(value) || value >= top) return 1000;
  return Math.round((Math.log10(Math.max(1, value)) / Math.log10(top)) * 1000);
}

/* ------------------------------------------------------------ janela de filtros */

/** Cartões já montados: reaproveitar mantém aberto (e com o texto digitado) o "Salvar referência". */
const cards = new Map<string, { stamp: string; node: HTMLElement }>();

function cardFor(r: Row): HTMLElement {
  // A posição na página muda ao carregar mais vídeos e não aparece no cartão.
  const stamp = JSON.stringify([{ ...r, order: 0 }, state.data.get(r.id)?.collectedAt, waitingFor(r.id)]);
  const known = cards.get(r.id);
  if (known && (known.stamp === stamp || saving(known.node))) return known.node;
  const node = card(r);
  // Cartão novo na janela já aberta (ex.: "Carregar mais"): entra com animação, um depois do outro.
  if (!known && cards.size) {
    node.classList.add("grm-enter");
    node.style.animationDelay = `${Math.min(entering++, 12) * 40}ms`;
  }
  cards.set(r.id, { stamp, node });
  return node;
}

/** Quantos cartões novos já entraram nesta rodada (para escalonar a animação). */
let entering = 0;

const saving = (node: Element) => Boolean(node.querySelector(".grm-card-save")?.childElementCount);

/** Quem está salvando uma referência não perde o cartão se o YouTube refizer a lista ou o filtro mudar. */
export function keepOpenCards(parent: Element, nodes: HTMLElement[]): HTMLElement[] {
  const out = [...nodes];
  [...parent.children].forEach((child, i) => {
    if (child instanceof HTMLElement && saving(child) && !out.includes(child)) out.splice(Math.min(i, out.length), 0, child);
  });
  return out;
}

/** Deixa em `parent` só estes nós, nesta ordem, sem tirar do lugar os que já estão certos. */
export function syncChildren(parent: Element, nodes: Node[]) {
  const focused = document.activeElement;
  const keep = new Set(nodes);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  nodes.forEach((node, i) => {
    if (parent.childNodes[i] !== node) parent.insertBefore(node, parent.childNodes[i] ?? null);
  });
  if (focused instanceof HTMLElement && focused !== document.activeElement && parent.contains(focused)) focused.focus({ preventScroll: true });
}

export function closeFilters() {
  const modal = document.getElementById("grm-filters") as HTMLDialogElement | null;
  if (modal?.open) modal.close();
  modal?.remove();
  cards.clear();
}

const clock = (s: number) => {
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
};

function agoShort(iso: string): string {
  const hrs = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (hrs < 1) return "agora";
  if (hrs < 24) return `há ${Math.round(hrs)} h`;
  const d = Math.round(hrs / 24);
  if (d < 30) return `há ${d} d`;
  if (d < 365) return `há ${Math.round(d / 30)} m`;
  return `há ${Math.round(d / 365)} a`;
}

/** O Garimpo ainda está respondendo por este vídeo (sem conexão, não espera). */
const waitingFor = (id: string) => !state.data.has(id) && !state.lookupError && (state.pending.has(id) || state.inflight.has(id));

function card(r: Row) {
  const badge =
    r.outlier !== null
      ? h("span", { class: `grm-ox ${outlierTier(r.outlier)}`, title: "Quantas vezes passou do normal do canal" }, `${fmtX(r.outlier)}×`)
      : r.viewsPerSub !== null
        ? h("span", { class: "grm-ox vps", title: "Views ÷ inscritos (canal fora da sua base)" }, `${fmtX(r.viewsPerSub)}× insc.`)
        : waitingFor(r.id)
          ? skeleton("3.2em", "grm-ox")
          : null;
  const thumb = h("img", { class: "grm-cthumb" });
  thumb.src = `https://i.ytimg.com/vi/${r.id}/mqdefault.jpg`;
  thumb.alt = "";
  thumb.loading = "lazy";
  const details=h("div",{class:"grm-card-save"});
  const save=h("button",{class:"grm-btn",onclick:()=>{
    if(details.childElementCount){details.replaceChildren();save.textContent="Salvar referência";return;}
    const video=state.data.get(r.id);
    details.append(libraryControl("video",r.id,{title:r.title.slice(0,500),views:r.views,durationSec:r.durationSec,publishedAt:r.publishedAt,thumbUrl:`https://i.ytimg.com/vi/${r.id}/hqdefault.jpg`,outlier:r.outlier,vph:video?.vph??null,vphLifetime:video?.vphLifetime??null,...(r.channelId?{channelId:r.channelId}:{}),...(r.channel?{channelTitle:r.channel}:{}),...(video?.collectedAt?{metricsCollectedAt:video.collectedAt}:{})}));save.textContent="Fechar salvamento";
  }},"Salvar referência");
  return h("article",{class:"grm-card"},h(
    "a",
    {class:"grm-card-link",href:`/watch?v=${r.id}`,title:r.title},
    h("div", { class: "grm-cimg" }, thumb, r.isShort ? h("span", { class: "grm-cshort" }, "Short") : null, r.durationSec ? h("span", { class: "grm-cdur" }, clock(r.durationSec)) : null),
    h("b", { class: "grm-ctitle" }, r.title),
    h("span", { class: "grm-cmeta" }, [r.channel, r.subs !== null ? `${fmtC(r.subs)} inscritos` : null].filter(Boolean).join(" · ") || " "),
    h("span", { class: "grm-cmeta" }, [r.views !== null ? `${fmtC(r.views)} views` : null, r.publishedAt ? agoShort(r.publishedAt) : null].filter(Boolean).join(" · ") || " "),
    h("span", { class: "grm-cnums" }, badge, r.vph !== null ? h("span", {}, `${fmtC(r.vph)} views/h${state.data.get(r.id)?.vph==null?" médias":" medidas"}`) : null),
    h("span",{class:"grm-cmeta"},metricSource(state.data.get(r.id))),
  ),h("div",{class:"grm-actions"},save),details);
}

let lastShown: Row[] = [];

export function renderFilters() {
  const modal = document.getElementById("grm-filters");
  if (!modal) return;
  const all = pageRows(findCards(document));
  lastShown = applyFilters(all, f, state.settings.hideShorts);
  entering = 0;
  const count=modal.querySelector(".grm-fcount")!,countText=`${lastShown.length} de ${all.length} vídeos`;
  // O número salta quando muda depois de aberto (mais vídeos ou filtro novo).
  if(count.textContent!==countText)count.replaceChildren(h("b", { class: count.textContent ? "grm-pop-in" : "" }, String(lastShown.length)), ` de ${all.length} vídeos`);
  const grid=modal.querySelector<HTMLElement>(".grm-fgrid")!,stamp=JSON.stringify(lastShown);
  if(grid.dataset.stamp!==stamp){grid.dataset.stamp=stamp;
    const shown = keepOpenCards(grid, lastShown.map(cardFor));
    syncChildren(grid, shown.length ? shown : [h("p", { class: "grm-note grm-fempty" }, "Nenhum vídeo com esses filtros. Afrouxe os filtros ou carregue mais vídeos.")]);
  }
  const warn = modal.querySelector<HTMLElement>(".grm-fwarn")!;
  if (warn.dataset.error !== (state.lookupError ?? "")) {
    warn.dataset.error = state.lookupError ?? "";
    warn.replaceChildren(...(state.lookupError ? [offlineNote()] : []));
  }
  modal.querySelectorAll<HTMLElement>("[data-sort]").forEach((b) => b.classList.toggle("on", b.dataset.sort === f.sort));
  modal.querySelectorAll<HTMLElement>("[data-pub]").forEach((b) => b.classList.toggle("on", b.dataset.pub === f.published));
  modal.querySelector("[data-short='small']")?.classList.toggle("on", f.onlySmallHits);
  modal.querySelector("[data-short='fast']")?.classList.toggle("on", f.sort === "vph" && f.published === "7d");
  modal.querySelector("[data-short='week']")?.classList.toggle("on", f.sort !== "vph" && f.published === "7d");
  modal.querySelector("[data-short='top']")?.classList.toggle("on", f.sort === "views" && f.published === "all");
}

/** Faixa com dois controles deslizantes (mínimo e máximo, escala log) e caixas de texto. */
function rangeControl(label: string, icon: IconName, top: number, get: () => [number, number], set: (min: number, max: number) => void) {
  const minBox = h("input", { class: "grm-fnum", ariaLabel: `${label} mínimo` });
  const maxBox = h("input", { class: "grm-fnum", ariaLabel: `${label} máximo` });
  const lo = h("input", { type: "range", ariaLabel: `${label}: mínimo` });
  const hi = h("input", { type: "range", ariaLabel: `${label}: máximo` });
  const fill = h("div", { class: "grm-rfill" });
  for (const r of [lo, hi]) {
    r.min = "0";
    r.max = "1000";
  }
  const topLabel = `${fmtC(top)}+`;
  const sync = () => {
    const [min, max] = get();
    lo.value = String(valueToSlider(min, top));
    hi.value = String(valueToSlider(max, top));
    minBox.value = min === 0 ? "0" : fmtC(min);
    maxBox.value = Number.isFinite(max) ? fmtC(max) : topLabel;
    fill.style.left = `${Number(lo.value) / 10}%`;
    fill.style.right = `${100 - Number(hi.value) / 10}%`;
  };
  const fromSliders = () => {
    let a = Number(lo.value);
    let b = Number(hi.value);
    if (a > b) [a, b] = [b, a];
    set(sliderToValue(a, top), sliderToValue(b, top));
    sync();
    renderFilters();
  };
  lo.addEventListener("input", fromSliders);
  hi.addEventListener("input", fromSliders);
  const fromBoxes = () => {
    const min = parseCount(minBox.value) ?? 0;
    const maxText = maxBox.value.trim();
    const max = maxText === "" || maxText.endsWith("+") ? Infinity : (parseCount(maxText) ?? Infinity);
    set(Math.min(min, max), Math.max(min, max));
    sync();
    renderFilters();
  };
  minBox.addEventListener("change", fromBoxes);
  maxBox.addEventListener("change", fromBoxes);
  sync();
  return {
    el: h(
      "div",
      { class: "grm-fblock" },
      h("div", { class: "grm-frow" }, h("span", { class: "grm-ficon" }, svgIcon(icon, 16)), h("span", { class: "grm-flabel" }, label), minBox, h("span", { class: "grm-fdash" }, "–"), maxBox),
      h("div", { class: "grm-range" }, fill, lo, hi),
    ),
    sync,
  };
}

function download() {
  const csv = toCsv(
    ["posicao", "titulo", "canal", "inscritos", "views", "views_hora", "outlier", "views_por_inscrito", "publicado", "short", "link"],
    lastShown.map((r, i) => [
      i + 1,
      r.title,
      r.channel,
      r.subs,
      r.views,
      r.vph,
      r.outlier,
      r.viewsPerSub,
      r.publishedAt ? r.publishedAt.slice(0, 10) : null,
      r.isShort ? "sim" : "não",
      `https://www.youtube.com/watch?v=${r.id}`,
    ]),
  );
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = h("a", { href: url });
  a.download = `garimpo-videos-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Rola a página do YouTube por baixo da janela para ele carregar mais vídeos. */
async function loadMore(btn: HTMLButtonElement) {
  if (btn.disabled) return;
  // Barra fina correndo no topo da janela e botão ocupado, sem aviso que some.
  const bar = document.querySelector("#grm-filters .grm-progress");
  const work = busyButton(btn, "Carregando…");
  bar?.classList.add("on");
  const before = window.scrollY;
  try {
    for (let i = 0; i < 3; i++) {
      window.scrollTo({ top: document.documentElement.scrollHeight });
      await new Promise((r) => setTimeout(r, 900));
    }
  } finally {
    window.scrollTo({ top: before });
    bar?.classList.remove("on");
    work.done();
    renderFilters();
  }
}

export function openFilters() {
  closeFilters();
  const query = h("input", { type: "search", class: "grm-search", ariaLabel: "Buscar por título ou canal" });
  query.placeholder = "Buscar por título ou canal";
  query.value = f.query;
  query.addEventListener("input", () => {
    f.query = query.value;
    renderFilters();
  });
  const subs = rangeControl("Inscritos", "users", SUBS_TOP, () => [f.subsMin, f.subsMax], (a, b) => ((f.subsMin = a), (f.subsMax = b)));
  const views = rangeControl("Views", "eye", VIEWS_TOP, () => [f.viewsMin, f.viewsMax], (a, b) => ((f.viewsMin = a), (f.viewsMax = b)));

  const shortcut = (key: string, icon: IconName, label: string, apply: () => void) => {
    const b = h(
      "button",
      {
        class: "grm-fshort",
        onclick: () => {
          apply();
          subs.sync();
          views.sync();
          renderFilters();
        },
      },
      h("span", { class: "grm-ficon" }, svgIcon(icon, 16)),
      label,
    );
    b.dataset.short = key;
    return b;
  };
  const shortcuts = [
    shortcut("small", "trend", "Canal pequeno que estourou", () => {
      f.onlySmallHits = !f.onlySmallHits;
      if (f.onlySmallHits) f.sort = "outlier";
    }),
    shortcut("fast", "pulse", "Rápidos agora", () => {
      f.sort = "vph";
      f.published = "7d";
    }),
    shortcut("week", "clock", "Desta semana", () => {
      f.published = "7d";
      if (f.sort === "vph") f.sort = "outlier";
    }),
    shortcut("top", "eye", "Os mais vistos", () => {
      f.sort = "views";
      f.published = "all";
    }),
  ];

  const pubButtons = (
    [
      ["all", "Tudo"],
      ["1h", "1 hora"],
      ["24h", "Hoje"],
      ["7d", "7 dias"],
      ["30d", "30 dias"],
      ["60d", "60 dias"],
      ["90d", "90 dias"],
      ["365d", "1 ano"],
    ] as const
  ).map(([v, label]) => {
    const b = h("button", { class: "grm-fchip", onclick: () => ((f.published = v), renderFilters()) }, label);
    b.dataset.pub = v;
    return b;
  });

  const shortsToggle = h("input", { type: "checkbox", ariaLabel: "Esconder Shorts" });
  shortsToggle.checked = state.settings.hideShorts;
  shortsToggle.addEventListener("change", () => {
    state.settings.hideShorts = shortsToggle.checked;
    setHideShorts(shortsToggle.checked);
    void saveFeatures({ hideShorts: shortsToggle.checked });
    renderFilters();
  });

  const sortButtons = (
    [
      ["youtube", "YouTube"],
      ["recent", "Mais novos"],
      ["subs", "Inscritos"],
      ["views", "Views"],
      ["vph", "Views/h"],
      ["outlier", "Outlier"],
    ] as const
  ).map(([v, label]) => {
    const b = h("button", { class: "grm-fsort", onclick: () => ((f.sort = v), renderFilters()) }, label);
    b.dataset.sort = v;
    return b;
  });

  const format=h("select",{class:"grm-select",ariaLabel:"Formato do vídeo"},...[['all','Todos os formatos'],['long','Vídeos longos'],['shorts','Só Shorts']].map(([value,label])=>h("option",{value},label)));
  format.value=f.format;format.addEventListener("change",()=>{f.format=format.value as FilterState["format"];renderFilters();});
  const language=h("input",{class:"grm-input",type:"text",ariaLabel:"Idioma do áudio declarado"});language.value=f.audioLanguage;language.placeholder="Todos ou código: en, pt, de…";language.maxLength=20;
  const languages=h("datalist",{id:"grm-audio-languages"},...['en','pt','de','ru','es','fr','it','ja','ko','hi','ar','zh'].map(value=>h("option",{value})));language.setAttribute("list","grm-audio-languages");
  language.addEventListener("input",()=>{f.audioLanguage=language.value;renderFilters();});
  const unknown=h("input",{type:"checkbox",ariaLabel:"Incluir áudio não informado"});unknown.checked=f.includeUnknownAudio;
  unknown.addEventListener("change",()=>{f.includeUnknownAudio=unknown.checked;renderFilters();});

  const modal = h(
    "dialog",
    { id: "grm-filters", class: "grm-modal", ariaLabel: "Explorar vídeos da página" },
    h(
      "div",
      { class: "grm-fdialog" },
      h(
        "header",
        { class: "grm-fhead" },
        h("span", { class: "grm-brand" }, logo(22), "Garimpo"),
        h("span", { class: "grm-ftitle" }, "Explorar vídeos da página"),
        h("span", { class: "grm-fcount" }),
        h("button", { class: "grm-btn grm-primary", onclick: (e) => void loadMore(e.currentTarget as HTMLButtonElement) }, svgIcon("chevronDown", 15), "Carregar mais vídeos"),
        h("button", { class: "grm-btn", onclick: download }, svgIcon("download", 15), "Baixar planilha"),
        h("button", { class: "grm-icon", ariaLabel: "Fechar", onclick: closeFilters }, svgIcon("x", 18)),
      ),
      h("div", { class: "grm-progress" }),
      h(
        "div",
        { class: "grm-fbody" },
        h(
          "aside",
          { class: "grm-fside" },
          h("div", { class: "grm-fgroup" }, "Atalhos"),
          ...shortcuts,
          h(
            "div",
            { class: "grm-fgroup" },
            "Filtrar",
            h(
              "button",
              {
                class: "grm-link",
                onclick: () => {
                  Object.assign(f, DEFAULT_FILTERS);
                  query.value = f.query;
                  subs.sync();
                  views.sync();
                  format.value="all";language.value="";unknown.checked=false;
                  renderFilters();
                },
              },
              "Limpar",
            ),
          ),
          subs.el,
          views.el,
          h("label",{class:"grm-save"},"Formato",format),
          h("label",{class:"grm-save"},"Idioma do áudio (código)",language),languages,
          h("label",{class:"grm-ftoggle"},unknown,"Incluir áudio não informado"),
          h("p",{class:"grm-note"},"Áudio declarado pelo canal, sem escuta automática. Formato estimado. Os filtros agem apenas nos vídeos carregados nesta página."),
          h(
            "div",
            { class: "grm-fblock" },
            h("div", { class: "grm-frow" }, h("span", { class: "grm-ficon" }, svgIcon("clock", 16)), h("span", { class: "grm-flabel" }, "Publicado")),
            h("div", { class: "grm-fchips" }, ...pubButtons),
          ),
          h("div", { class: "grm-fgroup" }, "Página"),
          h("label", { class: "grm-ftoggle" }, h("span", { class: "grm-ficon" }, svgIcon("eyeOff", 16)), h("span", { class: "grm-flabel" }, "Esconder Shorts"), shortsToggle),
        ),
        h("section", { class: "grm-fmain" }, h("div", { class: "grm-fsorts" }, query, h("span", { class: "grm-fsortlabel" }, "Ordenar"), ...sortButtons, h("p", { class: "grm-fwarn" })), h("div", { class: "grm-fgrid" })),
      ),
    ),
  );
  modal.querySelector(".grm-fwarn")!.setAttribute("role", "status");
  openModal(modal);
  renderFilters();
  query.focus();
}

export function renderFab(count: number) {
  document.getElementById("grm-fab")?.remove();
  renderFilterButton(count);
}
onOpenFilters(openFilters);
