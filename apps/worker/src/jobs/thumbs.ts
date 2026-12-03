import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { VideoCard } from "@minerador/core";
import type { Db } from "../db/client";
import { ROOT_DIR } from "../config";
import { VIDEO_SELECT, toVideoCard } from "../db/panel-repo";
import { facePython } from "./faces";

/**
 * Miniaturas parecidas: cada miniatura de vídeo que se destacou vira um vetor visual (CLIP ViT-B/32,
 * no Python do PC, grátis). A busca compara o vetor de um vídeo com todos os outros, em memória,
 * e devolve vídeos de OUTROS canais com capa parecida que também fizeram sucesso.
 */

const SCRIPT = join(ROOT_DIR, "apps", "worker", "scripts", "thumb_clip.py");
export const THUMB_DIM = 512;

/** Python com CLIP (pacote `clip` + torch): GARIMPO_CLIP_PYTHON, senão o mesmo dos rostos. */
export function clipPython(env: NodeJS.ProcessEnv = process.env): string | null {
  const own = env.GARIMPO_CLIP_PYTHON?.trim();
  if (own && existsSync(own)) return own;
  return facePython(env);
}

export const thumbUrl = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

export type EmbedLine = { id: string; emb?: string; error?: string };
export type Embedder = (items: { id: string; url: string }[], onLine: (line: EmbedLine) => Promise<void>) => Promise<void>;

/** Roda o script do CLIP: manda as miniaturas por stdin e recebe uma linha por miniatura. */
export function pythonEmbedder(python: string): Embedder {
  return (items, onLine) => new Promise((resolve, reject) => {
    const child = spawn(python, [SCRIPT], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let buffer = "", err = "", chain = Promise.resolve();
    child.stdout.on("data", (d: Buffer) => {
      buffer += d.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const l of lines) if (l.trim().startsWith("{")) chain = chain.then(() => onLine(JSON.parse(l) as EmbedLine));
    });
    child.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => {
      chain.then(() => code === 0 ? resolve() : reject(new Error(`CLIP falhou (${code}): ${err.trim().split("\n").slice(-2).join(" ")}`)), reject);
    });
    child.stdin.end(items.map(i => JSON.stringify(i)).join("\n") + "\n");
  });
}

/** Vídeos longos de destaque ainda sem vetor: mais views (ou mais acima do normal do canal) primeiro. */
export async function thumbsToEmbed(db: Db, opts: { limit: number; minViews?: number; minOutlier?: number }): Promise<string[]> {
  const { rows } = await db.query<{ video_id: string }>(
    `select v.video_id from videos v join channels c using (channel_id)
       left join thumb_embeddings t on t.video_id = v.video_id
      where c.status = 'active' and not v.is_short and t.video_id is null
        and (v.views >= $1 or v.outlier >= $2)
      order by v.views desc nulls last, v.video_id limit $3`,
    [opts.minViews ?? 100_000, opts.minOutlier ?? 3, opts.limit]);
  return rows.map(r => r.video_id);
}

export async function embedThumbs(db: Db, videoIds: string[], opts: { embedder?: Embedder; log?: (line: string) => void } = {}) {
  const embedder = opts.embedder ?? (() => {
    const python = clipPython();
    if (!python) throw new Error("Python com CLIP não encontrado: configure GARIMPO_CLIP_PYTHON (ou GARIMPO_FACE_PYTHON) com os pacotes clip e torch.");
    return pythonEmbedder(python);
  })();
  const result = { embedded: 0, errors: 0 };
  let pending: { video_id: string; embedding: string | null; error: string | null }[] = [];
  const save = async () => {
    if (!pending.length) return;
    const chunk = pending; pending = [];
    await db.query(`insert into thumb_embeddings (video_id, embedding, error)
      select video_id, decode(embedding, 'base64'), error from jsonb_to_recordset($1::jsonb) as x(video_id text, embedding text, error text)
      -- A atualização diária pode apagar um vídeo no meio da rodada: pula em vez de derrubar tudo.
      where exists (select 1 from videos v where v.video_id = x.video_id)
      on conflict (video_id) do update set embedding = excluded.embedding, error = excluded.error, created_at = now()`, [JSON.stringify(chunk)]);
  };
  await embedder(videoIds.map(id => ({ id, url: thumbUrl(id) })), async (line) => {
    if (line.emb) result.embedded++; else result.errors++;
    pending.push({ video_id: line.id, embedding: line.emb ?? null, error: line.emb ? null : (line.error ?? "sem vetor").slice(0, 300) });
    if (pending.length >= 200) {
      await save();
      opts.log?.(`  ${result.embedded + result.errors}/${videoIds.length} · ${result.embedded} miniaturas · ${result.errors} erros`);
    }
  });
  await save();
  thumbIndexCache = null;
  return result;
}

/* ------------------------------------------------------------------ busca */

interface ThumbIndex { ids: string[]; channels: string[]; views: Float64Array; vectors: Int8Array; norms: Float32Array; loadedAt: number; count: number }
let thumbIndexCache: ThumbIndex | null = null;
const INDEX_TTL = 10 * 60_000;

const toBytes = (v: unknown): Uint8Array => v instanceof Uint8Array ? v : typeof v === "string" && v.startsWith("\\x") ? Uint8Array.from(Buffer.from(v.slice(2), "hex")) : new Uint8Array();

