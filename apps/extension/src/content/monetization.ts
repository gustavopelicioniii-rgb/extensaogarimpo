import {
  adsFromWatchHtml,
  membershipFromChannelHtml,
  MONETIZATION_LABEL,
  MONTHLY_VIEWS_SOURCE_LABEL,
  watchLengthSec,
  youtubeAskedToStop,
  type ChannelEarnings,
  type ExtChannelResponse,
  type RpmRange,
} from "@minerador/core";
import { fmtC, usdRange } from "../shared/parse";
import { api, state } from "./state";
import { h, spinner } from "./ui";

/** Conferência vale por uma semana; depois a extensão confere de novo ao abrir o canal. */
const RECHECK_MS = 7 * 86_400_000;
const VIDEOS_TO_CHECK = 3;
/** Mesmo limite padrão de Short das regras (shortMaxSec). */
const SHORT_MAX_SEC = 180;
const running = new Map<string, Promise<ChannelEarnings | null>>();

/** Sem cookies: assinantes Premium não recebem anúncios, então a página com login esconderia o sinal. */
async function anonymousPage(url: string): Promise<string> {
  const until = await pausedUntil();
  if (until) throw new YouTubePaused(until);
  const res = await fetch(url, { credentials: "omit", cache: "no-store" });
  const html = res.ok ? await res.text() : "";
  // 429 ou "confirme que não é um robô": o YouTube quer menos acessos. Para tudo e espera.
  if (res.status === 429 || youtubeAskedToStop(html)) {
    const next = Date.now() + YOUTUBE_PAUSE_MS;
    await chrome.storage.local.set({ [PAUSE_KEY]: next });
    throw new YouTubePaused(next);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return html;
}

const PAUSE_KEY = "grmYouTubePausedUntil";
const YOUTUBE_PAUSE_MS = 6 * 3_600_000;

class YouTubePaused extends Error {
  constructor(readonly until: number) {
    super(`O YouTube pediu menos acessos. A conferência de anúncios volta ${new Date(until).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`);
  }
}

/** A pausa vale para todas as abas do navegador. */
async function pausedUntil(now = Date.now()): Promise<number | null> {
  const until = (await chrome.storage.local.get<Record<string, number | undefined>>(PAUSE_KEY))[PAUSE_KEY];
  return until && until > now ? until : null;
}

export function needsCheck(earnings: ChannelEarnings | null | undefined, now = Date.now()): boolean {
  const check = earnings?.monetization.check;
  return !check || now - new Date(check.checkedAt).getTime() > RECHECK_MS;
}

/** Lê a aba Vídeos do canal e os vídeos mais recentes; manda o resultado para o Garimpo. */
export function checkMonetization(channelId: string): Promise<ChannelEarnings | null> {
  const pending = running.get(channelId);
  if (pending) return pending;
  const job = (async () => {
    const html = await anonymousPage(`https://www.youtube.com/channel/${channelId}/videos`);
    const ids = [...new Set([...html.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]!))].slice(0, VIDEOS_TO_CHECK);
    let videosChecked = 0;
    let videosWithAds = 0;
    for (const id of ids) {
      try {
        const page = await anonymousPage(`https://www.youtube.com/watch?v=${id}`);
        const ads = adsFromWatchHtml(page);
        const length = watchLengthSec(page);
        if (ads === null || (length !== null && length <= SHORT_MAX_SEC)) continue;
        videosChecked++;
        if (ads) videosWithAds++;
      } catch (error) {
        // Sem a conferência completa não grava nada: meia conferência viraria "sem anúncios".
        if (error instanceof YouTubePaused) throw error;
        // Vídeo indisponível: segue para o próximo.
      }
    }
    const res = await api<{ saved: boolean; earnings: ChannelEarnings | null }>("POST", "/api/ext/channel/monetization", {
      channelId,
      videosChecked,
      videosWithAds,
      membership: membershipFromChannelHtml(html),
    });
    return res.ok ? res.data.earnings : null;
  })().finally(() => running.delete(channelId));
  running.set(channelId, job);
  return job;
}

