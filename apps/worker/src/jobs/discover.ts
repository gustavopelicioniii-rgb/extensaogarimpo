import { DAY_MS, ALWAYS_BLOCKED_NICHES, CHANNEL_SEARCH_DEFAULTS, NEW_CHANNEL_MAX_AGE_DAYS, blockedNicheReason, evaluateCandidate, isShort, parseIsoDuration, titleToQuery, type BlockedNiche, type ChannelSearch, type Rules } from "@minerador/core";
import type { Db } from "../db/client";
import { blockedChannelIds } from "../db/blocked-channels";
import { upsertVideos, type VideoRow } from "../db/repo";
import {
  channelsForRelated,
  createRun,
  dueQueries,
  fillChannelNiche,
  setFoundBy,
  finishRun,
  insertCandidates,
  knownChannelIds,
  markQueryRun,
  markSectionsChecked,
  markSimilarSearched,
  recentlyRejectedIds,
  type CandidateRow,
  type QueryRow,
  type RejectionMemory,
  type SimilarSource,
} from "../db/discovery-repo";
import type { VideoSearchParams, YouTubeClient } from "../youtube/client";
import { toChannelRow, toVideoRow } from "../youtube/mappers";
import { QuotaExceededError, type QuotaManager } from "../youtube/quota";
import type { FreeSearch } from "../youtube/ytdlp-search";
import { refreshChannels } from "./refresh";
import { recalcChannel } from "./recalc";
import { audioLanguage, normalizeLanguage, summarizeSignals } from "./channel-signals";

export interface DiscoverContext {
  db: Db;
  yt: YouTubeClient;
  quota: QuotaManager;
  rules: Rules;
  clock?: () => Date;
  log?: (msg: string) => void;
}

export interface DiscoverOptions {
  /** Avalia e registra os candidatos, mas não adiciona canais. */
  dryRun?: boolean;
  /** Sobrescreve discoverMaxNewPerQuery. */
  maxNew?: number;
  search?: ChannelSearch;
  /** Nichos recusados mesmo passando nos filtros (só vale com `search`). */
  exclude?: readonly BlockedNiche[];
  /** Não reavalia quem a mesma rotina recusou há pouco (cada avaliação gasta cerca de 2 unidades). */
  rejectionMemory?: RejectionMemory;
  pilot?: { day: string; language: string; topic: string };
}

export interface DiscoverResult {
  runId: number;
  kind: "search" | "similar" | "related";
  source: string;
  /** A busca/leitura principal chegou a rodar (para marcar a busca salva como executada). */
  searched: boolean;
  videosSeen: number;
  channelsSeen: number;
  added: string[];
  known: number;
  rejected: number;
  skipped: number;
  /** Pulados sem gastar cota: recusados há pouco pela mesma rotina. */
  recentlyRejected: number;
  unitsUsed: number;
  searchCallsUsed: number;
  quotaExhausted: boolean;
  quotaMessage?: string;
}

interface HitVideo {
  videoId: string;
  channelId: string;
  title: string;
  views: number | null;
  durationSec: number | null;
  publishedAt: string;
}

const clockOf = (ctx: DiscoverContext) => ctx.clock ?? (() => new Date());
const languageNames = new Intl.DisplayNames("pt-BR", { type: "language" });

/**
 * Avalia os canais encontrados, registra a decisão de cada um e adiciona os aprovados
 * (com a coleta completa da Story 1.1).
 */