/** Índice em memória (int8): 20 mil miniaturas ocupam ~10 MB e a comparação leva milissegundos. */
async function thumbIndex(db: Db, now = Date.now()): Promise<ThumbIndex> {
  if (thumbIndexCache && now - thumbIndexCache.loadedAt < INDEX_TTL) return thumbIndexCache;
  const { rows } = await db.query<{ video_id: string; channel_id: string; views: unknown; embedding: unknown }>(
    `select t.video_id, v.channel_id, v.views, t.embedding from thumb_embeddings t join videos v using (video_id)
      where t.embedding is not null`);
  const n = rows.length, vectors = new Int8Array(n * THUMB_DIM), norms = new Float32Array(n), views = new Float64Array(n);
  const ids: string[] = [], channels: string[] = [];
  rows.forEach((r, i) => {
    const bytes = toBytes(r.embedding);
    const vec = new Int8Array(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, THUMB_DIM));
    vectors.set(vec, i * THUMB_DIM);
    let s = 0; for (let k = 0; k < vec.length; k++) s += vec[k]! * vec[k]!;
    norms[i] = Math.sqrt(s) || 1; ids.push(r.video_id); channels.push(r.channel_id); views[i] = Number(r.views ?? 0);
  });
  thumbIndexCache = { ids, channels, views, vectors, norms, loadedAt: now, count: n };
  return thumbIndexCache;
}

export function resetThumbIndex() { thumbIndexCache = null; }

export interface SimilarThumb { video: VideoCard; similarity: number }
export interface SimilarThumbs { reference: VideoCard | null; items: SimilarThumb[]; indexed: number; note?: string }

/**
 * Vídeos com miniatura parecida, um por canal (o mais parecido de cada), de outros canais por padrão,
 * só os que passaram de `minViews`. Se o vídeo de referência ainda não tem vetor, calcula na hora (precisa do Python).
 */
export async function similarThumbs(db: Db, videoId: string, opts: {
  limit?: number; minViews?: number; sameChannel?: boolean; minSimilarity?: number; embedder?: Embedder;
} = {}): Promise<SimilarThumbs> {
  const limit = Math.min(Math.max(opts.limit ?? 12, 1), 50);
  let index = await thumbIndex(db);
  let at = index.ids.indexOf(videoId);
  let query: Int8Array | null = at >= 0 ? index.vectors.subarray(at * THUMB_DIM, (at + 1) * THUMB_DIM) : null;
  const { rows: refRows } = await db.query(`${VIDEO_SELECT} where v.video_id = $1`, [videoId]);
  const reference = refRows[0] ? toVideoCard(refRows[0]) : null;
  if (!query) {
    // Fora do índice: calcula o vetor agora e, se o vídeo está na base, guarda para a próxima.
    const python = clipPython();
    if (!opts.embedder && !python) return { reference, items: [], indexed: index.count, note: "Esse vídeo ainda não tem a miniatura analisada e o Python com CLIP não está disponível aqui (rode no PC: npm run worker -- thumbs)." };
    let emb: string | undefined, error: string | undefined;
    await (opts.embedder ?? pythonEmbedder(python!))([{ id: videoId, url: thumbUrl(videoId) }], async (l) => { emb = l.emb; error = l.error; });
    if (!emb) return { reference, items: [], indexed: index.count, note: `Não deu para ler a miniatura: ${error ?? "sem resposta"}.` };
    const bytes = Buffer.from(emb, "base64");
    query = new Int8Array(bytes.buffer, bytes.byteOffset, THUMB_DIM);
    if (reference) {
      await db.query(`insert into thumb_embeddings (video_id, embedding) values ($1, decode($2, 'base64'))
        on conflict (video_id) do update set embedding = excluded.embedding, error = null`, [videoId, emb]);
      resetThumbIndex();
      index = await thumbIndex(db);
      at = index.ids.indexOf(videoId);
    }
  }
  let qn = 0; for (let k = 0; k < THUMB_DIM; k++) qn += query[k]! * query[k]!;
  qn = Math.sqrt(qn) || 1;
  const refChannel = reference?.channelId ?? null, minViews = opts.minViews ?? 0, minSim = opts.minSimilarity ?? 0.7;
  const best = new Map<string, { i: number; s: number }>();
  for (let i = 0; i < index.count; i++) {
    if (i === at || index.views[i]! < minViews) continue;
    const ch = index.channels[i]!;
    if (!opts.sameChannel && ch === refChannel) continue;
    let dot = 0; const off = i * THUMB_DIM;
    for (let k = 0; k < THUMB_DIM; k++) dot += query[k]! * index.vectors[off + k]!;
    const s = dot / (qn * index.norms[i]!);
    if (s < minSim) continue;
    const prev = best.get(ch);
    if (!prev || s > prev.s) best.set(ch, { i, s });
  }
  const top = [...best.values()].sort((a, b) => b.s - a.s).slice(0, limit);
  if (!top.length) return { reference, items: [], indexed: index.count };
  const ids = top.map(t => index.ids[t.i]!);
  const { rows } = await db.query(`${VIDEO_SELECT} where v.video_id = any($1::text[])`, [ids]);
  const cards = new Map(rows.map(r => { const c = toVideoCard(r); return [c.videoId, c] as const; }));
  return {
    reference, indexed: index.count,
    items: top.flatMap(t => { const video = cards.get(index.ids[t.i]!); return video ? [{ video, similarity: Math.round(t.s * 1000) / 1000 }] : []; }),
  };
}
