/** Formatos das respostas da API do painel (usados pelo servidor e pelo front-end). */
import type { NicheAssessment, Rarity } from "./panel";
import type { ChannelEarnings, MonetizationStatus, RpmRange } from "./earnings";
import type { YppRecord } from "./ypp";

export interface ChannelCard {
  channelId: string;
  title: string;
  handle: string | null;
  avatarUrl: string | null;
  status: string;
  subs: number | null;
  subsHidden: boolean;
  totalViews: number | null;
  videoCount: number | null;
  medianViewsLong: number | null;
  /** Mediana de views dos Shorts recentes (Shorts têm outro "normal"). */
  medianViewsShort?: number | null;
  maxOutlier30d: number | null;
  ageDays: number | null;
  ageSource: string | null;
  uploadsLast30d: number | null;
  uploadIntervalDays: number | null;
  lastVideoAt: string | null;
  subsGrowth7d: number | null;
  subsGrowth30d: number | null;
  viewsGrowth7d: number | null;
  viewsGrowth30d: number | null;
  isFaceless: boolean | null;
  facelessSource: string | null;
  facelessConfidence: number | null;
  nicheId: number | null;
  nicheName: string | null;
  subniche: string | null;
  discoveredVia: string | null;
  rarity: Rarity;
  lastRefreshedAt: string | null;
  /** Veredito estimado de monetização (sinais públicos; nunca dado oficial). */
  monetization?: MonetizationStatus;
  /** País do canal e idioma principal: pesam no RPM de referência. */
  country?: string | null;
  language?: string | null;
}

export interface VideoCard {
  videoId: string;
  channelId: string;
  channelTitle: string;
  channelAvatarUrl: string | null;
  subs: number | null;
  title: string;
  publishedAt: string;
  durationSec: number | null;
  isShort: boolean;
  views: number | null;
  outlier: number | null;
  vph: number | null;
  vphLifetime: number | null;
  thumbUrl: string | null;
  isFaceless: boolean | null;
  nicheName: string | null;
  titleTemplate: string | null;
  /** Só no TOP do dia. */
  score?: number;
  audioLanguage?: string | null;
  externalChannel?: boolean;
  country?: string | null;
  baselineViews?: number | null;
  baselineSample?: number | null;
  collectedAt?: string | null;
}

export type DiscoveryVideoFormat = "all" | "long" | "shorts";
export type DiscoveryVideoSort = "views" | "pace";

export interface DiscoveryVideoPage {
  items: VideoCard[];
  nextPageToken: string | null;
  searchedAt: string;
}

export interface QuotaBucketInfo {
  used:number;limit:number;reserve:number;available:number;exhausted:boolean;blockedByProvider:boolean;legacyUsed:number;
}

export interface QuotaInfo {
  day: string;
  used: number;
  limit: number;
  available: number;
  exhausted: boolean;
  reserve?:number;
  search?:QuotaBucketInfo;
  estimateOnly?:boolean;
  legacyAccounting?:boolean;
}

export interface Overview {
  counts: { channels: number; faceless: number; videos: number; niches: number; gone: number };
  quota: QuotaInfo;
  aiCostToday: number;
  aiCost30d: number;
  lastRefreshAt: string | null;
  top: VideoCard[];
  newChannels: ChannelCard[];
}

export interface SeriesPoint {
  takenAt: string;
  subs: number | null;
  totalViews: number | null;
}

export interface NoteItem {
  id: number;
  text: string;
  createdAt: string;
}

export interface FolderRef {
  id: number;
  name: string;
  member: boolean;
}

export interface PublicEvidence {
  kind: "paid-placement" | "membership" | "patreon";
  videoId: string;
  publishedAt: string;
}

export interface ChannelSignals {
  language: string | null;
  sampleSize: number;
  audioCounts: Record<string, number>;
  evidence: PublicEvidence[];
}

export interface ChannelSearch {
  query: string;
  language: string;
  region: string;
  minAgeDays: number;
  maxAgeDays: number;
  minSubs: number | null;
  maxSubs: number | null;
  days: number;
  minViews: number;
  minVideos: number;
  requireEvidence: boolean;
  includeUncertainLanguage: boolean;
}

export const CHANNEL_SEARCH_DEFAULTS: ChannelSearch = {
  query: "",
  language: "",
  region: "",
  minAgeDays: 0,
  maxAgeDays: 180,
  minSubs: null,
  maxSubs: null,
  days: 30,
  minViews: 10_000,
  minVideos: 2,
  requireEvidence: false,
  includeUncertainLanguage: false,
};