async function evaluateChannels(
  ctx: DiscoverContext,
  runId: number,
  kind: DiscoverResult["kind"],
  channelIds: string[],
  bestVideo: Map<string, HitVideo>,
  nicheFor: (channelId: string) => number | null,
  opts: DiscoverOptions,
  result: DiscoverResult,
  /** Canal da base que levou a este canal (similares e relacionados). */
  foundByFor?: (channelId: string) => string | null,
): Promise<void> {
  const { db, yt, rules } = ctx;
  const now = clockOf(ctx)();
  const log = ctx.log ?? (() => undefined);
  const rows: CandidateRow[] = [];
  const videoFields = (id: string) => {
    const v = bestVideo.get(id);
    return {
      video_id: v?.videoId ?? null,
      video_title: v?.title ?? null,
      video_views: v?.views ?? null,
      video_published_at: v?.publishedAt || null,
    };
  };

  // Canais removidos a pedido do usuário nunca voltam, venha a descoberta de onde vier.
  const banned = await blockedChannelIds(db, channelIds);
  for (const id of banned) {
    rows.push({ channel_id: id, channel_title: null, channel_subs: null, channel_created_at: null, ...videoFields(id), decision: "rejected", reason: "canal bloqueado (removido da base a seu pedido)", score: null });
  }
  channelIds = channelIds.filter((id) => !banned.has(id));
  if (opts.rejectionMemory) {
    // Não grava de novo: repetir a recusa renovaria o prazo e o canal nunca voltaria a ser avaliado.
    const refused = await recentlyRejectedIds(db, channelIds, opts.rejectionMemory, now);
    result.recentlyRejected += refused.size;
    result.channelsSeen += refused.size;
    channelIds = channelIds.filter((id) => !refused.has(id));
  }
  const known = await knownChannelIds(db, channelIds);
  const toEvaluate = opts.search ? channelIds : channelIds.filter((id) => !known.has(id));
  for (const id of opts.search ? [] : known) {
    rows.push({ channel_id: id, channel_title: null, channel_subs: null, channel_created_at: null, ...videoFields(id), decision: "known", reason: "já está na base", score: null });
  }

  const found = new Map((toEvaluate.length ? await yt.channelsByIds(toEvaluate) : []).map((c) => [c.id, toChannelRow(c)]));
  const accepted: { id: string; score: number }[] = [];
  const reviewed = new Map<string, VideoRow[]>();
  let evaluated = 0;
  if (opts.search) log(`Avaliando os filtros de ${toEvaluate.length} canais.`);
  for (const id of toEvaluate) {
    if (opts.search && evaluated > 0 && evaluated % 5 === 0) log(`${evaluated} de ${toEvaluate.length} canais avaliados.`);
    evaluated++;
    const ch = found.get(id);
    if (!ch) {
      rows.push({ channel_id: id, channel_title: null, channel_subs: null, channel_created_at: null, ...videoFields(id), decision: "rejected", reason: "canal não encontrado", score: null });
      continue;
    }
    const v = bestVideo.get(id);
    const base = { channel_id: id, channel_title: ch.title, channel_subs: ch.subs, channel_created_at: ch.created_at_yt, ...videoFields(id) };
    if (opts.search) {
      const match = await evaluateFilteredChannel(ctx, ch, opts.search, now, opts.exclude);
      if (match.ok && match.videos && known.has(id)) reviewed.set(id, match.videos);
      if (match.count > 0) {
        base.video_id = match.best?.video_id ?? null;
        base.video_title = match.best?.title ?? null;
        base.video_views = match.best?.views ?? null;
        base.video_published_at = match.best?.published_at ?? null;
      }
      const confirmedLanguage = match.ok && !match.reason.startsWith("Idioma incerto");
      const score = (confirmedLanguage ? 100_000_000 : 0) + match.count * 1_000_000 + Math.min(match.best?.views ?? 0, 999_999);
      if (match.ok && !known.has(id)) accepted.push({ id, score });
      rows.push({ ...base, score, decision: match.ok ? (known.has(id) ? "known" : "added") : "rejected", reason: match.reason });
      continue;
    }
    const d = evaluateCandidate(
      { subs: ch.subs, subsHidden: ch.subs_hidden, createdAt: ch.created_at_yt ? new Date(ch.created_at_yt) : null },
      v ? { views: v.views, durationSec: v.durationSec } : null,
      rules,
      now,
    );
    if (d.accept) accepted.push({ id, score: d.score });
    rows.push({ ...base, score: d.score, decision: d.accept ? "added" : "rejected", reason: d.reason });
  }

  // Os melhores (mais views por inscrito) primeiro; o resto fica como "skipped".
  accepted.sort((a, b) => b.score - a.score);
  const maxNew = opts.maxNew ?? rules.discoverMaxNewPerQuery;
  const toAdd = opts.dryRun ? [] : accepted.slice(0, maxNew).map((a) => a.id);
  const toAddSet = new Set(toAdd);
  for (const r of rows) {
    if (r.decision !== "added" || toAddSet.has(r.channel_id)) continue;
    r.decision = "skipped";
    const skipped = opts.pilot && maxNew === 0 ? "aprovado na triagem inicial do piloto" : opts.dryRun ? "aprovado (simulação, não adicionado)" : `aprovado, mas passou do limite de ${maxNew} novos`;
    r.reason = r.reason ? `${r.reason} · ${skipped}` : skipped;
  }

  if (toAdd.length) {
    log(`  Adicionando ${toAdd.length} canais novos…`);
    const refreshRules = opts.search ? { ...rules, maxVideosPerChannel: Math.max(rules.maxVideosPerChannel, 50) } : rules;
    const refresh = await refreshChannels({ db, yt, rules: refreshRules, clock: ctx.clock, log }, toAdd, { discoveredVia: kind });
    if (refresh.quotaExhausted) {
      result.quotaExhausted = true;
      result.quotaMessage = refresh.quotaMessage;
    }
    // Com a cota acabando no meio, parte dos canais pode não ter sido gravada.
    const stored = await knownChannelIds(db, toAdd);
    for (const r of rows) {
      if (r.decision === "added" && !stored.has(r.channel_id)) {
        r.decision = "skipped";
        r.reason = "aprovado, mas a cota acabou antes de gravar";
      }
    }
    const added = toAdd.filter((id) => stored.has(id));
    result.added.push(...added);
    // "Seus canais acharam": guarda qual canal da base levou a cada canal novo.
    if (foundByFor) {
      const byFinder = new Map<string, string[]>();
      for (const id of added) {
        const finder = foundByFor(id);
        if (finder && finder !== id) byFinder.set(finder, [...(byFinder.get(finder) ?? []), id]);
      }
      for (const [finder, ids] of byFinder) await setFoundBy(db, ids, finder);
    }
  }

  if (!opts.dryRun && reviewed.size) {
    await upsertVideos(db, [...reviewed.values()].flat(), now, rules.videoSnapshotMaxVideoAgeDays);
    for (const id of reviewed.keys()) await recalcChannel(db, id, rules, now);
  }

  // Nicho da busca para quem ainda não tem (novos e já conhecidos).
  const byNiche = new Map<number, string[]>();
  for (const r of rows) {
    if (r.decision !== "added" && r.decision !== "known") continue;
    const niche = nicheFor(r.channel_id);
    if (niche !== null) byNiche.set(niche, [...(byNiche.get(niche) ?? []), r.channel_id]);
  }
  if (!opts.dryRun) for (const [niche, ids] of byNiche) await fillChannelNiche(db, ids, niche);

  await insertCandidates(db, runId, rows);
  result.channelsSeen += channelIds.length;
  result.known += rows.filter((r) => r.decision === "known").length;
  result.rejected += rows.filter((r) => r.decision === "rejected").length;
  result.skipped += rows.filter((r) => r.decision === "skipped").length;
}

