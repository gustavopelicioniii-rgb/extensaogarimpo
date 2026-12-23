/**
 * Caça diária de documentários (roda no PC, agendada no Windows): gasta a cota do dia procurando canais e
 * vídeos de documentário em seis idiomas. Cada termo vira uma busca; os canais que passam nos filtros entram
 * na base já com os vídeos coletados e, no fim, são classificados pela IA local. Rodar de novo no mesmo
 * dia continua de onde parou, sem repetir termos.
 */
import { DAY_MS, HUNT_LANGUAGE_LABEL, HUNT_REGION, huntQueries, isHuntLanguage, type ChannelSearch, type HuntDay, type HuntLanguage, type HuntQuery, type HuntSeed, type HuntStatus, type BlockedNiche } from "@minerador/core";
import type { Db } from "../db/client";
import { QuotaExceededError, quotaDay } from "../youtube/quota";
import { classifyChannels, type AiContext } from "./classify";
import { discoverBySearch, discoverRelatedFrom, type DiscoverContext } from "./discover";
import { refreshChannels } from "./refresh";
import { FreeSearchThrottled, type FreeSearch } from "../youtube/ytdlp-search";
import { listDueChannels } from "../db/repo";

/** Nome mantido para a retomada e o histórico continuarem encontrando as execuções antigas. */
export const HUNT_SOURCE = "Caça documentários";
/** Buscas deixadas para o radar e a pesquisa do painel no mesmo dia. */
export const HUNT_SEARCH_RESERVE = 5;
/** Unidades gerais deixadas para a atualização diária da nuvem (6h UTC) e para o uso do painel. */
export const HUNT_GENERAL_RESERVE = 1500;
const MAX_NEW_PER_SEARCH = 10;
/** Quem a caça recusou só é reavaliado depois deste prazo: antes disso, a resposta quase nunca muda. */
export const HUNT_REJECTION_DAYS = 7;
/** Termos no plano do dia: com a busca grátis, a caça passa bem das ~90 buscas da cota. */
const PLAN_SIZE = 400;
/** Vídeos lidos por busca grátis (a mesma página de 50 da API). */
const FREE_SEARCH_RESULTS = 50;
/** Pausa entre buscas grátis, para não sobrecarregar o YouTube. */
export const FREE_SEARCH_PAUSE_MS = 5_000;
/** Nichos que a caça recusa (pedido de 01/12/2026: foco em histórias e animação 2D). */
export const HUNT_EXCLUDE: readonly BlockedNiche[] = ["react", "music", "movies", "drama"];

/**
 * Tempo máximo de classificação por execução: com a IA local (1 a 2 minutos por canal), a fila inteira
 * levaria horas e atravessaria a execução seguinte. O que sobrar fica para o próximo dia.
 */
export const HUNT_CLASSIFY_BUDGET_MS = 2 * 3_600_000;