export interface ChannelDetail {
  analysis?: {
    keywords: { word: string; videos: number }[];
    formats: { name: string; videos: number; medianViews: number }[];
    mostViewed: VideoCard[];
  };
  signals: ChannelSignals;
  /** Estimativa de ganhos e veredito de monetização (nunca dado oficial). */
  earnings?: ChannelEarnings;
  /** Requisitos do Programa de Parcerias e RPM pela última varredura (estimativa). */
  ypp?: YppRecord | null;
  channel: ChannelCard & {
    description: string | null;
    country: string | null;
    presenter: string | null;
    facelessReason: string | null;
    contentFormat: string | null;
    aiSummary: string | null;
    aiError: string | null;
    refreshIntervalHours: number | null;
  };
  series: SeriesPoint[];
  topVideos: VideoCard[];
  recentVideos: VideoCard[];
  similar: (ChannelCard & { similarity: number; sharedTerms: string[] })[];
  folders: FolderRef[];
  notes: NoteItem[];
}

export interface NicheRowApi extends NicheAssessment {
  id: number;
  name: string;
  channels: number;
  faceless: number;
  young: number;
  hot: number;
  queries: number;
}

export interface MoldApi {
  template: string;
  videos: number;
  channels: number;
  avgOutlier: number;
  maxOutlier: number;
  trigger: string | null;
  examples: { title: string; outlier: number | null; videoId: string }[];
}

export interface FolderApi {
  id: number;
  name: string;
  channels: number;
}

export interface FolderDetail {
  folder: FolderApi;
  channels: ChannelCard[];
  similar: (ChannelCard & { similarity: number; sharedTerms: string[] })[];
}

export interface QueryApi {
  id: number;
  query: string;
  nicheName: string | null;
  regionCode: string | null;
  language: string | null;
  videoDuration: string;
  publishedWithinDays: number | null;
  enabled: boolean;
  lastRunAt: string | null;
  runs: number;
  channelsAdded: number;
}

export interface RunApi {
  id: number;
  kind: string;
  source: string | null;
  dryRun: boolean;
  startedAt: string;
  unitsUsed: number;
  searchCallsUsed?: number|null;
  videosSeen: number;
  channelsSeen: number;
  channelsAdded: number;
  error: string | null;
}

export interface CandidateApi {
  videoPublishedAt?: string | null;
  channelId: string;
  channelTitle: string | null;
  channelSubs: number | null;
  videoId: string | null;
  videoTitle: string | null;
  videoViews: number | null;
  decision: string;
  reason: string | null;
  score: number | null;
}

export interface RadarSettings {
  preferences?: import("./recommendations").RadarPreferences;
  enabled: boolean;
  channelLimit: number;
}

export interface RadarFeed {
  settings: RadarSettings;
  scheduled: boolean;
  running: boolean;
  completedAt: string | null;
  error: string | null;
  scanned: number;
  videos: VideoCard[];
  topics: { name: string; nicheId: number | null; cover: string | null; count: number; pace: number; channels: number; references: VideoCard[] }[];
  channels: { channel: ChannelCard; video: VideoCard }[];
}

export type TaskKind = "refresh-due" | "refresh-channel" | "discover" | "discover-filtered" | "lookalike-expand" | "classify" | "titles" | "cycle" | "radar"
  | "studio-media" | "studio-voice" | "studio-keywords" | "studio-script" | "studio-render" | "studio-produce";

export interface TaskApi {
  id: number;
  kind: TaskKind;
  runId?: number;
  label: string;
  status: "queued" | "running" | "done" | "error";
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  log: string[];
  error: string | null;
  /** Andamento de 0 a 1, quando a tarefa sabe medir (renderização, narração). */
  progress?: number | null;
  /** A quem a tarefa pertence, ex.: "studio:12". */
  ref?: string | null;
}

export interface RuleApi {
  key: string;
  value: number;
  defaultValue: number;
  changed: boolean;
}

/* ------------------------------------------------------------ linhas de canal (salvos, parecidos, acharam) */

export interface ChannelRowApi extends ChannelCard {
  addedAt: string;
  /** Views totais ÷ vídeos ("média por vídeo"). */
  avgViews: number | null;
  /** Crescimento em 7 dias, em % do total anterior. */
  views7dPct: number | null;
  subs7dPct: number | null;
  /** Em alta: vídeo 5×+ nos últimos 30 dias e postando. */
  hot: boolean;
  /** Canais da base com semelhança acima de similarMinScore; null até a rotina diária contar. */
  similarCount: number | null;
  /** Ritmo do canal: views totais ÷ dias de vida (views por dia). */
  pace: number | null;
  /** Idioma do áudio pelos metadados dos vídeos (null se misto ou desconhecido). */
  language: string | null;
  folders: { id: number; name: string }[];
  /** Até 4 vídeos de destaque (longos primeiro, recentes e com maior outlier). */
  videos: VideoCard[];
  foundBy: { channelId: string; title: string; avatarUrl: string | null; nicheName: string | null } | null;
  similarity?: number;
  sharedTerms?: string[];
  /** Entrou agora pela busca de parecidos fora da base. */
  fresh?: boolean;
}

/* ------------------------------------------------------------ achar parecidos */