async function withRun(
  ctx: DiscoverContext,
  run: { kind: DiscoverResult["kind"]; source: string; queryId?: number | null },
  opts: DiscoverOptions,
  body: (runId: number, result: DiscoverResult) => Promise<void>,
): Promise<DiscoverResult> {
  const clock = clockOf(ctx);
  const startedAt = clock();
  const usedBefore = ctx.quota.consumed();
  const runId = await createRun(ctx.db, { ...run, dryRun: Boolean(opts.dryRun), startedAt, pilot: opts.pilot });
  const result: DiscoverResult = {
    runId,
    kind: run.kind,
    source: run.source,
    searched: false,
    videosSeen: 0,
    channelsSeen: 0,
    added: [],
    known: 0,
    rejected: 0,
    skipped: 0,
    recentlyRejected: 0,
    unitsUsed: 0,
    searchCallsUsed: 0,
    quotaExhausted: false,
  };
  let error: string | null = null;
  let failure: unknown;
  try {
    await body(runId, result);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    if (e instanceof QuotaExceededError) {
      result.quotaExhausted = true;
      result.quotaMessage = e.message;
    } else {
      failure = e;
    }
  }
  result.unitsUsed = ctx.quota.consumed().general-usedBefore.general;
  result.searchCallsUsed = ctx.quota.consumed().search-usedBefore.search;
  await finishRun(ctx.db, runId, clock(), {
    unitsUsed: result.unitsUsed,
    searchCallsUsed: result.searchCallsUsed,
    videosSeen: result.videosSeen,
    channelsSeen: result.channelsSeen,
    channelsAdded: result.added.length,
    error: error ?? (result.quotaExhausted ? (result.quotaMessage ?? "cota") : null),
  });
  if (failure !== undefined) throw failure;
  return result;
}

