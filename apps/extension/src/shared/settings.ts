import { defaultExtFeatures, extBlocks, normalizeExtFeatures, type ExtFeatureFlags, type ExtFeatureId } from "@minerador/core";

export const CLOUD_SERVER = "https://garimpo-youtube-hazel.vercel.app";
const LEGACY_SERVER = "http://127.0.0.1:5177";

export interface Settings {
  serverUrl: string;
  /** Interruptores dos recursos: a mesma lista de Extensão do Chrome → Visão geral no painel. */
  features: ExtFeatureFlags;
  /** Quando os interruptores mudaram por último aqui (para sincronizar com o painel). */
  featuresAt: string | null;
  /* Blocos derivados dos recursos (calculados em loadSettings; não são gravados). */
  badges: boolean;
  watchPanel: boolean;
  channelPanel: boolean;
  searchSummary: boolean;
  filters: boolean;
  hideShorts: boolean;
  autoMeasure: boolean;
  passiveCapture: boolean;
  /** Painel lateral recolhido. */
  panelCollapsed: boolean;
}

type Legacy = Partial<Record<"badges" | "watchPanel" | "channelPanel" | "searchSummary" | "filters" | "hideShorts" | "autoMeasure" | "passiveCapture", boolean>>;
type Stored = Legacy & { serverUrl?: string; serverSelected?: boolean; panelCollapsed?: boolean; features?: unknown; featuresAt?: string | null };

/** Versões até 0.4 guardavam 8 caixas soltas: viram os recursos equivalentes. */
export function featuresFromLegacy(old: Legacy): ExtFeatureFlags {
  const f = defaultExtFeatures();
  const off = (keys: (keyof ExtFeatureFlags)[]) => keys.forEach((k) => (f[k] = false));
  if (old.badges === false) off(["outlierScore", "viewsPerHour", "subsCount"]);
  if (old.watchPanel === false) off(["videoAnalytics", "transcript", "similarVideos", "swipeFile", "copyTitle", "saveThumbnail", "shortsAnalytics", "commentFilter", "commentAnalyzer", "communityActions", "timelineTools", "videoCardShot", "performanceShot", "sponsorship"]);
  if (old.channelPanel === false) off(["channelAnalytics", "similarChannels", "quickChannel", "channelAnalyzer"]);
  if (old.searchSummary === false) off(["searchTerms"]);
  if (old.filters === false) off(["searchFilters", "subsFilters", "homeFilters", "channelFilters", "sortPopular"]);
  if (old.hideShorts === true) f.hideShorts = true;
  if (old.hideShorts === false) f.hideShorts = false;
  if (old.passiveCapture === false) f.passiveCapture = false;
  if (old.autoMeasure === true) f.autoMeasure = true;
  return f;
}

/** Esconder Shorts não vem ligado por padrão: muda o YouTube de forma visível. */
export function defaultFeatures(): ExtFeatureFlags {
  return { ...defaultExtFeatures(), hideShorts: false };
}

export function withBlocks(base: Pick<Settings, "serverUrl" | "features" | "featuresAt" | "panelCollapsed">): Settings {
  return { ...base, ...extBlocks(base.features) };
}

export const DEFAULT_SETTINGS: Settings = withBlocks({ serverUrl: CLOUD_SERVER, features: defaultFeatures(), featuresAt: null, panelCollapsed: false });

export async function loadSettings(): Promise<Settings> {
  const keys: (keyof Stored)[] = ["serverUrl", "serverSelected", "panelCollapsed", "features", "featuresAt", "badges", "watchPanel", "channelPanel", "searchSummary", "filters", "hideShorts", "autoMeasure", "passiveCapture"];
  const stored = await chrome.storage.local.get<Stored>(keys);
  const base = !stored.serverSelected && stored.serverUrl === LEGACY_SERVER ? CLOUD_SERVER : normalizeServerUrl(stored.serverUrl ?? "");
  const features = stored.features && typeof stored.features === "object" ? normalizeExtFeatures(stored.features) : { ...featuresFromLegacy(stored), ...(stored.hideShorts === undefined ? { hideShorts: false } : {}) };
  return withBlocks({ serverUrl: base ?? CLOUD_SERVER, features, featuresAt: stored.featuresAt ?? null, panelCollapsed: Boolean(stored.panelCollapsed) });
}

export async function saveSettings(patch: Partial<Pick<Settings, "serverUrl" | "features" | "featuresAt" | "panelCollapsed">>): Promise<void> {
  await chrome.storage.local.set<Stored>(patch.serverUrl ? { ...patch, serverSelected: true } : patch);
}

/** Recursos que mudaram de estado entre duas versões das configurações. */
export function changedFeatures(before: ExtFeatureFlags, after: ExtFeatureFlags): ExtFeatureId[] {
  return (Object.keys(after) as ExtFeatureId[]).filter((id) => before[id] !== after[id]);
}

/** Aceita loopback e o domínio oficial do Garimpo. */
export function normalizeServerUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password) return null;
    if (u.origin === CLOUD_SERVER) return CLOUD_SERVER;
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}
