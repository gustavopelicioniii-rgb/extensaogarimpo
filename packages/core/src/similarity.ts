/**
 * Similaridade de canais por texto (TF-IDF + cosseno), sem API externa.
 * Funciona bem quando os canais falam a mesma língua; não pega sinônimos.
 */

// Palavras muito comuns em pt/es/en que não ajudam a separar nichos.
const STOPWORDS = new Set(
  (
    "que com para por uma umas uns como mais mas dos das nos nas num numa pelo pela pelos pelas sobre entre ate apos sem sob " +
    "isso isto esse essa esses essas este esta estes estas aquele aquela aqui ali voce voces ele ela eles elas nos seu sua seus suas " +
    "meu minha meus minhas teu tua nao sim tem ter foi era sao ser esta estao vai vou quando onde porque qual quais quem muito muita " +
    "tudo todo toda todos todas nada cada outro outra outros outras ainda tambem so ja agora depois antes hoje dia vez parte " +
    "video videos canal shorts short live ep episodio completo oficial novo nova " +
    "the and for with you your this that from are was were has have what how why who when where will can not all one out " +
    "los las del por para con una unos unas como mas pero sus este esta esto ese esa eso muy todo nada"
  ).split(/\s+/),
);

export function normalizeText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

export function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !STOPWORDS.has(t));
}

export type SparseVector = Map<string, number>;

/** idf: ln((N + 1) / (df + 1)). Termo presente em todos os canais pesa 0 (não diferencia ninguém). */
export function buildIdf(docs: Iterable<readonly string[]>): Map<string, number> {
  const df = new Map<string, number>();
  let n = 0;
  for (const doc of docs) {
    n++;
    for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  for (const [term, count] of df) idf.set(term, Math.log((n + 1) / (count + 1)));
  return idf;
}

function normalize(v: SparseVector): SparseVector {
  let norm = 0;
  for (const x of v.values()) norm += x * x;
  norm = Math.sqrt(norm);
  if (norm === 0) return v;
  for (const [k, x] of v) v.set(k, x / norm);
  return v;
}

export function tfidfVector(tokens: readonly string[], idf: ReadonlyMap<string, number>): SparseVector {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  const v: SparseVector = new Map();
  for (const [t, count] of tf) {
    const w = idf.get(t);
    if (w !== undefined) v.set(t, (count / tokens.length) * w);
  }
  return normalize(v);
}

export function cosine(a: SparseVector, b: SparseVector): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [k, x] of small) {
    const y = big.get(k);
    if (y !== undefined) dot += x * y;
  }
  return dot;
}

/** Média normalizada de vários vetores ("parecidos com os meus"). */
export function centroid(vectors: readonly SparseVector[]): SparseVector {
  const sum: SparseVector = new Map();
  for (const v of vectors) for (const [k, x] of v) sum.set(k, (sum.get(k) ?? 0) + x);
  return normalize(sum);
}

export interface SimilarityHit {
  id: string;
  score: number;
  /** Termos que mais pesaram no resultado (para explicar a semelhança). */
  sharedTerms: string[];
}

export function rankSimilar(
  query: SparseVector,
  candidates: ReadonlyMap<string, SparseVector>,
  exclude: ReadonlySet<string>,
  limit: number,
  minScore = 0.05,
): SimilarityHit[] {
  const hits: SimilarityHit[] = [];
  for (const [id, v] of candidates) {
    if (exclude.has(id)) continue;
    const score = cosine(query, v);
    if (score < minScore) continue;
    const shared = [...v.entries()]
      .filter(([k]) => query.has(k))
      .map(([k, x]) => [k, x * query.get(k)!] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k]) => k);
    hits.push({ id, score: Math.round(score * 1000) / 1000, sharedTerms: shared });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
