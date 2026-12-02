import { buildIdf, centroid, cosine, rankSimilar, tfidfVector, tokenize, type SimilarityHit, type SparseVector } from "@minerador/core";
import { channelDocuments, type ChannelDocRow } from "../db/ai-repo";
import type { Db } from "../db/client";

export interface SimilarOptions {
  limit: number;
  nicheId?: number | null;
  facelessOnly?: boolean;
  minScore?: number;
}

interface SimilarityIndex {
  signature: string;
  vectors: Map<string, SparseVector>;
  meta: Map<string, ChannelDocRow>;
}

/**
 * Índice TF-IDF da base, em cache por banco. É refeito só quando a base muda (canal novo, coleta ou
 * classificação). Montá-lo baixa títulos e tags de todos os canais (dezenas de segundos num banco remoto),
 * então pedidos simultâneos dividem a mesma montagem e as contagens "+N parecidos" aceitam o índice
 * anterior por alguns minutos, refazendo-o em segundo plano: com a caça rodando, a base muda a cada segundo.
 */
interface CacheEntry {
  index?: SimilarityIndex;
  builtAt: number;
  building?: Promise<SimilarityIndex>;
}
const cache = new WeakMap<Db, CacheEntry>();
/** Por quanto tempo as contagens aceitam um índice desatualizado. */
export const SIMILARITY_STALE_MS = 10 * 60_000;

async function signatureOf(db: Db): Promise<string> {
  const { rows } = await db.query<Record<string, unknown>>(
    `select count(*)::int as n, max(last_refreshed_at) as r, max(ai_classified_at) as a, max(added_at) as d
     from channels where status = 'active'`,
  );
  const r = rows[0] ?? {};
  return [r.n, r.r, r.a, r.d].map((v) => (v instanceof Date ? v.toISOString() : String(v))).join("|");
}

async function buildIndex(db: Db, signature: string): Promise<SimilarityIndex> {
  const docs = await channelDocuments(db);
  const tokens = new Map(docs.map((d) => [d.channel_id, tokenize([d.title, d.subniche, d.content_format, d.text].filter(Boolean).join(" "))]));
  const idf = buildIdf(tokens.values());
  const vectors = new Map<string, SparseVector>();
  for (const [id, t] of tokens) vectors.set(id, tfidfVector(t, idf));
  return { signature, vectors, meta: new Map(docs.map((d) => [d.channel_id, d])) };
}

/** Uma montagem por vez por banco; quem chega durante a montagem espera a mesma. */
function rebuild(db: Db, entry: CacheEntry, signature: string): Promise<SimilarityIndex> {
  if (entry.building) return entry.building;
  entry.building = buildIndex(db, signature)
    .then((index) => {
      entry.index = index;
      entry.builtAt = Date.now();
      return index;
    })
    .finally(() => {
      entry.building = undefined;
    });
  return entry.building;
}

export async function similarityIndex(db: Db, opts: { allowStale?: boolean } = {}): Promise<SimilarityIndex> {
  let entry = cache.get(db);
  if (!entry) cache.set(db, (entry = { builtAt: 0 }));
  if (opts.allowStale && entry.index && (entry.building || Date.now() - entry.builtAt < SIMILARITY_STALE_MS)) return entry.index;
  const signature = await signatureOf(db);
  if (entry.index && entry.index.signature === signature) return entry.index;
  if (opts.allowStale && entry.index) {
    rebuild(db, entry, signature).catch(() => undefined);
    return entry.index;
  }
  return rebuild(db, entry, signature);
}

/**
 * Canais da base mais parecidos com um ou mais canais (centroide = "parecidos com os meus").
 * TF-IDF sobre nome, subnicho, formato, títulos e tags; roda localmente, sem custo de API.
 */
export async function findSimilarChannels(db: Db, sourceIds: readonly string[], opts: SimilarOptions): Promise<SimilarityHit[]> {
  const { vectors, meta } = await similarityIndex(db);
  const sources = sourceIds.map((id) => vectors.get(id)).filter((v): v is SparseVector => v !== undefined);
  if (!sources.length) return [];
  const candidates = new Map(
    [...vectors].filter(([id]) => {
      const d = meta.get(id)!;
      if (opts.facelessOnly && d.is_faceless !== true) return false;
      if (opts.nicheId != null && d.niche_id !== opts.nicheId) return false;
      return true;
    }),
  );
  return rankSimilar(centroid(sources), candidates, new Set(sourceIds), opts.limit, opts.minScore);
}

/** Quantos canais da base passam do limiar de semelhança com cada canal ("+N canais"). */
export async function similarCounts(db: Db, ids: readonly string[], minScore: number): Promise<Map<string, number>> {
  const { vectors } = await similarityIndex(db, { allowStale: true });
  const out = new Map<string, number>();
  for (const id of ids) {
    const v = vectors.get(id);
    if (!v) {
      out.set(id, 0);
      continue;
    }
    let n = 0;
    for (const [other, w] of vectors) if (other !== id && cosine(v, w) >= minScore) n++;
    out.set(id, n);
  }
  return out;
}
