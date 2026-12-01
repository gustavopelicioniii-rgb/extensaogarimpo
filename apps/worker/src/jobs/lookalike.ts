/**
 * "Achar parecidos" fora da base: usa os títulos que mais estouraram nos canais escolhidos como
 * buscas no YouTube e lê os canais que eles destacam. Os candidatos passam pelos mesmos filtros da
 * busca filtrada (idade do canal, idioma, views) e só os aprovados entram na base.
 */
import { DAY_MS, LOOKALIKE_ADDED_PREFIX, LOOKALIKE_REJECTION_PREFIX, titleToTopicQuery, type ChannelSearch, type LookalikeExpandRequest } from "@minerador/core";
import { discoverBySearch, discoverRelatedFrom, type DiscoverContext, type DiscoverResult } from "./discover";
import { normalizeLanguage } from "./channel-signals";
import type { Db } from "../db/client";

export const LOOKALIKE_MAX_SEEDS = 5;
export const LOOKALIKE_MAX_SEARCHES = 5;
/** Novos canais por busca: mantém a rodada curta e a cota previsível. */
const MAX_NEW_PER_SEARCH = 8;
/** Abaixo disto a busca foi específica demais: tenta uma vez com um termo mais amplo. */
export const LOOKALIKE_FEW_RESULTS = 5;

export function parseLookalikeExpand(input: unknown): LookalikeExpandRequest {
  if (!input || typeof input !== "object") throw new Error("Informe os canais e os filtros.");
  const b = input as Record<string, unknown>;
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x): x is string => typeof x === "string" && /^UC[\w-]{22}$/.test(x)))] : [];
  if (!ids.length) throw new Error("Escolha ao menos um canal da base.");
  if (ids.length > LOOKALIKE_MAX_SEEDS) throw new Error(`Use até ${LOOKALIKE_MAX_SEEDS} canais por vez.`);
  const int = (key: string, min: number, max: number, fallback: number) => {
    const v = b[key] ?? fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new Error(`Valor de ${key} deve ser um inteiro entre ${min} e ${max}.`);
    return v;
  };
  const rawLanguage = typeof b.language === "string" ? b.language.trim() : "";
  const language = rawLanguage ? normalizeLanguage(rawLanguage) : "";
  if (language === null) throw new Error("Código de idioma inválido. Use, por exemplo, en, es ou de.");
  const related = b.related === undefined ? true : b.related;
  if (typeof related !== "boolean") throw new Error("Opção de canais destacados inválida.");
  const queries = Array.isArray(b.queries)
    ? [...new Set(b.queries.filter((q): q is string => typeof q === "string").map((q) => q.trim().slice(0, 100)).filter(Boolean))].slice(0, LOOKALIKE_MAX_SEARCHES)
    : [];
  return {
    ids,
    queries,
    searches: queries.length || int("searches", 0, LOOKALIKE_MAX_SEARCHES, 3),
    related,
    language,
    maxAgeDays: int("maxAgeDays", 1, 3650, 365),
    minViews: int("minViews", 0, 1_000_000_000, 10_000),
    days: int("days", 1, 365, 90),
    minVideos: int("minVideos", 1, 20, 2),
  };
}

/** Estimativa de unidades de cota (para mostrar antes de buscar). */
export function lookalikeCost(req: Pick<LookalikeExpandRequest, "ids" | "searches" | "related">): number {
  // busca 100 + leitura dos vídeos; cada candidato avaliado custa ~2 (lista + vídeos); ~10 candidatos por busca.
  return req.searches * (101 + 20) + (req.related ? req.ids.length * (1 + 10) : 0);
}

interface Source {
  video_id: string;
  channel_id: string;
  title: string;
  niche_id: number | null;
  audio: string | null;
}

/** Os vídeos longos que mais passaram do normal, alternando entre os canais escolhidos. */
async function searchSources(db: Db, ids: string[], count: number): Promise<Source[]> {
  if (!count) return [];
  const { rows } = await db.query<Source>(
    `select v.video_id, v.channel_id, v.title, c.niche_id, v.default_audio_language as audio,
            row_number() over (partition by v.channel_id order by v.outlier desc nulls last, v.views desc nulls last) as rn
     from videos v join channels c using (channel_id)
     where v.channel_id in (select jsonb_array_elements_text($1::jsonb)) and not v.is_short and v.live_status is null
     order by rn, v.outlier desc nulls last limit $2`,
    [JSON.stringify(ids), count * 3],
  );
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const r of rows) {
    const q = titleToTopicQuery(r.title);
    if (!q || seen.has(q.toLocaleLowerCase())) continue;
    seen.add(q.toLocaleLowerCase());
    out.push(r);
    if (out.length >= count) break;
  }
  return out;
}