export interface SearchSpec {
  kind: "search" | "similar";
  source: string;
  queryId?: number | null;
  nicheId?: number | null;
  params: VideoSearchParams;
  /** Canal de origem (descoberta por similares): não conta como candidato. */
  excludeChannelId?: string;
  /** Canal da base que originou a busca ("Seus canais acharam"). */
  foundBy?: string | null;
  /** Outros termos buscados com os mesmos parâmetros (uma chamada de search.list por termo). */
  extraQueries?: string[];
  /** Busca grátis (yt-dlp) no lugar do search.list: só os IDs dos vídeos, sem gastar cota de buscas. */
  freeSearch?: { run: FreeSearch; max: number };
}

/** Termos de uma busca filtrada: "a | b" vira uma busca por termo (no máximo 3), para nenhum assunto ficar de fora. */
export function searchTerms(query: string): string[] {
  const terms = [...new Set(query.split("|").map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean))];
  return terms.length ? terms.slice(0, 3) : [query.trim()];
}

export function parseChannelSearch(input: unknown): ChannelSearch {
  if (!input || typeof input !== "object") throw new Error("Informe os filtros da busca.");
  const body = input as Record<string, unknown>;
  const query = body.query ?? "";
  if (typeof query !== "string" || query.length > 200) {
    throw new Error("Use até 200 caracteres nas palavras-chave.");
  }
  const integer = (key: "minAgeDays" | "maxAgeDays" | "days" | "minViews" | "minVideos", max: number, min = 1): number => {
    const value = body[key] ?? CHANNEL_SEARCH_DEFAULTS[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw new Error(`Valor de ${key} deve ser um inteiro entre ${min} e ${max}.`);
    }
    return value;
  };
  if (body.requireEvidence !== undefined && typeof body.requireEvidence !== "boolean") {
    throw new Error("O filtro de evidência deve ser verdadeiro ou falso.");
  }
  const rawLanguage = body.language ?? "";
  if (typeof rawLanguage !== "string") throw new Error("Informe um código de idioma, como pt, en, ru ou de.");
  const language = rawLanguage.trim() ? normalizeLanguage(rawLanguage) : "";
  if (language === null) throw new Error("Código de idioma inválido. Use, por exemplo, pt, en, ru ou de.");
  if (!query.trim() && !language) throw new Error("Digite palavras-chave ou escolha um idioma.");
  if (body.includeUncertainLanguage !== undefined && typeof body.includeUncertainLanguage !== "boolean") {
    throw new Error("Opção de idioma incerto inválida.");
  }
  const rawRegion = body.region ?? "";
  if (typeof rawRegion !== "string" || !/^(?:[a-z]{2})?$/i.test(rawRegion.trim())) {
    throw new Error("Informe uma região com duas letras, como BR ou US.");
  }
  const subscribers = (value: unknown): number | null => {
    if (value === null || value === undefined) return null;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      throw new Error("Informe uma quantidade inteira de inscritos, igual ou maior que zero.");
    }
    return value;
  };
  const minAgeDays = integer("minAgeDays", 3650, 0);
  const maxAgeDays = integer("maxAgeDays", 3650);
  const minSubs = subscribers(body.minSubs);
  const maxSubs = subscribers(body.maxSubs);
  if (minAgeDays > maxAgeDays) throw new Error("A idade mínima do canal deve ser menor ou igual à máxima.");
  if (minSubs !== null && maxSubs !== null && minSubs > maxSubs) {
    throw new Error("O mínimo de inscritos deve ser menor ou igual ao máximo.");
  }
  return {
    query: query.trim(),
    language,
    region: rawRegion.trim().toUpperCase(),
    minAgeDays,
    maxAgeDays,
    minSubs,
    maxSubs,
    days: integer("days", 365),
    minViews: integer("minViews", 1_000_000_000),
    minVideos: integer("minVideos", 20),
    requireEvidence: body.requireEvidence === true,
    includeUncertainLanguage: body.includeUncertainLanguage === true,
  };
}