export interface LookalikeResponse {
  seeds: ChannelRowApi[];
  rows: ChannelRowApi[];
  total: number;
  dismissed: number;
}

export interface LookalikeExpandRequest {
  ids: string[];
  /** Buscas no YouTube pelos títulos que mais estouraram nos canais escolhidos (≈100 unidades cada). */
  searches: number;
  /** Termos digitados para a busca (substituem os sugeridos pelos títulos). */
  queries: string[];
  /** Também lê os canais que os escolhidos destacam (1 unidade por canal). */
  related: boolean;
  language: string;
  maxAgeDays: number;
  minViews: number;
  days: number;
  minVideos: number;
}

export interface SavedResponse {
  folders: FolderApi[];
  rows: ChannelRowApi[];
}

export interface FoundGroup {
  finder: ChannelRowApi;
  found: ChannelRowApi[];
}

export interface AddedDay {
  day: string;
  rows: ChannelRowApi[];
}

export interface SimilarResponse {
  source: ChannelRowApi;
  total: number;
  rows: ChannelRowApi[];
}

/* ------------------------------------------------------------ extensão */

export interface ExtVideo {
  videoId: string;
  channelId: string;
  channelTitle: string | null;
  title: string | null;
  views: number | null;
  publishedAt: string | null;
  durationSec: number | null;
  isShort: boolean;
  /** Só para canais da base (precisa da mediana do canal). */
  outlier: number | null;
  /** Medido entre snapshots (só canais da base). */
  vph: number | null;
  vphLifetime: number | null;
  subs: number | null;
  /** Views ÷ inscritos: o sinal disponível para canais fora da base. */
  viewsPerSub: number | null;
  tracked: boolean;
  rarity: Rarity;
  channelMedian: number | null;
  tags: string[];
  source: "db" | "api";
  audioLanguage?: string | null;
  collectedAt?: string | null;
}

export interface ExtLookupResponse {
  videos: Record<string, ExtVideo>;
  savedChannelIds?: string[];
  /** IDs que nem a base nem a API conhecem (privados, apagados) ou que ficaram sem consulta. */
  missing: string[];
  apiUsed: boolean;
  quotaExhausted: boolean;
}

export interface ExtChannelResponse {
  tracked: boolean;
  /** Removido da base e bloqueado: a extensão não oferece medir. */
  blocked?: boolean;
  channelId: string | null;
  card: ChannelCard | null;
  folders: FolderRef[];
  panelUrl: string | null;
  assessment?: {status:string;method:string;model:string|null;confidence:number|null;assessedAt:string} | null;
  earnings?: ChannelEarnings | null;
  /** RPM usado nas estimativas deste canal (do nicho ou o padrão), mesmo fora da base. */
  rpm?: RpmRange;
}

export interface ExtLibraryStatus {
  saved: boolean;
  collection: string;
  collections: string[];
}

export interface ExtObserveResponse {
  stored: boolean;
  reason: string | null;
  outlier: number | null;
}

export interface MetaApi {
  youtubeKey: boolean;
  claudeKey: boolean;
  claudeModel: string;
  aiAvailable?: boolean;
  aiProvider?: string;
  freeOnly?: boolean;
  database: "postgres" | "pglite";
  scheduler: boolean;
  niches: { id: number; name: string }[];
  folders: FolderApi[];
  counts: { saved: number; found7d: number; addedToday: number };
}

export interface LiveSimilarChannel {
  channelId: string;
  title: string;
  thumbnailUrl: string | null;
  subscribers: number | null;
  similarity: number;
  sharedTerms: string[];
  sampledVideos: number;
  matchedVideos: number;
}

export interface LiveSimilarResponse {
  format: "up-to-three-minutes" | "over-three-minutes" | null;
  reference: { channelId: string; title: string; sampledVideos: number };
  searchedAt: string;
  searches: number;
  checkedChannels: number;
  status: "complete" | "insufficient-reference";
  channels: LiveSimilarChannel[];
  alternatives?: LiveSimilarChannel[];
}
export const PILOT_DAYS = 7;
export const PILOT_SEARCH_LIMIT = 20;

export interface PilotSearchStats {
  searches: number;
  candidates: number;
  duplicates: number;
  approved: number;
  added: number;
}
export interface PilotStatus {
  startedDay: string | null;
  endsBefore: string | null;
  today: string;
  scheduled: boolean;
  rounds: (PilotSearchStats & {
    day: string;
    status: "running" | "done" | "partial";
    classified: number;
    classificationNote: string | null;
    classifying: boolean;
    error: string | null;
  })[];
  segments: (PilotSearchStats & { language: string; topic: string })[];
  queue: { channelId: string; title: string | null; source: string; status: string; reason: string | null }[];
}

export interface LanguageSearchRow {
  language: string;
  query: string;
  error: string | null;
  candidates: { id: string; title: string; channel: string | null; audioLanguage: string | null; exactTitle: boolean }[];
}