export interface HuntOptions {
  maxSearches?: number;
  classifyBudgetMs?: number;
  /** Etapa 2 sem buscas (destacados e atualização). Padrão: ligada. */
  phaseTwo?: boolean;
  classify?: boolean;
  aiFactory?: () => Promise<AiContext | null>;
  /** Busca grátis pelo yt-dlp para os termos que sobram depois da cota de buscas. Sem ela, só a API. */
  freeSearch?: FreeSearch;
  maxFreeSearches?: number;
  freeSearchPauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface HuntResult {
  day: string;
  planned: number;
  searches: number;
  skippedDone: number;
  added: string[];
  rejected: number;
  /** Pulados sem gastar cota por terem sido recusados há pouco. */
  recentlyRejected: number;
  failures: number;
  unitsUsed: number;
  searchCallsUsed: number;
  classified: number;
  stoppedBy: "plano concluído" | "cota de buscas" | "cota geral" | "limite pedido";
  /** Buscas grátis (yt-dlp) feitas depois da cota de buscas, e por que pararam. */
  freeSearches: number;
  freeAdded: number;
  freeStoppedBy: "desligada" | "plano concluído" | "cota geral" | "YouTube pediu pausa" | "limite pedido" | "falhas seguidas";
  /** Etapa 2 (sem buscas): canais destacados lidos e canais de documentário atualizados. */
  relatedChecked: number;
  refreshed: number;
}

/** Filtros da caça: canais de até 3 anos com 2 vídeos de 20 mil views nos últimos 90 dias. */
export function huntFilters(language: HuntLanguage | "", query: string): ChannelSearch {
  return {
    query,
    language,
    region: "",
    minAgeDays: 0,
    maxAgeDays: 1095,
    minSubs: null,
    maxSubs: null,
    days: 90,
    minViews: 20_000,
    minVideos: 2,
    requireEvidence: false,
    // Documentários muitas vezes não declaram o idioma do áudio.
    includeUncertainLanguage: true,
  };
}

/**
 * Canais do foco da caça na base: documentário, histórias ou animação (formato ou descrição), ou nicho de
 * história/histórias. "História" solta na descrição não basta: muitos canais de games e música usam a palavra.
 * Canais com nome de música ou react ficam de fora, para não virarem referência.
 */
const DOC_CHANNELS_SQL = `
  select c.channel_id from channels c left join niches n on n.id = c.niche_id
  where c.status = 'active'
    and c.title !~* '(m[uú]sic|musik|музык|lo-?fi|playlist|react|reage|reacci|реакц)'
    -- Novelas, dramas narrados e filmes não servem de semente: puxavam termos como "Empresário Abandonou Namorada".
    and c.title !~* '(novela|drama|драм|film|movie|cine|pel[ií]cul|кино|фильм|сериал)'
    and concat_ws(' ', c.content_format, c.subniche) !~* '(drama|novela|filme|film|movie|pel[ií]cula|minissérie|série|serie|кино|фильм|сериал|bilion|milion|sogra|traição)'
    and (concat_ws(' ', c.content_format, c.description) ~* '(documentar|documental|dokument|документальн|animad|animat|animiert|анимац|мультфильм|stickman|cartoon|desenho animado|dibujos animados|cartone animato)'
         or concat_ws(' ', n.name, c.subniche) ~* '(document|history|histór|histori|geschicht|storia|storie|stories|cuento|conto|contos|relato|märchen|fiab|сказк|истори|anima|анимац|mitolog|mytholog|terror|horror)')`;

/** Vídeos que mais estouraram nos canais de documentário da base, por idioma do áudio. */
async function loadSeeds(db: Db, now: Date): Promise<HuntSeed[]> {
  const { rows } = await db.query<{ channel_id: string; title: string; language: string }>(
    `with docs as (${DOC_CHANNELS_SQL}
     ), best as (
       select distinct on (v.channel_id) v.channel_id, v.title,
              split_part(replace(lower(coalesce(v.default_audio_language, '')), '_', '-'), '-', 1) as language, v.outlier
       from videos v join docs using (channel_id)
       where not v.is_short and v.live_status is null and v.published_at >= $1::timestamptz - interval '120 days'
       order by v.channel_id, v.outlier desc nulls last, v.views desc nulls last
     )
     select channel_id, title, language from best order by outlier desc nulls last limit 120`,
    [now.toISOString()],
  );
  return rows.flatMap((r) => (isHuntLanguage(r.language) ? [{ channelId: r.channel_id, title: r.title, language: r.language }] : []));
}

/**
 * Termos já buscados no mesmo dia da cota (Pacífico), para retomar sem repetir. Uma janela de 24 horas
 * pegava a caça da tarde anterior e esvaziava o plano do dia seguinte.
 */
async function doneToday(db: Db, now: Date, day: string): Promise<Set<string>> {
  const { rows } = await db.query<{ source: string; started_at: Date | string }>(
    "select source, started_at from discovery_runs where source like $1 and started_at >= $2",
    [`${HUNT_SOURCE} · %`, new Date(now.getTime() - DAY_MS - 3 * 3_600_000).toISOString()],
  );
  return new Set(rows.filter((r) => quotaDay(new Date(r.started_at)) === day).map((r) => r.source));
}

const rejectionMemory = (scope: string) => ({ days: HUNT_REJECTION_DAYS, family: `${HUNT_SOURCE} · `, scope: `${HUNT_SOURCE} · ${scope} · ` });
const sourceOf = (q: HuntQuery) => `${HUNT_SOURCE} · ${q.language} · ${q.query}`;

export async function huntDocumentaries(ctx: DiscoverContext, opts: HuntOptions = {}): Promise<HuntResult> {
  const log = ctx.log ?? (() => undefined);
  const clock = ctx.clock ?? (() => new Date());
  const now = clock();
  const status = await ctx.quota.status();
  const before = ctx.quota.consumed();
  const result: HuntResult = {
    day: status.day, planned: 0, searches: 0, skippedDone: 0, added: [], rejected: 0, recentlyRejected: 0, failures: 0,
    unitsUsed: 0, searchCallsUsed: 0, classified: 0, stoppedBy: "plano concluído", relatedChecked: 0, refreshed: 0,
    freeSearches: 0, freeAdded: 0, freeStoppedBy: "desligada",
  };
  const searchBudget = Math.max(0, status.search.available - HUNT_SEARCH_RESERVE);
  const limit = Math.min(searchBudget, opts.maxSearches ?? Number.POSITIVE_INFINITY);
  const done = await doneToday(ctx.db, now, status.day);
  const plan = huntQueries(status.day, await loadSeeds(ctx.db, now), PLAN_SIZE).filter((q) => {
    if (!done.has(sourceOf(q))) return true;
    result.skippedDone++;
    return false;
  });
  result.planned = Math.min(plan.length, limit);
  log(`Caça diária (histórias, documentários e animação 2D) · dia ${status.day} (Pacífico) · ${status.search.available} buscas e ${status.available.toLocaleString("pt-BR")} unidades disponíveis.`);
  log(`${result.planned} buscas pela API planejadas${opts.freeSearch ? ` e até ${Math.max(0, plan.length - result.planned)} grátis pelo yt-dlp` : ""}${result.skippedDone ? ` · ${result.skippedDone} já feitas hoje` : ""} · reserva de ${HUNT_SEARCH_RESERVE} buscas e ${HUNT_GENERAL_RESERVE.toLocaleString("pt-BR")} unidades.`);
  if (!limit) result.stoppedBy = searchBudget ? "limite pedido" : "cota de buscas";

  for (const q of plan) {
    if (result.searches >= limit) {
      result.stoppedBy = limit < searchBudget ? "limite pedido" : "cota de buscas";
      break;
    }
    if ((await ctx.quota.status()).available < HUNT_GENERAL_RESERVE) {
      result.stoppedBy = "cota geral";
      break;
    }
    result.searches++;
    const tag = `[${result.searches}/${result.planned}] ${HUNT_LANGUAGE_LABEL[q.language]} · "${q.query}"`;
    try {
      const r = await discoverBySearch(
        ctx,
        {
          kind: q.seedId ? "similar" : "search",
          source: sourceOf(q),
          ...(q.seedId ? { excludeChannelId: q.seedId, foundBy: q.seedId } : {}),
          params: { q: q.query, pages: 1, relevanceLanguage: q.language, regionCode: HUNT_REGION[q.language], order: "relevance", publishedAfter: new Date(now.getTime() - 90 * DAY_MS) },
        },
        { search: huntFilters(q.language, q.query), maxNew: MAX_NEW_PER_SEARCH, exclude: HUNT_EXCLUDE, rejectionMemory: rejectionMemory(q.language) },
      );
      result.added.push(...r.added);
      result.rejected += r.rejected;
      result.recentlyRejected += r.recentlyRejected;
      log(`${tag}: ${r.videosSeen} vídeos, ${r.channelsSeen} canais, ${r.added.length} ${r.added.length === 1 ? "novo" : "novos"} na base.`);
      for (const c of await channelNames(ctx.db, r.added)) log(`  + ${c}`);
      if (r.quotaExhausted) {
        result.stoppedBy = /busca/i.test(r.quotaMessage ?? "") ? "cota de buscas" : "cota geral";
        break;
      }
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        result.stoppedBy = /busca/i.test(error.message) ? "cota de buscas" : "cota geral";
        break;
      }
      // Rede ou banco: perde só este termo; amanhã ele volta ao plano.
      result.failures++;
      log(`${tag}: falhou (${(error as Error).message}). Seguindo.`);
    }
  }

