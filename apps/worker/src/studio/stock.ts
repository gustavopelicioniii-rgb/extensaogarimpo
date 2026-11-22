import { STOCK_NAMES, type StockItem, type StockPage, type StockSource, type StudioFormat, type StudioLanguage } from "@minerador/core";
import type { Db } from "../db/client";
import { StudioError } from "./files";
import { searchOpenArchive } from "./open-archives";

export interface StockKeys {
  pexels?: string;
  pixabay?: string;
}

export interface StockQuery {
  source: StockSource;
  type: "video" | "image";
  query: string;
  format: StudioFormat;
  language: StudioLanguage;
  page?: number;
}

const PER_PAGE = 24;
/** Lado maior desejado no arquivo baixado (cobre 1080p; 720p também usa). */
const TARGET_LONG_SIDE = 1920;
type KeyedSource = keyof StockKeys;
const isOpenArchive = (source: StockSource): source is "commons" | "archive" => source === "commons" || source === "archive";

/* ------------------------------------------------------------ respostas das APIs */

interface PexelsVideoFile { quality: string | null; file_type: string; width: number | null; height: number | null; link: string }
interface PexelsVideo { id: number; width: number; height: number; duration: number; url: string; image: string; user?: { name?: string; url?: string }; video_files?: PexelsVideoFile[] }
interface PexelsPhoto { id: number; width: number; height: number; url: string; photographer?: string; photographer_url?: string; src?: Record<string, string> }
interface PexelsPage { page?: number; next_page?: string; videos?: PexelsVideo[]; photos?: PexelsPhoto[] }

interface PixabayVideoFile { url: string; width: number; height: number; size: number; thumbnail?: string }
interface PixabayHit {
  id: number; pageURL: string; user?: string; user_id?: number;
  duration?: number; videos?: Partial<Record<"large" | "medium" | "small" | "tiny", PixabayVideoFile>>;
  webformatURL?: string; largeImageURL?: string; previewURL?: string; imageWidth?: number; imageHeight?: number;
}
interface PixabayPage { totalHits?: number; hits?: PixabayHit[] }

const longSide = (w: number, h: number) => Math.max(w, h);

function pickBySize<T extends { width: number; height: number }>(files: T[], target: number): T | undefined {
  const sorted = [...files].sort((a, b) => longSide(a.width, a.height) - longSide(b.width, b.height));
  return sorted.find((f) => longSide(f.width, f.height) >= target) ?? sorted[sorted.length - 1];
}

export function normalizePexelsVideo(v: PexelsVideo): StockItem | null {
  const files = (v.video_files ?? []).filter((f): f is PexelsVideoFile & { width: number; height: number } =>
    f.file_type === "video/mp4" && Boolean(f.link) && Boolean(f.width) && Boolean(f.height));
  const download = pickBySize(files, TARGET_LONG_SIDE);
  const preview = pickBySize(files, 640);
  if (!download || !preview) return null;
  return {
    source: "pexels", id: String(v.id), type: "video", width: v.width || download.width, height: v.height || download.height,
    durationSec: v.duration || null, thumbUrl: v.image, previewUrl: preview.link, downloadUrl: download.link,
    author: v.user?.name ?? null, authorUrl: v.user?.url ?? null, pageUrl: v.url,
  };
}

export function normalizePexelsPhoto(p: PexelsPhoto): StockItem | null {
  const src = p.src ?? {};
  if (!src.original || !src.medium) return null;
  // Mesmo formato de parâmetros que o próprio Pexels usa nos tamanhos prontos.
  const side = p.width >= p.height ? "w" : "h";
  return {
    source: "pexels", id: String(p.id), type: "image", width: p.width, height: p.height, durationSec: null,
    thumbUrl: src.medium, previewUrl: src.large2x ?? src.large ?? src.medium,
    downloadUrl: `${src.original}?auto=compress&cs=tinysrgb&${side}=2400`,
    author: p.photographer ?? null, authorUrl: p.photographer_url ?? null, pageUrl: p.url,
  };
}

export function normalizePixabay(hit: PixabayHit, type: "video" | "image"): StockItem | null {
  const author = hit.user ?? null;
  const authorUrl = hit.user && hit.user_id ? `https://pixabay.com/users/${encodeURIComponent(hit.user)}-${hit.user_id}/` : null;
  if (type === "video") {
    const files = Object.values(hit.videos ?? {}).filter((f): f is PixabayVideoFile => Boolean(f?.url && f.width && f.height));
    const download = pickBySize(files, TARGET_LONG_SIDE);
    const preview = pickBySize(files, 640);
    const thumb = hit.videos?.medium?.thumbnail || hit.videos?.small?.thumbnail || hit.videos?.tiny?.thumbnail || files.find((f) => f.thumbnail)?.thumbnail;
    if (!download || !preview || !thumb) return null;
    return {
      source: "pixabay", id: String(hit.id), type, width: download.width, height: download.height, durationSec: hit.duration || null,
      thumbUrl: thumb, previewUrl: preview.url, downloadUrl: download.url, author, authorUrl, pageUrl: hit.pageURL,
    };
  }
  if (!hit.largeImageURL || !hit.webformatURL) return null;
  return {
    source: "pixabay", id: String(hit.id), type, width: hit.imageWidth ?? 1280, height: hit.imageHeight ?? 720, durationSec: null,
    thumbUrl: hit.webformatURL, previewUrl: hit.largeImageURL, downloadUrl: hit.largeImageURL, author, authorUrl, pageUrl: hit.pageURL,
  };
}

