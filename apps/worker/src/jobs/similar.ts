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
 * Índice TF-IDF da base, em cache por banco. É refeito só quando a base muda
 * (canal novo, coleta ou classificação), então listas com "+N parecidos" ficam baratas.
 */
const cache = new WeakMap<Db, SimilarityIndex>();

async function signatureOf(db: Db): Promise<string> {
  const { rows } = await db.query<Record<string, unknown>>(
    `select count(*)::int as n, max(last_refreshed_at) as r, max(ai_classified_at) as a, max(added_at) as d
     from channels where status = 'active'`,
  );
  const r = rows[0] ?? {};
  return [r.n, r.r, r.a, r.d].map((v) => (v instanceof Date ? v.toISOString() : String(v))).join("|");
}

export async function similarityIndex(db: Db): Promise<SimilarityIndex> {
  const signature = await signatureOf(db);
  const hit = cache.get(db);
  if (hit && hit.signature === signature) return hit;
  const docs = await channelDocuments(db);
  const tokens = new Map(docs.map((d) => [d.channel_id, tokenize([d.title, d.subniche, d.content_format, d.text].filter(Boolean).join(" "))]));
  const idf = buildIdf(tokens.values());
  const vectors = new Map<string, SparseVector>();
  for (const [id, t] of tokens) vectors.set(id, tfidfVector(t, idf));
  const index = { signature, vectors, meta: new Map(docs.map((d) => [d.channel_id, d])) };
  cache.set(db, index);
  return index;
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
  const { vectors } = await similarityIndex(db);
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