  const afterSearches = ctx.quota.consumed();
  log(`Buscas encerradas (${result.stoppedBy}): ${result.searches} termos, ${result.added.length} canais novos, ${result.rejected} fora dos filtros, ${result.recentlyRejected} pulados por recusa recente, ${(afterSearches.general - before.general).toLocaleString("pt-BR")} unidades e ${afterSearches.search - before.search} buscas gastas.`);

  // Etapa 1b: os termos que a cota de buscas não alcançou seguem pela busca grátis (yt-dlp). A API só confere
  // os vídeos e canais achados (~2 unidades por canal), até a reserva da cota geral.
  if (opts.freeSearch && result.stoppedBy !== "cota geral") {
    await freeSearchPhase(ctx, plan.slice(result.searches), opts, opts.freeSearch, now, result, log);
  }

  // Etapa 2: as buscas acabam bem antes da cota geral (cada uma gasta ~45 unidades). O resto vai para
  // ler os canais que os documentários da base destacam, atualizar os vídeos deles e, por fim, a base inteira.
  if (opts.phaseTwo !== false && result.stoppedBy !== "cota geral" && result.stoppedBy !== "limite pedido") await phaseTwo(ctx, now, result, log);

  const after = ctx.quota.consumed();
  result.unitsUsed = after.general - before.general;
  result.searchCallsUsed = after.search - before.search;
  log(`Caça encerrada: ${result.added.length} canais novos, ${result.refreshed} canais atualizados, ${result.unitsUsed.toLocaleString("pt-BR")} unidades e ${result.searchCallsUsed} buscas gastas.`);

