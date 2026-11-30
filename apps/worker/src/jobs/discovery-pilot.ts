import { CHANNEL_SEARCH_DEFAULTS, DAY_MS, PILOT_SEARCH_LIMIT, titleToQuery } from "@minerador/core";
import { detectChannelPattern, patternQuery, type ChannelPattern } from "./channel-patterns";
import { discoverPattern } from "./discover-pattern";
import { configuredPilotAi } from "../ai/context";
import { LlmAuthError } from "../ai/llm";
import type { Db } from "../db/client";
import { claimPilotDay, PILOT_PENDING_REASON } from "../db/discovery-pilot-repo";
import { QuotaExceededError } from "../youtube/quota";
import { classifyChannels, type AiContext } from "./classify";
import { discoverBySearch, discoverRescue, type DiscoverContext } from "./discover";
import { saoPauloDay } from "./radar";
import { refreshChannels } from "./refresh";

const PILOT_RESERVE = 20;
const COLLECTION_MS = 135_000;
const ROUND_PROMOTION_LIMIT = 30;
const THEMES = {
  "Carros e motos": {
    pt: ["restauração carros antigos", "história das motocicletas", "motores raros", "como são feitos os carros"],
    en: ["classic car restoration", "motorcycle history", "rare engines explained", "how cars are manufactured"],
  },
  "Navios": {
    pt: ["documentário engenharia naval", "construção navios cargueiros", "história submarinos", "navios naufragados história"],
    en: ["naval engineering documentary", "cargo ship construction", "submarine history", "shipwreck engineering explained"],
  },
  "Espaço": {
    pt: ["documentário exploração espacial", "como funcionam foguetes", "missões lunares história", "sistema solar documentário"],
    en: ["space exploration documentary", "rocket engineering explained", "lunar missions history", "solar system documentary"],
  },
  "Documentários": {
    pt: ["documentário megaobras engenharia", "história civilizações antigas", "documentário processo industrial", "história infraestrutura cidades"],
    en: ["engineering megaprojects documentary", "ancient civilizations documentary", "industrial manufacturing documentary", "city infrastructure documentary"],
  },
};
const TOPICS = Object.entries(THEMES);
type Language = "pt" | "en";
const LANGUAGES = ["pt", "en"] as const;

export interface PilotSeed { channelId: string; language: Language; title: string; topic: string | null; format?: string | null }
export interface PilotQuery { language: Language; topic: string; query: string; seedId: string | null; pattern?: ChannelPattern }

export function pilotQueries(day: string, seeds: readonly PilotSeed[]): PilotQuery[] {
  const rotation = Math.floor(Date.parse(day) / DAY_MS);
  const perLanguage = LANGUAGES.map(language => {
    const themes = Array.from({ length: 10 }, (_, i): PilotQuery => {
      const [topic, terms] = TOPICS[(rotation + i) % TOPICS.length]!;
      const termIndex = (rotation + Math.floor(i / TOPICS.length)) % terms[language].length;
      return { language, topic, query: terms[language][termIndex]!, seedId: null };
    });
    const used = new Set(themes.slice(0, 5).map(row => row.query.toLowerCase()));
    const followups: PilotQuery[] = [];
    const rankedSeeds = [...seeds].sort((a, b) =>
      Number(Boolean(detectChannelPattern(b.format ?? ""))) - Number(Boolean(detectChannelPattern(a.format ?? ""))));
    for (const seed of rankedSeeds) {
      if (seed.language !== language || followups.length === 5) continue;
      const pattern = detectChannelPattern(seed.format ?? "");
      const topic = titleToQuery(seed.title, pattern ? 6 : 7).slice(0, 120);
      const query = pattern ? patternQuery(topic, pattern, language) : topic;
      if (!query.includes(" ") || used.has(query.toLowerCase())) continue;
      used.add(query.toLowerCase());
      followups.push({ language, topic: seed.topic ?? "Canais de referência", query, seedId: seed.channelId, pattern: pattern ?? undefined });
    }
    for (const theme of themes.slice(5)) {
      if (followups.length === 5) break;
      if (!used.has(theme.query.toLowerCase())) followups.push(theme);
    }
    return themes.slice(0, 5).flatMap((theme, index) => [theme, followups[index]].filter(row => row !== undefined));
  });
  return Array.from({ length: 10 }, (_, index) =>
    perLanguage.flatMap(rows => rows[index] ? [rows[index]!] : [])).flat().slice(0, PILOT_SEARCH_LIMIT);
}