const usd = (n: number) => `US$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: n < 10 ? 2 : 0, maximumFractionDigits: n < 10 ? 2 : 0 })}`;

/** Bloco "Monetização e ganhos" do cartão rápido do canal. Confere sozinho quando falta ou está velho. */
export function earningsBlock(channelId: string, initial: ChannelEarnings | null | undefined) {
  const root = h("div", { class: "grm-earn" });
  const token = state.navToken;
  // Depois de uma conferência, o resultado entra com um pequeno salto.
  let painted = false;
  const paint = (e: ChannelEarnings | null | undefined, busy: boolean, error?: string) => {
    const m = e?.monetization;
    const est = e?.estimate;
    const tone = m?.status === "likely" ? "ok" : m?.status === "unlikely" ? "off" : "";
    const rpm = est ? `RPM ${usd(est.rpm.longMin)}–${usd(est.rpm.longMax)} (longos${est.rpmSource === "niche" ? ", do nicho" : est.rpmSource === "reference" ? ", referência do nicho e país" : ""}) e ${usd(est.rpm.shortMin)}–${usd(est.rpm.shortMax)} (Shorts)` : "";
    root.replaceChildren(
      h(
        "div",
        { class: "grm-earn-row" },
        busy
          ? h("span", { class: "grm-earn-status grm-checking" }, spinner(), `Conferindo anúncios em ${VIDEOS_TO_CHECK} vídeos`)
          : h("span", { class: `grm-earn-status ${tone}${painted ? " grm-pop-in" : ""}`, title: m?.reasons.join("\n") ?? "" }, m ? MONETIZATION_LABEL[m.status] : "Monetização sem sinal"),
        est
          ? h(
              "span",
              { class: "grm-earn-val", title: `${fmtC(est.monthlyViews)} views/mês: ${MONTHLY_VIEWS_SOURCE_LABEL[est.source]}. ${rpm}. Estimativa, não dado oficial.` },
              h("b", {}, `${usd(est.min)} – ${usd(est.max)}`),
              h("small", {}, m?.status === "likely" ? " /mês estimado" : " /mês se monetizado"),
            )
          : h("span", { class: "grm-earn-val" }, h("small", {}, "Sem views do mês para estimar")),
        h("button", { class: "grm-btn grm-sm", type: "button", disabled: busy, onclick: () => void run() }, "Conferir de novo"),
      ),
      h("p", { class: "grm-note" }, error ?? (m?.reasons.length ? m.reasons.join(" · ") : ""), est ? ` ${fmtC(est.monthlyViews)} views/mês (${MONTHLY_VIEWS_SOURCE_LABEL[est.source]}).` : ""),
    );
  };
  const run = async () => {
    paint(initial, true);
    try {
      const next = await checkMonetization(channelId);
      if (token !== state.navToken) return;
      if (next) initial = next;
      painted = true;
      paint(initial, false, next ? undefined : "Não consegui gravar a conferência no Garimpo.");
    } catch (error) {
      painted = true;
      if (token === state.navToken) paint(initial, false, error instanceof YouTubePaused ? error.message : "O YouTube não respondeu à conferência de anúncios agora.");
    }
  };
  paint(initial, false);
  if (needsCheck(initial)) void run();
  return root;
}

/* ---------------- fila em segundo plano ---------------- */

const QUEUE_EVERY_MS = 30_000;
const IDLE_BACKOFF_MS = 10 * 60_000;
const LOCK_KEY = "grmMonetizationLock";
const owner = Math.random().toString(36).slice(2);
let nextRun = 0;
let queueFailures = 0;

/** Só uma aba do YouTube confere por vez (trava com validade no chrome.storage). */
async function takeLock(now: number): Promise<boolean> {
  const got = (await chrome.storage.local.get(LOCK_KEY))[LOCK_KEY] as { owner: string; until: number } | undefined;
  if (got && got.owner !== owner && got.until > now) return false;
  await chrome.storage.local.set({ [LOCK_KEY]: { owner, until: now + 3 * QUEUE_EVERY_MS } });
  return true;
}