  if (opts.classify !== false) {
    // Os novos de hoje primeiro; sobrando tempo, os documentários da base que ainda não foram classificados.
    const queue = [...new Set([...result.added, ...(await unclassifiedDocs(ctx.db))])];
    if (queue.length) result.classified = await classifyNew(queue, opts.aiFactory, log, opts.classifyBudgetMs ?? HUNT_CLASSIFY_BUDGET_MS);
  }
  return result;
}

async function freeSearchPhase(ctx: DiscoverContext, queue: HuntQuery[], opts: HuntOptions, run: FreeSearch, now: Date, result: HuntResult, log: (m: string) => void) {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pause = opts.freeSearchPauseMs ?? FREE_SEARCH_PAUSE_MS;
  const max = Math.min(queue.length, opts.maxFreeSearches ?? Number.POSITIVE_INFINITY);
  const before = ctx.quota.consumed();
  const addedBefore = result.added.length;
  let failuresInRow = 0;
  result.freeStoppedBy = "plano concluído";
  if (!queue.length) return;
  log(`Busca grátis (yt-dlp): ${max} termos na fila, pausa de ${Math.round(pause / 1000)} s entre eles.`);
  for (const q of queue) {
    if (result.freeSearches >= max) {
      result.freeStoppedBy = max < queue.length ? "limite pedido" : "plano concluído";
      break;
    }
    if ((await ctx.quota.status()).available < HUNT_GENERAL_RESERVE) {
      result.freeStoppedBy = "cota geral";
      break;
    }
    if (result.freeSearches > 0) await sleep(pause);
    result.freeSearches++;
    const tag = `[grátis ${result.freeSearches}/${max}] ${HUNT_LANGUAGE_LABEL[q.language]} · "${q.query}"`;
    try {
      const r = await discoverBySearch(
        ctx,
        {
          kind: q.seedId ? "similar" : "search",
          source: sourceOf(q),
          ...(q.seedId ? { excludeChannelId: q.seedId, foundBy: q.seedId } : {}),
          params: { q: q.query, pages: 1, relevanceLanguage: q.language, regionCode: HUNT_REGION[q.language], order: "relevance", publishedAfter: new Date(now.getTime() - 90 * DAY_MS) },
          freeSearch: { run, max: FREE_SEARCH_RESULTS },
        },
        { search: huntFilters(q.language, q.query), maxNew: MAX_NEW_PER_SEARCH, exclude: HUNT_EXCLUDE, rejectionMemory: rejectionMemory(q.language) },
      );
      failuresInRow = 0;
      result.added.push(...r.added);
      result.rejected += r.rejected;
      result.recentlyRejected += r.recentlyRejected;
      log(`${tag}: ${r.videosSeen} vídeos, ${r.channelsSeen} canais, ${r.added.length} ${r.added.length === 1 ? "novo" : "novos"} na base.`);
      for (const c of await channelNames(ctx.db, r.added)) log(`  + ${c}`);
      if (r.quotaExhausted) {
        result.freeStoppedBy = "cota geral";
        break;
      }
    } catch (error) {
      if (error instanceof FreeSearchThrottled) {
        result.freeStoppedBy = "YouTube pediu pausa";
        log(`${tag}: o YouTube pediu para ir mais devagar. Busca grátis encerrada por hoje.`);
        break;
      }
      if (error instanceof QuotaExceededError) {
        result.freeStoppedBy = "cota geral";
        break;
      }
      result.failures++;
      log(`${tag}: falhou (${(error as Error).message}). Seguindo.`);
      if (++failuresInRow >= 3) {
        result.freeStoppedBy = "falhas seguidas";
        log("Busca grátis encerrada: 3 falhas seguidas.");
        break;
      }
    }
  }
  const after = ctx.quota.consumed();
  result.freeAdded = result.added.length - addedBefore;
  log(`Busca grátis encerrada (${result.freeStoppedBy}): ${result.freeSearches} termos, ${result.freeAdded} canais novos, ${(after.general - before.general).toLocaleString("pt-BR")} unidades gastas.`);
}