async function evaluateFilteredChannel(ctx: DiscoverContext, channel: ReturnType<typeof toChannelRow>, filters: ChannelSearch, now: Date, exclude: readonly BlockedNiche[] = []) {
  const created = Date.parse(channel.created_at_yt ?? "");
  const age = Math.floor((now.getTime() - created) / DAY_MS);
  if (!Number.isFinite(age) || age < 0) return { ok: false, count: 0, reason: "idade do canal desconhecida" };
  if (age < filters.minAgeDays || age > filters.maxAgeDays) {
    return { ok: false, count: 0, reason: `canal com ${age} dias, fora da faixa de ${filters.minAgeDays} a ${filters.maxAgeDays} dias` };
  }
  if (filters.minSubs !== null || filters.maxSubs !== null) {
    const subs = channel.subs_hidden ? null : channel.subs;
    if (subs === null) return { ok: false, count: 0, reason: "número de inscritos oculto ou indisponível" };
    if (subs < (filters.minSubs ?? 0) || subs > (filters.maxSubs ?? Infinity)) {
      return { ok: false, count: 0, reason: `${subs.toLocaleString("pt-BR")} inscritos, fora da faixa selecionada` };
    }
  }
  if (!channel.uploads_playlist_id) return { ok: false, count: 0, reason: "lista de vídeos indisponível" };
  const ids = await ctx.yt.playlistVideoIds(channel.uploads_playlist_id, 50);
  const videos = (await ctx.yt.videosByIds(ids)).flatMap((video) => {
    const row = toVideoRow(video, ctx.rules);
    return row && row.channel_id === channel.channel_id && !row.live_status && Date.parse(row.published_at) <= now.getTime() ? [row] : [];
  });
  {
    const niches = [...new Set([...ALWAYS_BLOCKED_NICHES, ...exclude])];
    const blocked = blockedNicheReason({ channelTitle: channel.title, subs: channel.subs_hidden ? null : channel.subs, videos }, niches);
    if (blocked) return { ok: false, count: 0, reason: blocked };
  }
  const signals = summarizeSignals(videos, channel.channel_id);
  const uncertain = Boolean(filters.language && !signals.language && filters.includeUncertainLanguage
    && Object.keys(signals.audioCounts).every((code) => code === filters.language));
  if (filters.language && signals.language !== filters.language && !uncertain) {
    return { ok: false, count: 0, reason: signals.language ? `idioma de áudio ${signals.language} diferente de ${filters.language}` : "idioma incerto" };
  }
  const cutoff = now.getTime() - filters.days * DAY_MS;
  const hits = videos
    .filter((v) => {
      const audio = audioLanguage(v);
      return (!filters.language || audio === filters.language || (uncertain && !audio))
        && !v.is_short && Date.parse(v.published_at) >= cutoff && (v.views ?? 0) >= filters.minViews;
    })
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
  const count = hits.length;
  const best = hits[0];
  const languageLabel = filters.language && !uncertain ? ` com áudio em ${languageNames.of(filters.language)}` : "";
  if (count < filters.minVideos) return { ok: false, count, best, reason: `${count} de ${filters.minVideos} vídeos${languageLabel} atingiram o mínimo` };
  if (filters.requireEvidence && !signals.evidence.length) return { ok: false, count, best, reason: "sem evidência pública na amostra" };
  const evidenceCount = signals.evidence.length;
  const evidenceLabel = evidenceCount === 1 ? "tipo de evidência" : "tipos de evidência";
  const hitsLabel = count === 1 ? `vídeo${languageLabel} atingiu` : `vídeos${languageLabel} atingiram`;
  const reason = `${count} ${hitsLabel} o mínimo em ${filters.days} dias · ${evidenceCount} ${evidenceLabel}`;
  return { ok: true, count, best, videos, reason: uncertain ? `Idioma incerto · ${reason}` : reason };
}