/** Termos sugeridos (editáveis na tela) a partir dos títulos que mais estouraram. */
export async function suggestQueries(db: Db, ids: string[], count: number) {
  return (await searchSources(db, ids, count)).map((s) => ({ query: titleToTopicQuery(s.title), title: s.title, channelId: s.channel_id, videoId: s.video_id }));
}

export interface LookalikeRejection {
  title: string;
  reason: string;
}

export interface LookalikeExpandResult {
  added: string[];
  runIds: number[];
  rejected: number;
  /** Um por canal recusado, com o motivo em linguagem simples. */
  rejections: LookalikeRejection[];
  /** Termos que falharam (rede, banco) e foram pulados. */
  failures: number;
  unitsUsed: number;
  quotaExhausted: boolean;
  quotaMessage?: string;
}

export async function expandLookalike(ctx: DiscoverContext, req: LookalikeExpandRequest): Promise<LookalikeExpandResult> {
  const now = (ctx.clock ?? (() => new Date()))();
  const out: LookalikeExpandResult = { added: [], runIds: [], rejected: 0, rejections: [], failures: 0, unitsUsed: 0, quotaExhausted: false };
  const rejectedSeen = new Set<string>();
  // Cada rodada entra no resultado e no andamento na hora: a tela mostra os canais enquanto a busca segue.
  const absorb = async (r: DiscoverResult) => {
    out.added.push(...r.added);
    out.runIds.push(r.runId);
    out.rejected += r.rejected;
    out.unitsUsed += r.unitsUsed;
    if (r.quotaExhausted) {
      out.quotaExhausted = true;
      out.quotaMessage = r.quotaMessage;
    }
    try {
      for (const c of await addedChannels(ctx.db, r.added)) ctx.log?.(`${LOOKALIKE_ADDED_PREFIX}${c.title} · ${c.subs} · ${c.channelId}`);
      for (const x of await rejectionsOf(ctx.db, [r.runId], req)) {
        if (rejectedSeen.has(x.title)) continue;
        rejectedSeen.add(x.title);
        out.rejections.push(x);
        ctx.log?.(`${LOOKALIKE_REJECTION_PREFIX}${x.title}: ${x.reason}`);
      }
    } catch (error) {
      ctx.log?.(`Não foi possível listar os canais desta rodada: ${(error as Error).message}`);
    }
  };
  const filters = (query: string, language: string): ChannelSearch => ({
    query,
    language,
    region: "",
    minAgeDays: 0,
    maxAgeDays: req.maxAgeDays,
    minSubs: null,
    maxSubs: null,
    days: req.days,
    minViews: req.minViews,
    minVideos: req.minVideos,
    requireEvidence: false,
    includeUncertainLanguage: true,
  });

  const sources = await searchSources(ctx.db, req.ids, Math.max(req.searches, req.queries.length));
  // Termos digitados na tela substituem os sugeridos (ex.: traduzir para o idioma buscado).
  const plan = req.queries.length
    ? req.queries.map((q, i) => ({ q, src: sources[i % Math.max(1, sources.length)] ?? null }))
    : sources.slice(0, req.searches).map((src) => ({ q: titleToTopicQuery(src.title), src }));
  const search = async (q: string, src: Source | null, language: string): Promise<DiscoverResult | null> => {
    let r: DiscoverResult;
    try {
      r = await discoverBySearch(
        ctx,
        {
          kind: "similar",
          source: `Parecidos · ${q}`,
          nicheId: src?.niche_id ?? null,
          ...(src ? { excludeChannelId: src.channel_id } : {}),
          foundBy: src?.channel_id ?? req.ids[0] ?? null,
          params: { q, publishedAfter: new Date(now.getTime() - req.days * DAY_MS), relevanceLanguage: language || null, pages: 1 },
        },
        { search: filters(q, language), maxNew: MAX_NEW_PER_SEARCH },
      );
    } catch (error) {
      // Uma falha (rede, banco) perde só este termo: os canais já encontrados ficam e a busca segue.
      ctx.log?.(`Falha na busca "${q}": ${(error as Error).message}. Seguindo para o próximo termo.`);
      out.failures += 1;
      return null;
    }
    await absorb(r);
    return r;
  };
  for (const { q, src } of plan) {
    if (!q) continue;
    const language = req.language || normalizeLanguage(src?.audio ?? "") || "";
    ctx.log?.(`Busca no YouTube: "${q}"${language ? ` · idioma ${language}` : ""}`);
    const r = await search(q, src, language);
    if (out.quotaExhausted) return out;
    if (!r) continue;
    // Termo específico demais (ex.: o título inteiro): o YouTube devolve quase só o próprio vídeo.
    const broader = titleToTopicQuery(q, 2);
    if (r.searched && r.videosSeen < LOOKALIKE_FEW_RESULTS && broader && broader.toLocaleLowerCase() !== q.toLocaleLowerCase()) {
      ctx.log?.(`Só ${r.videosSeen} ${r.videosSeen === 1 ? "vídeo" : "vídeos"} para "${q}"; tentando o termo mais amplo "${broader}".`);
      await search(broader, src, language);
      if (out.quotaExhausted) return out;
    }
  }

  if (req.related) {
    const { rows } = await ctx.db.query<{ channel_id: string; niche_id: number | null }>(
      "select channel_id, niche_id from channels where channel_id in (select jsonb_array_elements_text($1::jsonb))",
      [JSON.stringify(req.ids)],
    );
    ctx.log?.(`Lendo os canais destacados por ${rows.length} canais.`);
    try {
      await absorb(await discoverRelatedFrom(ctx, rows, { search: filters("", req.language), maxNew: MAX_NEW_PER_SEARCH }, `Parecidos · destacados por ${rows.length} canais`));
    } catch (error) {
      ctx.log?.(`Falha ao ler os canais destacados: ${(error as Error).message}.`);
      out.failures += 1;
    }
  }
  return out;
}

