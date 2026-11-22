/** Parâmetros das métricas e da coleta. Podem ser sobrescritos pela tabela `rules`. */
export interface Rules {
  /** Duração máxima (s) para um vídeo ser tratado como Short. */
  shortMaxSec: number;
  /** Idade mínima (h) para um vídeo entrar na mediana do canal. */
  baselineMinAgeHours: number;
  /** Quantos vídeos recentes (de cada tipo) entram na mediana. */
  baselineWindow: number;
  /** Mínimo de vídeos para existir mediana (e, portanto, outlier). */
  baselineMinVideos: number;
  /** Intervalo mínimo (h) entre dois snapshots para medir views/hora. */
  vphMinIntervalHours: number;
  /** Janela máxima (h) para procurar o snapshot anterior do VPH. */
  vphMaxLookbackHours: number;
  /** De quanto em quanto tempo (h) um canal deve ser atualizado. */
  refreshIntervalHours: number;
  /** Quantos vídeos mais recentes buscar por canal (cada 50 custa 1 unidade). */
  maxVideosPerChannel: number;
  /** Relê a playlist de uploads pelo menos a cada N dias, mesmo sem mudança no nº de vídeos. */
  playlistRecheckDays: number;
  /** Só grava snapshot de vídeos com até esta idade (dias). */
  videoSnapshotMaxVideoAgeDays: number;
  /** Apaga snapshots de vídeo mais velhos que isto (dias). */
  videoSnapshotRetentionDays: number;
  /** Unidades diárias dos endpoints gerais; search.list tem limite separado. */
  dailyQuota: number;
  /** Unidades que o worker nunca gasta (margem para uso manual). */
  quotaReserve: number;
  /** Chamadas diárias de search.list; limite local ajustável ao Cloud Console. */
  dailySearchQuota: number;
  /** Chamadas de busca preservadas para uso manual fora da coleta. */
  searchQuotaReserve: number;

  /* ---- fila de prioridade do refresh ---- */
  /** Canal com até esta idade (dias) é "quente". */
  hotMaxAgeDays: number;
  /** Canal com outlier de 30 dias a partir disto é "quente". */
  hotMinOutlier: number;
  /** Multiplicador do intervalo de refresh para canais quentes. */
  hotIntervalFactor: number;
  /** Canal sem vídeo novo há este tanto de dias é "frio". */
  coldInactiveDays: number;
  /** Multiplicador do intervalo de refresh para canais frios. */
  coldIntervalFactor: number;

  /* ---- descoberta ---- */
  /** Inscritos máximos de um canal descoberto (0 = sem limite). */
  discoverMaxSubs: number;
  /** Idade máxima do canal em dias, pela criação (0 = sem limite). */
  discoverMaxChannelAgeDays: number;
  /** Views mínimas do vídeo que trouxe o canal. */
  discoverMinVideoViews: number;
  /** Views do vídeo ÷ inscritos do canal, mínimo ("canal pequeno que estourou"). */
  discoverMinViewsPerSub: number;
  /** 1 aceita canais trazidos por Shorts; 0 ignora Shorts. */
  discoverIncludeShorts: number;
  /** Janela da busca: vídeos publicados nos últimos N dias. */
  discoverWindowDays: number;
  /** Páginas de 50 resultados por busca (cada página consome 1 chamada do limite de buscas). */
  discoverPagesPerQuery: number;
  /** Máximo de canais novos adicionados por busca. */
  discoverMaxNewPerQuery: number;
  /** Intervalo mínimo (h) para repetir uma busca salva. */
  discoverQueryIntervalHours: number;
  /** Máximo de buscas salvas por `discover run`. */
  discoverMaxQueriesPerRun: number;

  /* ---- IA (Claude) ---- */
  /** Gasto máximo estimado por dia (US$) com a API do Claude; 0 = sem limite. */
  aiDailyBudgetUsd: number;
  /** Máximo de canais por `ai classify`. */
  aiMaxChannelsPerRun: number;
  /** Chamadas simultâneas à API do Claude. */
  aiConcurrency: number;
  /** Capas recentes enviadas para decidir se o canal mostra rosto. */
  aiThumbnailsPerChannel: number;
  /** Outlier mínimo para um título entrar na análise de moldes. */
  aiTitleMinOutlier: number;
  /** `review` lista classificações da IA com confiança abaixo disto. */
  aiReviewMaxConfidence: number;

  /* ---- painel ---- */
  /** Selo Raro: maior outlier de 30 dias a partir disto. */
  rarityRareOutlier: number;
  /** Selo Épico (canal pequeno). */
  rarityEpicOutlier: number;
  /** Selo Lendário (canal pequeno). */
  rarityLegendaryOutlier: number;
  /** Inscritos máximos para Épico/Lendário. */
  rarityMaxSubs: number;
  /** Agendador do `serve --scheduler`: minutos entre ciclos. */
  schedulerIntervalMinutes: number;