async function loadSeeds(db: Db, now: Date): Promise<PilotSeed[]> {
  const { rows } = await db.query<PilotSeed>(`
    with seeds as (
      select c.channel_id as "channelId", n.name as topic, v.title, concat_ws(' ', c.content_format, c.description) as format,
        split_part(replace(lower(coalesce(v.default_audio_language, '')), '_', '-'), '-', 1) as language,
        case when exists (select 1 from folder_channels f where f.channel_id = c.channel_id) then 0
          when v.video_id in (select jsonb_array_elements_text(video_ids) from daily_radar where id = 1) then 1
          else 2 end as priority, v.outlier, v.views
      from channels c join videos v using (channel_id) left join niches n on n.id = c.niche_id
      where c.status = 'active' and not v.is_short and v.live_status is null
        and v.published_at between $1::timestamptz - interval '60 days' and $1
    ), best as (
      select distinct on (language, "channelId") * from seeds
      where language in ('pt', 'en')
      order by language, "channelId", priority, outlier desc nulls last, views desc nulls last
    ), balanced as (
      select *, row_number() over (partition by language order by priority, outlier desc nulls last, views desc nulls last, "channelId") as rank
      from best
    )
    select "channelId", language, title, topic, format from balanced where rank <= 25 order by rank, language`, [now.toISOString()]);
  return rows;
}

async function promote(ctx: DiscoverContext, day: string) {
  const { rows } = await ctx.db.query<{ channel_id: string; run_id: number }>(`
    with eligible as (
      select distinct on (d.channel_id) d.channel_id, d.run_id, d.score
      from discovery_candidates d join discovery_runs r on r.id = d.run_id
      where r.pilot_day = $1 and d.decision = 'skipped' and d.reason = $3
        and not exists(select 1 from channels c where c.channel_id = d.channel_id)
        and not exists(select 1 from lookalike_dismissed x where x.channel_id = d.channel_id)
      order by d.channel_id, d.score desc nulls last, d.run_id
    )
    select channel_id, run_id from eligible order by score desc nulls last, channel_id limit $2`,
  [day, ROUND_PROMOTION_LIMIT, PILOT_PENDING_REASON]);
  if (!rows.length) return;
  // Smaller batches preserve progress if the deadline or general quota is reached.
  for (let i = 0; i < rows.length; i += 5) {
    const batch = rows.slice(i, i + 5);
    const result = await refreshChannels({ ...ctx, rules: { ...ctx.rules, maxVideosPerChannel: 12 } }, batch.map(row => row.channel_id), { discoveredVia: "pilot", requireVideos: true });
    await ctx.db.query(`
      with promoted as (
        update discovery_candidates d set decision = 'added', reason = 'coleta inicial concluída'
        from jsonb_to_recordset($1::jsonb) as p(run_id int, channel_id text), channels c
        where d.run_id = p.run_id and d.channel_id = p.channel_id and c.channel_id = p.channel_id
          and c.status = 'active' and c.discovered_via = 'pilot' and c.last_refreshed_at is not null
          and exists (select 1 from videos v where v.channel_id = c.channel_id)
        returning d.run_id
      ), totals as (select run_id, count(*)::int as added from promoted group by run_id)
      update discovery_runs r set channels_added = r.channels_added + totals.added from totals where r.id = totals.run_id`, [JSON.stringify(batch)]);
    if (result.quotaExhausted) throw new QuotaExceededError(result.quotaMessage ?? "Cota geral esgotada.");
  }
}

async function classifyPriority(db: Db, now: Date, remaining: () => number, aiFactory: () => Promise<AiContext | null>) {
  const ai = await aiFactory();
  if (!ai) return { classified: 0, note: "Classificação gratuita indisponível no servidor." };
  const { rows } = await db.query<{ channel_id: string }>(`
    select c.channel_id from channels c join videos v using (channel_id)
    where c.status = 'active' and c.is_faceless is null and c.ai_classified_at is null
      and not v.is_short and v.live_status is null
      and v.published_at between $1::timestamptz - interval '60 days' and $1
    group by c.channel_id
    order by max(v.outlier) desc nulls last, max(v.views) desc nulls last, c.channel_id
    limit $2`, [now.toISOString(), Math.min(3, ai.rules.aiMaxChannelsPerRun)]);
  let classified = 0, failures = 0, deferred = false;
  let failureNote: string | null = null;
  for (const { channel_id } of rows) {
    if (remaining() < 112_000) { deferred = true; break; }
    try {
      const result = await classifyChannels({ ...ai, clock: () => now }, [channel_id]);
      classified += result.classified;
      failures += result.errors.length;
      if (result.stoppedByBudget || result.errors.length) break;
    } catch (error) {
      failures++;
      if (error instanceof LlmAuthError) failureNote = error.message;
      break;
    }
  }
  const note = failures ? failureNote ?? "A classificação gratuita encontrou um limite ou falha. Os demais canais seguem na fila."
    : deferred ? "Os canais restantes serão avaliados nas próximas rodadas." : null;
  return { classified, note };
}