const generalLeft = async (ctx: DiscoverContext) => (await ctx.quota.status()).available - HUNT_GENERAL_RESERVE;

async function phaseTwo(ctx: DiscoverContext, now: Date, result: HuntResult, log: (m: string) => void) {
  // 2a. Canais destacados pelos documentários da base, começando pelos nunca lidos.
  for (let round = 0; round < 20 && (await generalLeft(ctx)) > 200; round++) {
    const { rows } = await ctx.db.query<{ channel_id: string; niche_id: number | null }>(
      `select c.channel_id, c.niche_id from channels c
       where c.channel_id in (${DOC_CHANNELS_SQL})
         and (c.sections_checked_at is null or c.sections_checked_at < $1::timestamptz - interval '30 days')
       order by c.sections_checked_at nulls first, c.max_outlier_30d desc nulls last limit 15`,
      [now.toISOString()],
    );
    if (!rows.length) break;
    try {
      const r = await discoverRelatedFrom(ctx, rows, { search: huntFilters("", ""), maxNew: MAX_NEW_PER_SEARCH, exclude: HUNT_EXCLUDE, rejectionMemory: rejectionMemory("destacados") }, `${HUNT_SOURCE} · destacados · ${rows.length} canais`);
      result.relatedChecked += rows.length;
      result.added.push(...r.added);
      result.rejected += r.rejected;
      result.recentlyRejected += r.recentlyRejected;
      log(`Destacados por ${rows.length} documentários: ${r.channelsSeen} canais, ${r.added.length} ${r.added.length === 1 ? "novo" : "novos"} na base.`);
      for (const c of await channelNames(ctx.db, r.added)) log(`  + ${c}`);
      if (r.quotaExhausted) return;
    } catch (error) {
      if (error instanceof QuotaExceededError) return;
      log(`Destacados: falhou (${(error as Error).message}).`);
      break;
    }
  }
  // 2b. Atualiza os vídeos dos documentários da base que não foram coletados nas últimas 24 horas.
  for (let round = 0; round < 40 && (await generalLeft(ctx)) > 100; round++) {
    const { rows } = await ctx.db.query<{ channel_id: string }>(
      `select c.channel_id from channels c
       where c.channel_id in (${DOC_CHANNELS_SQL})
         and (c.last_refreshed_at is null or c.last_refreshed_at < $1::timestamptz - interval '24 hours')
       order by c.last_refreshed_at nulls first limit 25`,
      [now.toISOString()],
    );
    if (!rows.length) break;
    try {
      const r = await refreshChannels(ctx, rows.map((row) => row.channel_id));
      result.refreshed += rows.length;
      log(`Atualizados ${result.refreshed} canais de documentário (vídeos e métricas).`);
      if (r.quotaExhausted) return;
    } catch (error) {
      if (error instanceof QuotaExceededError) return;
      log(`Atualização: falhou (${(error as Error).message}).`);
      break;
    }
  }
  // 2c. O que sobrar da cota geral atualiza a base inteira: primeiro os canais vencidos, depois os mais antigos.
  let base = 0;
  for (let round = 0; round < 400 && (await generalLeft(ctx)) > 100; round++) {
    let ids = await listDueChannels(ctx.db, now, ctx.rules.refreshIntervalHours, 25);
    if (!ids.length) {
      const { rows } = await ctx.db.query<{ channel_id: string }>(
        `select channel_id from channels where status = 'active'
           and (last_refreshed_at is null or last_refreshed_at < $1::timestamptz - interval '12 hours')
         order by last_refreshed_at nulls first limit 25`,
        [now.toISOString()],
      );
      ids = rows.map((r) => r.channel_id);
    }
    if (!ids.length) break;
    try {
      const r = await refreshChannels(ctx, ids);
      base += ids.length;
      result.refreshed += ids.length;
      if (base % 100 === 0 || r.quotaExhausted) log(`Base: ${base} canais atualizados com o resto da cota.`);
      if (r.quotaExhausted) return;
    } catch (error) {
      if (error instanceof QuotaExceededError) return;
      log(`Atualização da base: falhou (${(error as Error).message}).`);
      break;
    }
  }
  if (base) log(`Base: ${base} canais atualizados com o resto da cota.`);
}