export function discoverFiltered(ctx: DiscoverContext, filters: ChannelSearch, opts: DiscoverOptions = {}) {
  const [first, ...rest] = searchTerms(filters.query);
  ctx.log?.(rest.length ? `Buscando vídeos no YouTube (${rest.length + 1} termos).` : "Buscando vídeos no YouTube.");
  return discoverBySearch(ctx, {
    kind: "search",
    source: `Busca de canais · ${filters.language || "todos os idiomas"} · ${filters.query || "sem palavras-chave"}`,
    extraQueries: rest,
    params: {
      q: first ?? "",
      // Na ordem de relevância o YouTube devolve quase só canais antigos. Quando a idade do canal é limitada,
      // a ordem por data traz bem mais canais novos (medido em 30/11/2026 com cerca de 40 canais: até 90 dias,
      // 0 contra 3; até um ano, 1 contra 10). Vale até a idade de "canal novo" (3 anos).
      order: filters.maxAgeDays <= NEW_CHANNEL_MAX_AGE_DAYS ? "date" : "relevance",
      publishedAfter: new Date(clockOf(ctx)().getTime() - filters.days * DAY_MS),
      regionCode: filters.region || null,
      relevanceLanguage: filters.language || null,
      pages: 1,
    },
  }, { ...opts, search: filters });
}

/** search.list → videos.list → channels.list → filtro → adiciona os aprovados. */
export async function discoverBySearch(ctx: DiscoverContext, spec: SearchSpec, opts: DiscoverOptions = {}): Promise<DiscoverResult> {
  return withRun(ctx, { kind: spec.kind, source: spec.source, queryId: spec.queryId }, opts, async (runId, result) => {
    const search = async (q: string) => spec.freeSearch
      ? (await spec.freeSearch.run(q, spec.freeSearch.max)).map((videoId) => ({ videoId, channelId: "" }))
      : ctx.yt.searchVideos({ ...spec.params, q });
    const hits = await search(spec.params.q);
    for (const q of spec.extraQueries ?? []) hits.push(...(await search(q)));
    result.searched = true;
    const videos = await ctx.yt.videosByIds(hits.map((h) => h.videoId));
    result.videosSeen = videos.length;

    const includeShorts = Boolean(ctx.rules.discoverIncludeShorts);
    const best = new Map<string, HitVideo>();
    for (const v of videos) {
      const s = v.snippet;
      if (!s || s.channelId === spec.excludeChannelId) continue;
      const hit: HitVideo = {
        videoId: v.id,
        channelId: s.channelId,
        title: s.title,
        views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : null,
        durationSec: parseIsoDuration(v.contentDetails?.duration),
        publishedAt: s.publishedAt,
      };
      const cur = best.get(hit.channelId);
      const rank = (x: HitVideo) => (!includeShorts && isShort(x.durationSec, ctx.rules) ? -1 : (x.views ?? 0));
      if (!cur || rank(hit) > rank(cur)) best.set(hit.channelId, hit);
    }
    if (opts.pilot) {
      for (const hit of hits) {
        if (!hit.channelId || hit.channelId === spec.excludeChannelId || best.has(hit.channelId)) continue;
        // Preserva a origem mesmo quando os detalhes do vídeo ficaram indisponíveis.
        best.set(hit.channelId, { videoId: hit.videoId, channelId: hit.channelId,
          title: "", views: null, durationSec: null, publishedAt: "" });
      }
    }
    const nicheId = spec.nicheId ?? null;
    const finder = spec.foundBy ?? null;
    await evaluateChannels(ctx, runId, spec.kind, [...best.keys()], best, () => nicheId, opts, result, () => finder);
  });
}

/** Executa as buscas salvas vencidas (ou as informadas), parando se a cota acabar. */
export async function runQueries(
  ctx: DiscoverContext,
  opts: DiscoverOptions & { limit?: number; queries?: QueryRow[] } = {},
): Promise<DiscoverResult[]> {
  const { rules } = ctx;
  const now = clockOf(ctx)();
  const queries =
    opts.queries ??
    (await dueQueries(ctx.db, new Date(now.getTime() - rules.discoverQueryIntervalHours * 3_600_000), opts.limit ?? rules.discoverMaxQueriesPerRun));

  const results: DiscoverResult[] = [];
  for (const q of queries) {
    ctx.log?.(`Busca #${q.id} "${q.query}"${q.niche_name ? ` [${q.niche_name}]` : ""}`);
    const days = q.published_within_days ?? rules.discoverWindowDays;
    const res = await discoverBySearch(
      ctx,
      {
        kind: "search",
        source: q.query,
        queryId: q.id,
        nicheId: q.niche_id,
        params: {
          q: q.query,
          publishedAfter: new Date(now.getTime() - days * DAY_MS),
          regionCode: q.region_code,
          relevanceLanguage: q.language,
          videoDuration: q.video_duration,
          pages: rules.discoverPagesPerQuery,
        },
      },
      opts,
    );
    results.push(res);
    if (res.searched && !opts.dryRun) await markQueryRun(ctx.db, q.id, clockOf(ctx)(), res.added.length);
    if (res.quotaExhausted) break;
  }
  return results;
}