  /* ---- extensão ---- */
  /** 1 = a extensão pode consultar a YouTube API para vídeos fora da base (~2 un./50 vídeos). */
  extLookups: number;
  /** Horas que uma consulta da extensão fica em cache no servidor. */
  extCacheHours: number;
  /** Semelhança mínima (0 a 1) para um canal contar no "+N canais parecidos". */
  similarMinScore: number;

  /* ---- estimativa de ganhos (US$ por mil views; nichos podem ter RPM próprio para longos) ---- */
  rpmLongMin: number;
  rpmLongMax: number;
  rpmShortMin: number;
  rpmShortMax: number;

  /* ---- alertas ---- */
  /** 1 liga os alertas de outlier e o resumo semanal. */
  alertsEnabled: number;
  /** Outlier mínimo (× o normal do canal) para gerar alerta. */
  alertMinOutlier: number;
  /** Só vídeos publicados nos últimos N dias. */
  alertMaxAgeDays: number;
  /** 0 = só canais salvos em pastas; 1 = toda a base. */
  alertAllChannels: number;
}

export const DEFAULT_RULES: Readonly<Rules> = Object.freeze({
  shortMaxSec: 180,
  baselineMinAgeHours: 48,
  baselineWindow: 30,
  baselineMinVideos: 3,
  vphMinIntervalHours: 1,
  vphMaxLookbackHours: 72,
  refreshIntervalHours: 24,
  maxVideosPerChannel: 50,
  playlistRecheckDays: 7,
  videoSnapshotMaxVideoAgeDays: 30,
  videoSnapshotRetentionDays: 14,
  dailyQuota: 10_000,
  quotaReserve: 500,
  dailySearchQuota: 100,
  searchQuotaReserve: 5,
  hotMaxAgeDays: 90,
  hotMinOutlier: 5,
  hotIntervalFactor: 0.5,
  coldInactiveDays: 60,
  coldIntervalFactor: 4,
  discoverMaxSubs: 100_000,
  discoverMaxChannelAgeDays: 365,
  discoverMinVideoViews: 10_000,
  discoverMinViewsPerSub: 2,
  discoverIncludeShorts: 0,
  discoverWindowDays: 30,
  discoverPagesPerQuery: 1,
  discoverMaxNewPerQuery: 20,
  discoverQueryIntervalHours: 48,
  discoverMaxQueriesPerRun: 10,
  aiDailyBudgetUsd: 2,
  aiMaxChannelsPerRun: 50,
  aiConcurrency: 3,
  aiThumbnailsPerChannel: 4,
  aiTitleMinOutlier: 2,
  aiReviewMaxConfidence: 0.7,
  rarityRareOutlier: 5,
  rarityEpicOutlier: 15,
  rarityLegendaryOutlier: 30,
  rarityMaxSubs: 100_000,
  schedulerIntervalMinutes: 60,
  extLookups: 1,
  extCacheHours: 6,
  similarMinScore: 0.12,
  // Faixas genéricas e largas; o usuário ajusta com o RPM real dos próprios canais.
  rpmLongMin: 0.25,
  rpmLongMax: 4,
  rpmShortMin: 0.01,
  rpmShortMax: 0.1,
  alertsEnabled: 1,
  alertMinOutlier: 5,
  alertMaxAgeDays: 7,
  alertAllChannels: 0,
});

/** Faixa de RPM padrão a partir das regras. */
export function rulesRpm(rules: Rules): { longMin: number; longMax: number; shortMin: number; shortMax: number } {
  return { longMin: rules.rpmLongMin, longMax: rules.rpmLongMax, shortMin: rules.rpmShortMin, shortMax: rules.rpmShortMax };
}

export type RuleKey = keyof Rules;

export const RULE_KEYS = Object.keys(DEFAULT_RULES) as RuleKey[];

export function isRuleKey(key: string): key is RuleKey {
  return (RULE_KEYS as string[]).includes(key);
}

/** Valida um valor de regra: número finito e não negativo. */
export function parseRuleValue(key: RuleKey, raw: unknown): number {
  const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw.trim()) : raw;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Valor inválido para a regra "${key}": ${String(raw)}`);
  }
  if(["dailyQuota","quotaReserve","dailySearchQuota","searchQuotaReserve"].includes(key)&&(!Number.isSafeInteger(value)||value>2147483647))throw new Error("Cotas e reservas devem ser inteiros até 2.147.483.647.");
  return value;
}

/** Junta os valores salvos com os padrões, ignorando chaves desconhecidas ou valores inválidos. */
export function mergeRules(overrides: Record<string, unknown>): Rules {
  const rules: Rules = { ...DEFAULT_RULES };
  for (const [key, raw] of Object.entries(overrides)) {
    if (!isRuleKey(key)) continue;
    try {
      rules[key] = parseRuleValue(key, raw);
    } catch {
      // valor salvo inválido: mantém o padrão
    }
  }
  return rules;
}