async function channelNames(db: Db, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const { rows } = await db.query<{ title: string | null; subs: number | null }>(
    "select title, subs from channels where channel_id in (select jsonb_array_elements_text($1::jsonb)) order by subs desc nulls last",
    [JSON.stringify(ids)],
  );
  return rows.map((r) => `${r.title ?? "canal"}${r.subs == null ? "" : ` (${r.subs.toLocaleString("pt-BR")} inscritos)`}`);
}

/** Classifica os canais novos com a IA configurada (Ollama no PC); uma falha não derruba a caça. */
async function unclassifiedDocs(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ channel_id: string }>(
    `select c.channel_id from channels c
     where c.channel_id in (${DOC_CHANNELS_SQL}) and c.ai_classified_at is null
       and exists (select 1 from videos v where v.channel_id = c.channel_id)
     order by c.added_at desc limit 300`,
  );
  return rows.map((r) => r.channel_id);
}

/** Classifica com a IA configurada (Ollama no PC), um canal por vez, até o tempo acabar; falhas não derrubam a caça. */
async function classifyNew(ids: string[], aiFactory: HuntOptions["aiFactory"], log: (m: string) => void, budgetMs: number): Promise<number> {
  let ai: AiContext | null;
  try {
    ai = (await aiFactory?.()) ?? null;
  } catch (error) {
    log(`Classificação pulada: ${(error as Error).message}`);
    return 0;
  }
  if (!ai) {
    log("Classificação pulada: nenhuma IA configurada.");
    return 0;
  }
  const deadline = Date.now() + budgetMs;
  const ctx: AiContext = { ...ai, rules: { ...ai.rules, aiMaxChannelsPerRun: Math.max(ai.rules.aiMaxChannelsPerRun, 1) }, log };
  log(`Classificando até ${ids.length} canais com a IA (limite de ${Math.round(budgetMs / 60_000)} minutos)…`);
  let classified = 0, faceless = 0, failures = 0;
  for (const id of ids) {
    if (Date.now() >= deadline) {
      log(`Tempo de classificação esgotado: ${ids.length - classified - failures} canais ficam para a próxima execução.`);
      break;
    }
    try {
      const r = await classifyChannels(ctx, [id]);
      classified += r.classified;
      faceless += r.faceless;
      failures += r.errors.length;
      if (r.stoppedByBudget) break;
    } catch (error) {
      failures++;
      log(`Classificação parou: ${(error as Error).message}`);
      break;
    }
  }
  log(`Classificação: ${classified} canais, ${faceless} hipóteses sem rosto${failures ? `, ${failures} falhas` : ""}.`);
  return classified;
}

/** Últimos 7 dias da caça (dia de Brasília), para o cartão do painel. */
export async function readHuntStatus(db: Db, now: Date): Promise<HuntStatus> {
  const { rows } = await db.query<{ day: string; language: string; searches: number; added: number; units: number; last: string | null }>(
    `select to_char(started_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as day,
            split_part(source, ' · ', 2) as language,
            count(*)::int as searches, coalesce(sum(channels_added), 0)::int as added,
            coalesce(sum(units_used), 0)::int as units, max(started_at)::text as last
     from discovery_runs
     where source like $1 and started_at >= $2
     group by 1, 2 order by 1 desc`,
    [`${HUNT_SOURCE} · %`, new Date(now.getTime() - 7 * DAY_MS).toISOString()],
  );
  const days = new Map<string, HuntDay>();
  let lastRunAt: string | null = null;
  for (const r of rows) {
    const d = days.get(r.day) ?? { day: r.day, searches: 0, added: 0, units: 0, byLanguage: {} };
    d.searches += r.searches;
    d.added += r.added;
    d.units += r.units;
    if (isHuntLanguage(r.language)) d.byLanguage[r.language] = { searches: r.searches, added: r.added };
    days.set(r.day, d);
    if (r.last && (!lastRunAt || Date.parse(r.last) > Date.parse(lastRunAt))) lastRunAt = new Date(r.last).toISOString();
  }
  return { lastRunAt, days: [...days.values()] };
}
