import { buildIdf, centroid, rankSimilar, tfidfVector, tokenize, type SimilarityHit, type SparseVector } from "@minerador/core";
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
 * então pedidos simultâneos dividem a mesma montagem. As listas não passam por aqui: leem `similar_count`.
 */
interface CacheEntry {
  index?: SimilarityIndex;
  building?: Promise<SimilarityIndex>;
}
const cache = new WeakMap<Db, CacheEntry>();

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
      return index;
    })
    .finally(() => {
      entry.building = undefined;
    });
  return entry.building;
}

export async function similarityIndex(db: Db): Promise<SimilarityIndex> {
  let entry = cache.get(db);
  if (!entry) cache.set(db, (entry = {}));
  const signature = await signatureOf(db);
  if (entry.index && entry.index.signature === signature) return entry.index;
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

/**
 * Para cada vetor, quantos outros passam do limiar de semelhança. Percorre um índice invertido
 * (termo → canais) em vez de comparar os pares um a um: com milhares de canais, minutos viram segundos.
 */
export function countSimilar(vectors: ReadonlyMap<string, SparseVector>, minScore: number): Map<string, number> {
  const ids = [...vectors.keys()];
  const postings = new Map<string, { docs: number[]; weights: number[] }>();
  const counts = new Uint32Array(ids.length);
  const scores = new Float64Array(ids.length);
  ids.forEach((id, i) => {
    // Só os canais já indexados (anteriores) entram na conta; cada par é visto uma vez e vale para os dois.
    scores.fill(0, 0, i);
    for (const [term, weight] of vectors.get(id)!) {
      let posting = postings.get(term);
      if (!posting) postings.set(term, (posting = { docs: [], weights: [] }));
      const { docs, weights } = posting;
      for (let k = 0; k < docs.length; k++) scores[docs[k]!]! += weight * weights[k]!;
      docs.push(i);
      weights.push(weight);
    }
    for (let j = 0; j < i; j++) {
      if (scores[j]! >= minScore) {
        counts[i]!++;
        counts[j]!++;
      }
    }
  });
  return new Map(ids.map((id, i) => [id, counts[i]!]));
}

/** Recalcula e grava "quantos parecidos" de todos os canais ativos. Roda na rotina diária, não nas telas. */
export async function refreshSimilarCounts(db: Db, minScore: number, now: Date): Promise<{ channels: number; changed: number }> {
  const { vectors } = await similarityIndex(db);
  const rows = [...countSimilar(vectors, minScore)].map(([channel_id, n]) => ({ channel_id, n }));
  let changed = 0;
  for (let i = 0; i < rows.length; i += 1_000) {
    const res = await db.query(
      `update channels c set similar_count = x.n, similar_counted_at = $2::timestamptz
       from jsonb_to_recordset($1::jsonb) as x(channel_id text, n integer)
       where c.channel_id = x.channel_id and c.similar_count is distinct from x.n
       returning c.channel_id`,
      [JSON.stringify(rows.slice(i, i + 1_000)), now.toISOString()],
    );
    changed += res.rows.length;
  }
  return { channels: rows.length, changed };
}