export async function runDiscoveryPilot(context: DiscoverContext, options: {
  deadline?: number;
} = {}): Promise<boolean> {
  const clock = context.clock ?? (() => new Date());
  const now = clock();
  const day = saoPauloDay(now);
  if (!await claimPilotDay(context.db, day, now)) return false;
  const deadline = options.deadline ?? Date.now() + 275_000;
  const collectionDeadline = Math.min(deadline - 8000, Date.now() + COLLECTION_MS);
  const ctx = { ...context, clock, yt: context.yt.forScheduledBatch(collectionDeadline, PILOT_RESERVE) };
  let error: string | null = null;
  try {
    const queries = pilotQueries(day, await loadSeeds(ctx.db, now));
    const searchBalance = (await ctx.quota.status()).search.available;
    const searchLimit = Math.min(PILOT_SEARCH_LIMIT, Math.max(0, searchBalance - PILOT_RESERVE));
    const spentBefore = ctx.quota.consumed().search;
    for (const [index, plan] of queries.entries()) {
      if (Date.now() > collectionDeadline - 28_000 || index >= searchLimit || ctx.quota.consumed().search - spentBefore >= searchLimit) {
        error = index >= searchLimit ? "Teto do piloto ou saldo reservado para outras buscas." : "Janela de coleta encerrada antes de todas as buscas.";
        break;
      }
      try {
        // Cada termo pede uma página; o cliente do piloto não repete chamadas.
        if (plan.pattern) {
          await discoverPattern(ctx, { ...plan, pattern: plan.pattern, topic: plan.query,
            seedId: plan.seedId ?? undefined, pilot: { day, language: plan.language, topic: plan.topic } });
          continue;
        }
        const result = await discoverBySearch(ctx, {
          kind: plan.seedId ? "similar" : "search", excludeChannelId: plan.seedId ?? undefined,
          source: plan.seedId ? `Referência ${plan.seedId} · ${plan.query}` : plan.query,
          params: { q: plan.query, pages: 1, relevanceLanguage: plan.language, regionCode: plan.language === "pt" ? "BR" : "US",
            order: "relevance", publishedAfter: new Date(now.getTime() - 60 * DAY_MS) },
        }, { maxNew: 0, pilot: { day, language: plan.language, topic: plan.topic } });
        if (result.quotaExhausted) { error = "A cota do YouTube encerrou a rodada de buscas."; break; }
      } catch (failure) {
        if (failure instanceof QuotaExceededError) { error = "A cota do YouTube encerrou a rodada de buscas."; break; }
        error = "O YouTube ou a base falhou em parte da rodada. As consultas registradas foram preservadas.";
      }
    }
    const general = await ctx.quota.status();
    if (!general.exhausted && collectionDeadline - Date.now() > 12_000) {
      await promote(ctx, day);
      if (collectionDeadline - Date.now() > 25_000) {
        const results = await discoverRescue(ctx, {
          ...CHANNEL_SEARCH_DEFAULTS, days: 60, maxAgeDays: 365, maxSubs: 100_000,
          minViews: 10_000,
        }, { limit: 8, minSeenViews: 10_000, maxSeenSubs: 100_000, maxNew: 5,
          pilot: { day, language: "pt/en", topic: "Repescagem" } });
        if (results.some(result => result.quotaExhausted)) error ??= "Cota geral esgotada na repescagem.";
      }
    }
  } catch (failure) {
    error ??= failure instanceof QuotaExceededError ? "Cota geral esgotada durante a triagem." : "Triagem interrompida. O histórico anterior foi preservado.";
  }
  await ctx.db.query("update discovery_pilot_rounds set finished_at=$2, error=$3 where day=$1",
    [day, clock().toISOString(), error]);
  return true;
}

/** Repete somente a classificação de uma rodada concluída, sem acessar search.list. */
export async function retryPilotClassification(db: Db, clock: () => Date, aiFactory = () => configuredPilotAi(db)): Promise<boolean> {
  const now = clock();
  const day = saoPauloDay(now);
  const { rows } = await db.query(`
    update discovery_pilot_rounds
    set classification_started_at = $2
    where day = $1 and finished_at is not null and classified = 0 and classification_note is not null
      and (classification_started_at is null or classification_started_at < $2::timestamptz - interval '5 minutes')
    returning day`, [day, now.toISOString()]);
  if (!rows.length) return false;

  const deadline = Date.now() + 265_000;
  let result: { classified: number; note: string | null };
  try {
    result = await classifyPriority(db, now, () => deadline - Date.now(), aiFactory);
  } catch {
    result = { classified: 0, note: "A classificação gratuita não pôde ser iniciada." };
  }
  await db.query(`
    update discovery_pilot_rounds
    set classified = $3, classification_note = $4, classification_started_at = null
    where day = $1 and classification_started_at = $2`, [day, now.toISOString(), result.classified, result.note]);
  return true;
}