/** Usa o título de vídeos que estouraram como busca, para achar quem faz o mesmo tema. */
export async function discoverSimilar(ctx: DiscoverContext, sources: SimilarSource[], opts: DiscoverOptions = {}): Promise<DiscoverResult[]> {
  const now = clockOf(ctx)();
  const results: DiscoverResult[] = [];
  for (const src of sources) {
    const q = titleToQuery(src.title);
    if (!q) continue;
    ctx.log?.(`Similares de "${src.title}" → busca "${q}"`);
    const res = await discoverBySearch(
      ctx,
      {
        kind: "similar",
        source: `${src.video_id}: ${q}`,
        nicheId: src.niche_id,
        excludeChannelId: src.channel_id,
        foundBy: src.channel_id,
        params: {
          q,
          publishedAfter: new Date(now.getTime() - ctx.rules.discoverWindowDays * DAY_MS),
          relevanceLanguage: src.default_audio_language?.slice(0, 2) ?? null,
          pages: 1,
        },
      },
      opts,
    );
    results.push(res);
    if (res.searched && !opts.dryRun) await markSimilarSearched(ctx.db, src.video_id, clockOf(ctx)());
    if (res.quotaExhausted) break;
  }
  return results;
}

/** Lê as seções de canais em destaque dos canais da base (1 unidade por canal). */
export async function discoverRelated(ctx: DiscoverContext, limit: number, opts: DiscoverOptions = {}): Promise<DiscoverResult> {
  const now = clockOf(ctx)();
  const sources = await channelsForRelated(ctx.db, new Date(now.getTime() - 30 * DAY_MS), limit);
  return discoverRelatedFrom(ctx, sources, opts);
}

/** Canais destacados pelos canais informados (1 unidade por canal). */
export async function discoverRelatedFrom(
  ctx: DiscoverContext,
  sources: { channel_id: string; niche_id: number | null }[],
  opts: DiscoverOptions = {},
  label = `${sources.length} canais da base`,
): Promise<DiscoverResult> {
  return withRun(ctx, { kind: "related", source: label }, opts, async (runId, result) => {
    const nicheOf = new Map<string, number | null>();
    const finderOf = new Map<string, string>();
    try {
      for (const src of sources) {
        const ids = await ctx.yt.channelSectionChannelIds(src.channel_id);
        if (!opts.dryRun) await markSectionsChecked(ctx.db, src.channel_id, clockOf(ctx)());
        for (const id of ids) {
          if (nicheOf.has(id)) continue;
          nicheOf.set(id, src.niche_id);
          finderOf.set(id, src.channel_id);
        }
        result.searched = true;
      }
    } finally {
      // Mesmo se a cota acabar no meio, avalia o que já foi encontrado.
      if (nicheOf.size) {
        await evaluateChannels(ctx, runId, "related", [...nicheOf.keys()], new Map(), (id) => nicheOf.get(id) ?? null, opts, result, (id) => finderOf.get(id) ?? null).catch(
          (e: unknown) => {
            if (!(e instanceof QuotaExceededError)) throw e;
            result.quotaExhausted = true;
            result.quotaMessage = e.message;
          },
        );
      }
    }
  });
}

/** Origem das execuções de repescagem (usada para não reavaliar o mesmo canal duas vezes). */
export const RESCUE_SOURCE = "Repescagem";

export interface RescueOptions extends DiscoverOptions {
  /** Quantos candidatos reavaliar nesta rodada. */
  limit?: number;
  /** Views mínimas do vídeo que fez o canal aparecer na busca original. */
  minSeenViews?: number;
  /** Inscritos máximos registrados quando o canal apareceu (corta marcas e celebridades sem gastar cota). */
  maxSeenSubs?: number | null;
  retry?: boolean;
  /** Canais por lote (cada lote vira uma execução no histórico). */
  batchSize?: number;
}