/** Pixabay não filtra vídeo por orientação: os do formato certo vêm primeiro. */
function orientFirst(items: StockItem[], format: StudioFormat): StockItem[] {
  const fits = (i: StockItem) => (format === "16:9" ? i.width >= i.height : i.height > i.width);
  return [...items.filter(fits), ...items.filter((i) => !fits(i))];
}

/* ------------------------------------------------------------ cliente */

export function createStockClient(db: Db, keys: StockKeys, fetcher: typeof fetch = fetch) {
  const keyOf = (source: KeyedSource) => keys[source]?.trim() || "";

  async function request(source: KeyedSource, url: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetcher(url, {
        headers: source === "pexels" ? { Authorization: keyOf("pexels") } : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new StudioError(`Não consegui falar com o ${STOCK_NAMES[source]}. Confira a internet e tente de novo.`, 502);
    }
    if (res.status === 401 || res.status === 403) throw new StudioError(`O ${STOCK_NAMES[source]} recusou a chave. Confira ${source === "pexels" ? "PEXELS_API_KEY" : "PIXABAY_API_KEY"} no .env.`, 502);
    if (res.status === 429) {
      throw new StudioError(source === "pexels"
        ? "Limite do Pexels atingido (200 buscas por hora). Use o Pixabay ou tente mais tarde."
        : "Limite do Pixabay atingido (100 buscas por minuto). Espere um minuto.", 429);
    }
    if (!res.ok) throw new StudioError(`O ${STOCK_NAMES[source]} recusou a busca (HTTP ${res.status}).`, 502);
    return res.json().catch(() => {
      throw new StudioError(`Resposta inválida do ${STOCK_NAMES[source]}.`, 502);
    });
  }

  async function fetchPage(q: Required<StockQuery>): Promise<StockPage> {
    if (isOpenArchive(q.source)) {
      const result = await searchOpenArchive({ ...q, source: q.source }, fetcher);
      return { ...result, items: orientFirst(result.items, q.format) };
    }
    if (q.source === "pexels") {
      const params = new URLSearchParams({
        query: q.query, orientation: q.format === "16:9" ? "landscape" : "portrait", locale: q.language,
        page: String(q.page), per_page: String(PER_PAGE),
      });
      const base = q.type === "video" ? "https://api.pexels.com/v1/videos/search" : "https://api.pexels.com/v1/search";
      const data = (await request("pexels", `${base}?${params}`)) as PexelsPage;
      const raw = q.type === "video" ? (data.videos ?? []).map(normalizePexelsVideo) : (data.photos ?? []).map(normalizePexelsPhoto);
      return { items: raw.filter((i): i is StockItem => i !== null), page: q.page, hasMore: Boolean(data.next_page) };
    }
    const params = new URLSearchParams({
      key: keyOf("pixabay"), q: q.query.slice(0, 100), lang: q.language.slice(0, 2), safesearch: "true",
      page: String(q.page), per_page: String(PER_PAGE),
    });
    if (q.type === "image") {
      params.set("image_type", "photo");
      params.set("orientation", q.format === "16:9" ? "horizontal" : "vertical");
    }
    const base = q.type === "video" ? "https://pixabay.com/api/videos/" : "https://pixabay.com/api/";
    const data = (await request("pixabay", `${base}?${params}`)) as PixabayPage;
    const items = (data.hits ?? []).map((h) => normalizePixabay(h, q.type)).filter((i): i is StockItem => i !== null);
    return { items: q.type === "video" ? orientFirst(items, q.format) : items, page: q.page, hasMore: q.page * PER_PAGE < (data.totalHits ?? 0) };
  }

  return {
    has: (source: StockSource) => isOpenArchive(source) || Boolean(keyOf(source)),

    /** Busca com cache de 24 h no banco (exigência do Pixabay; poupa o limite do Pexels). */
    async search(input: StockQuery): Promise<StockPage & { cached: boolean }> {
      const query = input.query.replace(/\s+/g, " ").trim();
      if (!query) throw new StudioError("Digite o que procurar.");
      if (query.length > 100) throw new StudioError("Use até 100 caracteres na busca.");
      if (!isOpenArchive(input.source) && !keyOf(input.source)) {
        throw new StudioError(`Sem chave do ${STOCK_NAMES[input.source]}: crie uma grátis e coloque ${input.source === "pexels" ? "PEXELS_API_KEY" : "PIXABAY_API_KEY"} no .env.`, 503);
      }
      const q: Required<StockQuery> = { ...input, query, page: Math.max(1, Math.min(50, Math.floor(input.page ?? 1))) };
      const key = [q.source, q.type, q.format, q.language, q.page, q.query.toLocaleLowerCase(q.language)].join("|");
      const { rows } = await db.query<{ response: StockPage }>(
        "select response from studio_search_cache where key = $1 and fetched_at > now() - interval '24 hours'", [key],
      );
      if (rows[0]) return { ...rows[0].response, cached: true };
      const page = await fetchPage(q);
      await db.query(
        `insert into studio_search_cache (key, response, fetched_at) values ($1, $2::jsonb, now())
         on conflict (key) do update set response = excluded.response, fetched_at = excluded.fetched_at`,
        [key, JSON.stringify(page)],
      );
      await db.query("delete from studio_search_cache where fetched_at < now() - interval '2 days'");
      return { ...page, cached: false };
    },
  };
}

export type StockClient = ReturnType<typeof createStockClient>;