async function queueTick() {
  const now = Date.now();
  if (state.dead || document.hidden || !state.settings.features.monetizationQueue || now < nextRun) return;
  const paused = await pausedUntil(now);
  if (paused) {
    nextRun = paused;
    return;
  }
  if (!(await takeLock(now))) return;
  nextRun = now + QUEUE_EVERY_MS;
  const res = await api<{ items: string[]; remaining: number }>("GET", "/api/ext/monetization/queue?limit=1");
  if (!res.ok || !res.data.items.length) {
    nextRun = now + IDLE_BACKOFF_MS;
    return;
  }
  try {
    await checkMonetization(res.data.items[0]!);
    queueFailures = 0;
  } catch (error) {
    if (error instanceof YouTubePaused) nextRun = error.until;
    // Falhas seguidas: espera cada vez mais, até 6 h.
    else nextRun = Date.now() + Math.min(YOUTUBE_PAUSE_MS, QUEUE_EVERY_MS * 2 ** ++queueFailures);
  }
}

export function startMonetizationQueue() {
  setInterval(() => void queueTick().catch(() => undefined), 5_000);
}

/* ---------------- vídeo aberto ---------------- */

/**
 * "Ganhos deste vídeo": views ÷ 1.000 × RPM do canal (Short ou longo) e, para vídeos longos,
 * se a página (sem login) traz anúncios programados. O cartão mostra `value` entre os números e `line` logo abaixo.
 */
export function videoEarnings(videoId: string, views: number | null, isShort: boolean, ch: ExtChannelResponse | null) {
  const rpm: RpmRange | undefined = ch?.rpm;
  const verdict = ch?.earnings?.monetization.status ?? ch?.card?.monetization ?? "unknown";
  const [low, high] = rpm ? (isShort ? [rpm.shortMin, rpm.shortMax] : [rpm.longMin, rpm.longMax]) : [0, 0];
  const known = Boolean(rpm) && views !== null;
  const value = known ? usdRange((views! / 1000) * low, (views! / 1000) * high) : "—";
  const hint = known
    ? `${usd((views! / 1000) * low)} – ${usd((views! / 1000) * high)}: ${fmtC(views)} views × RPM ${usd(low)}–${usd(high)} (${isShort ? "Shorts" : "longos"}). Ganho acumulado desde a publicação; estimativa, não dado oficial.`
    : "Sem views ou RPM para estimar";
  const note = verdict === "likely" ? "Canal com monetização provável." : verdict === "unlikely" ? "Canal sem sinal de monetização: valor só se monetizado." : "Valor só se o canal for monetizado.";
  // Selo de anúncios dentro do número de ganhos: gira enquanto a página sem login é conferida.
  const ads = isShort
    ? h("span", { class: "grm-earn-status", title: "Não confere em Shorts: o YouTube não mostra anúncios de Shorts na página do vídeo." }, "sem conferência")
    : h("span", { class: "grm-earn-status grm-checking", title: "Conferindo se a página do vídeo traz anúncios" }, spinner(), "conferindo anúncios");
  if (!isShort) {
    const token = state.navToken;
    void anonymousPage(`https://www.youtube.com/watch?v=${videoId}`)
      .then((html) => {
        if (token !== state.navToken) return;
        const found = adsFromWatchHtml(html);
        ads.textContent = found === null ? "sem conferência" : found ? "com anúncios" : "sem anúncios";
        ads.title = found === null ? "Não deu para conferir anúncios" : found ? "A página do vídeo traz anúncios" : "A página do vídeo não traz anúncios";
        ads.className = `grm-earn-status grm-pop-in ${found ? "ok" : found === false ? "off" : ""}`;
      })
      .catch((error: unknown) => {
        ads.textContent = "sem conferência";
        ads.className = "grm-earn-status";
        ads.title = error instanceof YouTubePaused ? error.message : "Não deu para conferir anúncios";
      });
  }
  return { value, hint: `${hint} ${note}`, ads };
}