async function addedChannels(db: Db, ids: string[]): Promise<{ channelId: string; title: string; subs: string }[]> {
  if (!ids.length) return [];
  const { rows } = await db.query<{ channel_id: string; title: string | null; subs: number | null; subs_hidden: boolean | null }>(
    "select channel_id, title, subs, subs_hidden from channels where channel_id in (select jsonb_array_elements_text($1::jsonb))",
    [JSON.stringify(ids)],
  );
  return rows.map((r) => ({
    channelId: r.channel_id,
    title: r.title ?? r.channel_id,
    subs: r.subs_hidden ? "inscritos ocultos" : r.subs == null ? "inscritos —" : `${r.subs.toLocaleString("pt-BR")} inscritos`,
  }));
}

/** Idade em palavras: "201 dias" vira "6 meses", "3464 dias" vira "9 anos". */
export function ageWords(days: number): string {
  if (days < 60) return `${days} ${days === 1 ? "dia" : "dias"}`;
  if (days < 365) return `${Math.floor(days / 30)} meses`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "ano" : "anos"}`;
}

/** Motivo do filtro em linguagem simples, com os limites escolhidos na tela. */
export function plainReason(reason: string | null, req: Pick<LookalikeExpandRequest, "minViews" | "days">): string {
  if (!reason) return "não passou nos filtros";
  const age = reason.match(/canal com (\d+) dias, fora da faixa de (\d+) a (\d+) dias/);
  if (age) {
    const [, days, min, max] = age.map(Number) as [number, number, number, number];
    const limit = days > max ? max : min;
    // "6 meses" contra "6 meses" não explica nada: com o mesmo arredondamento, mostra em dias.
    const same = ageWords(days) === ageWords(limit);
    const a = same ? `${days} dias` : ageWords(days);
    const b = same ? `${limit} dias` : ageWords(limit);
    return days > max ? `criado há ${a}; o limite é ${b}` : `criado há ${a}; o mínimo é ${b}`;
  }
  const views = reason.match(/^(\d+) de (\d+) vídeos(.*?) atingiram o mínimo/);
  if (views) {
    const [, got, need, label] = views as unknown as [string, string, string, string];
    const n = Number(got);
    return `${n === 0 ? "nenhum vídeo" : n === 1 ? "só 1 vídeo" : `só ${n} vídeos`}${label} dos últimos ${req.days} dias com ${req.minViews.toLocaleString("pt-BR")} views ou mais; o mínimo é ${need}`;
  }
  return reason;
}

async function rejectionsOf(db: Db, runIds: number[], req: Pick<LookalikeExpandRequest, "minViews" | "days">): Promise<LookalikeRejection[]> {
  if (!runIds.length) return [];
  const { rows } = await db.query<{ channel_title: string | null; channel_id: string; reason: string | null }>(
    `select distinct on (channel_id) channel_id, channel_title, reason
     from discovery_candidates
     where run_id in (select jsonb_array_elements_text($1::jsonb)::int) and decision = 'rejected'
     order by channel_id, run_id desc`,
    [JSON.stringify(runIds)],
  );
  return rows.map((r) => ({ title: r.channel_title ?? r.channel_id, reason: plainReason(r.reason, req) }));
}