export interface RescueFilter {
  minSeenViews: number;
  limit: number;
  /** Idade máxima do canal pela data de criação já registrada. */
  maxAgeDays?: number | null;
  maxSubs?: number | null;
  /** Inclui quem já passou por uma repescagem (ex.: depois de afrouxar os filtros). */
  retry?: boolean;
  now?: Date;
}

/** Candidatos já rejeitados, fora da base e ainda não repescados, do mais visto ao menos visto. */
export async function rescueCandidates(db: Db, f: RescueFilter) {
  const createdAfter = f.maxAgeDays ? new Date((f.now ?? new Date()).getTime() - f.maxAgeDays * DAY_MS).toISOString() : null;
  const { rows } = await db.query<{ channel_id: string; niche_id: number | null }>(
    `with seen as (
       select distinct on (d.channel_id) d.channel_id, d.video_views, d.channel_subs, d.channel_created_at, q.niche_id
       from discovery_candidates d
       join discovery_runs r on r.id = d.run_id
       left join discovery_queries q on q.id = r.query_id
       where d.decision = 'rejected'
          or (d.decision = 'skipped' and (r.pilot_day is not null or r.source like 'Triagem de semelhantes%')
            and r.started_at >= $7::timestamptz - interval '30 days')
       order by d.channel_id, d.video_views desc nulls last, r.started_at desc
     )
     select s.channel_id, s.niche_id from seen s
     where coalesce(s.video_views, 0) >= $1
       and ($4::timestamptz is null or s.channel_created_at >= $4::timestamptz)
       and ($5::bigint is null or coalesce(s.channel_subs, 0) <= $5::bigint)
       and s.channel_id not in (select channel_id from channels)
       and s.channel_id not in (select channel_id from lookalike_dismissed)
       and ($6::boolean or s.channel_id not in (
         select d.channel_id from discovery_candidates d join discovery_runs r on r.id = d.run_id
         where r.source like $3 || '%' and not r.dry_run
       ))
     order by s.video_views desc nulls last, s.channel_id
     limit $2`,
    [f.minSeenViews, f.limit, RESCUE_SOURCE, createdAfter, f.maxSubs ?? null, Boolean(f.retry), (f.now ?? new Date()).toISOString()],
  );
  return rows;
}

/**
 * Repescagem: reavalia, com filtros novos, canais que já apareceram em buscas e foram rejeitados.
 * Não usa search.list (100 unidades); custa ~2 unidades por canal, mais a coleta dos aprovados.
 */
export async function discoverRescue(ctx: DiscoverContext, filters: ChannelSearch, opts: RescueOptions = {}): Promise<DiscoverResult[]> {
  const limit = opts.limit ?? 100;
  const batchSize = Math.max(1, opts.batchSize ?? 50);
  const candidates = await rescueCandidates(ctx.db, {
    minSeenViews: opts.minSeenViews ?? 0,
    limit,
    maxAgeDays: filters.maxAgeDays,
    maxSubs: opts.maxSeenSubs ?? null,
    retry: opts.retry,
    now: clockOf(ctx)(),
  });
  ctx.log?.(`${candidates.length} canais rejeitados antes serão reavaliados.`);
  const results: DiscoverResult[] = [];
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const niche = new Map(batch.map((c) => [c.channel_id, c.niche_id]));
    const label = `${RESCUE_SOURCE} · lote ${i / batchSize + 1} · ${batch.length} canais · até ${filters.maxAgeDays} dias`;
    const r = await withRun(ctx, { kind: "search", source: label }, opts, async (runId, result) => {
      result.searched = true;
      await evaluateChannels(ctx, runId, "search", batch.map((c) => c.channel_id), new Map(), (id) => niche.get(id) ?? null, { ...opts, search: filters, maxNew: opts.maxNew ?? batch.length }, result);
    });
    results.push(r);
    ctx.log?.(`Lote ${i / batchSize + 1}: ${r.added.length} adicionados, ${r.rejected} rejeitados, ${r.unitsUsed} unidades.`);
    if (r.quotaExhausted) break;
  }
  return results;
}
