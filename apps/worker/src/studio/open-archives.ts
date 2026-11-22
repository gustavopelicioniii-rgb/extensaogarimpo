import type { StockItem, StockLicense, StockPage, StudioFormat, StudioLanguage } from "@minerador/core";
import { StudioError } from "./files";

interface OpenArchiveQuery {
  source: "commons" | "archive";
  type: "video" | "image";
  query: string;
  page: number;
  format: StudioFormat;
  language: StudioLanguage;
}

type Fields = Record<string, unknown>;
type MediaFile = { url: string; width: number; height: number; durationSec: number | null };

const COMMONS = "commons.wikimedia.org";
const COMMONS_UPLOAD = "upload.wikimedia.org";
const COMMONS_THUMB = "thumb.wikimedia.org";
const ARCHIVE = "https://archive.org";
const CC = "creativecommons.org";
const PUBLIC_DOMAIN = "public-domain";
const PD_MARK = "https://creativecommons.org/publicdomain/mark/1.0/";
const US_PD_CERTIFICATION = "https://creativecommons.org/publicdomain/certification/1.0/us/";
const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const PER_PAGE = 12;
const MAX_PAGE = 50;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_VIDEO_BYTES = 400_000_000;
const MAX_IMAGE_BYTES = 40_000_000;
const IMAGE_EXT = /\.(?:jpe?g|png|webp)$/i;
const IMAGE_MIME = /^image\/(?:jpeg|png|webp)$/i;
const WEBM = /\.webm$/i;
const WEBM_MIME = /^video\/webm(?:\s*;\s*codecs="(?:vp8|vp9|av1)(?:,\s*(?:opus|vorbis))?")?$/i;
const ARCHIVE_ID = /^[a-z0-9_][a-z0-9_.-]{0,99}$/i;

const record = (value: unknown): Fields | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : undefined;
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const str = (value: unknown): string => typeof value === "string" ? value.trim() : "";

function number(value: unknown): number | undefined {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value))) return;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function duration(value: unknown): number | null {
  const seconds = number(value);
  return seconds && seconds <= 36_000 ? seconds : null;
}

function dimensions(file: Fields): Pick<MediaFile, "width" | "height"> | undefined {
  const width = number(file.width), height = number(file.height);
  if (!width || !height || width > 20_000 || height > 20_000 || !Number.isInteger(width) || !Number.isInteger(height)) return;
  return { width, height };
}

function text(value: unknown): string {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return str(value).slice(0, 4000).replace(/<[^>]*>/g, " ")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, key: string) => {
      if (!key.startsWith("#")) return entities[key.toLowerCase()] ?? match;
      const cp = key[1]?.toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    }).replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, 200);
}

function trustedUrl(value: unknown, hosts: readonly string[], allowHttp = false): URL | undefined {
  const raw = str(value);
  if (!raw || raw.length > 2000) return;
  const candidate = raw.startsWith("//") ? "https:" + raw : raw;
  if (!URL.canParse(candidate)) return;
  const url = new URL(candidate);
  if (url.href.length > 2000 || !hosts.includes(url.hostname) || url.port || url.username || url.password) return;
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return;
  return url;
}

function commonsMedia(value: unknown, hosts: readonly string[], extension: RegExp): string | undefined {
  const url = trustedUrl(value, hosts);
  if (url?.pathname.startsWith("/wikipedia/commons/") && extension.test(url.pathname)) return url.href;
}

function licenseUrl(value: unknown): StockLicense | undefined {
  const url = trustedUrl(value, [CC, "www." + CC], true);
  if (!url) return;
  const path = url.pathname;
  if (/^\/publicdomain\/mark\/1\.0(?:\/deed(?:\.[a-z-]+)?)?\/?$/i.test(path)) {
    return { code: PUBLIC_DOMAIN, url: PD_MARK };
  }
  if (/^\/(?:licenses\/publicdomain|publicdomain\/certification\/1\.0\/us)(?:\/deed(?:\.[a-z-]+)?)?\/?$/i.test(path)) {
    return { code: PUBLIC_DOMAIN, url: US_PD_CERTIFICATION };
  }
  if (/^\/publicdomain\/zero\/1\.0(?:\/(?:deed(?:\.[a-z-]+)?|legalcode))?\/?$/i.test(path)) {
    return { code: "cc0", url: CC0 };
  }
  const match = /^\/licenses\/(by|by-sa)\/(1\.0|2\.0|2\.5|3\.0|4\.0)(\/(?!deed\b|legalcode\b)[a-z]{2,3})?(?:\/(?:deed(?:\.[a-z-]+)?|legalcode))?\/?$/i.exec(path);
  if (!match || (match[2] === "4.0" && match[3])) return;
  const code = match[1]?.toLowerCase() === "by" ? "cc-by" : "cc-by-sa";
  return { code, url: "https://creativecommons.org/licenses/" + match[1]?.toLowerCase() + "/" + match[2] + (match[3]?.toLowerCase() ?? "") + "/" };
}

function licenseLabel(value: unknown): { code: StockLicense["code"]; version?: string } | undefined {
  const label = str(value).toLowerCase().replace(/\.$/, "");
  if (/^(?:public[- ]domain(?: mark(?: 1\.0)?)?|pdm)$/.test(label)) return { code: "public-domain" };
  if (/^(?:cc[ -]?zero|cc0(?: 1\.0(?: universal)?)?)$/.test(label)) return { code: "cc0" };
  const cc = /^(?:cc[ -]by(-sa)?|creative commons attribution(?:[- ](share[- ]?alike))?)(?:[ -](1\.0|2\.0|2\.5|3\.0|4\.0)(?: (?:international|unported|generic))?)?$/.exec(label);
  if (cc) return { code: cc[1] || cc[2] ? "cc-by-sa" : "cc-by", version: cc[3] };
}

function matchesLicense(license: StockLicense, value: unknown): boolean {
  const asUrl = licenseUrl(value);
  if (asUrl) return asUrl.url === license.url;
  const label = licenseLabel(value);
  return label?.code === license.code && (!label.version || license.url.includes("/" + label.version + "/"));
}

function commonsLicense(meta: Fields, pageUrl: string): StockLicense | undefined {
  const get = (key: string) => record(meta[key])?.value;
  const restrictions = get("Restrictions");
  const url = get("LicenseUrl");
  const names = [get("License"), get("LicenseShortName")];
  if ([restrictions, url, ...names].some((value) => value != null && typeof value !== "string") || str(restrictions)) return;
  const labels = names.filter((label) => str(label))
    .map((label) => str(label).toLowerCase() === "pd" ? "public domain" : label);
  const license: StockLicense | undefined = str(url) ? licenseUrl(url)
    : labels.some((label) => licenseLabel(label)?.code === PUBLIC_DOMAIN) ? { code: PUBLIC_DOMAIN, url: pageUrl }
    : labels.some((label) => licenseLabel(label)?.code === "cc0") ? licenseUrl(CC0) : undefined;
  if (!license || !labels.every((label) => matchesLicense(license, label))) return;
  const copyrighted = str(get("Copyrighted")).toLowerCase();
  if ((license.code === PUBLIC_DOMAIN && copyrighted === "true") ||
      ((license.code === "cc-by" || license.code === "cc-by-sa") && copyrighted === "false")) return;
  return license;
}

function archiveLicense(metadata: Fields, pageUrl: string): StockLicense | undefined {
  const urls = Array.isArray(metadata.licenseurl) ? metadata.licenseurl : [metadata.licenseurl];
  const rights = Array.isArray(metadata.rights) ? metadata.rights : [metadata.rights];
  const stated = urls.filter((value) => value !== undefined && value !== null && value !== "");
  const declarations = rights.filter((value) => value !== undefined && value !== null && value !== "");
  const first = declarations[0];
  const license: StockLicense | undefined = stated.length ? licenseUrl(stated[0])
    : licenseUrl(first) ?? (licenseLabel(first)?.code === PUBLIC_DOMAIN ? { code: PUBLIC_DOMAIN, url: pageUrl } : undefined);
  if (!license || !stated.every((value) => licenseUrl(value)?.url === license.url) ||
      !declarations.every((value) => matchesLicense(license, value))) return;
  return license;
}

function pickBySize(files: MediaFile[], target: number): MediaFile | undefined {
  const side = (file: MediaFile) => Math.max(file.width, file.height);
  const sorted = files.sort((a, b) => side(a) - side(b));
  return sorted.find((file) => side(file) >= target) ?? sorted.at(-1);
}

function commonsVideo(info: Fields): { download: MediaFile; preview: MediaFile } | undefined {
  const size = dimensions(info);
  const original = commonsMedia(info.url, [COMMONS_UPLOAD], WEBM);
  const durationSec = duration(info.duration);
  const derivatives = array(info.derivatives).slice(0, 32).flatMap((value) => {
    const file = record(value);
    if (!file || !WEBM_MIME.test(str(file.type))) return [];
    const url = commonsMedia(file.src, [COMMONS_UPLOAD], WEBM);
    const size = dimensions(file);
    if (!url || !size || !new URL(url).pathname.startsWith("/wikipedia/commons/transcoded/")) return [];
    const bitsPerSec = number(file.bandwidth);
    if (bitsPerSec && durationSec && bitsPerSec * durationSec / 8 > MAX_VIDEO_BYTES) return [];
    return [{ ...size, url, durationSec }];
  });
  const download = original && size && WEBM_MIME.test(str(info.mime)) && (number(info.size) ?? 0) <= MAX_VIDEO_BYTES
    ? { ...size, url: original, durationSec } : pickBySize(derivatives, 1920);
  if (download) return { download, preview: pickBySize(derivatives, 640) ?? download };
}

function commonsItem(page: Fields, type: OpenArchiveQuery["type"]): StockItem | undefined {
  const id = number(page.pageid);
  const fileTitle = str(page.title);
  const info = record(array(type === "video" ? page.videoinfo : page.imageinfo)[0]);
  const metadata = record(info?.extmetadata);
  if (!Number.isSafeInteger(id) || !fileTitle.startsWith("File:") || !info || !metadata) return;
  const pageUrl = "https://" + COMMONS + "/wiki/Special:Redirect/page/" + id;
  const license = commonsLicense(metadata, pageUrl);
  if (!license) return;
  const size = dimensions(info);
  const image = commonsMedia(info.url, [COMMONS_UPLOAD], IMAGE_EXT);
  const thumb = commonsMedia(info.thumburl, [COMMONS_THUMB, COMMONS_UPLOAD], IMAGE_EXT);
  const video = type === "video" ? commonsVideo(info) : undefined;
  const download = type === "video" ? video?.download
    : image && size && IMAGE_MIME.test(str(info.mime)) && (number(info.size) ?? 0) <= MAX_IMAGE_BYTES
      ? { ...size, url: image, durationSec: null } : undefined;
  if (!download || (type === "video" && !thumb)) return;
  const author = text(record(metadata.Attribution)?.value) || text(record(metadata.Artist)?.value) || null;
  return {
    source: "commons", type, id: String(id), title: text(fileTitle.slice(5).replace(/\.[^.]+$/, "")),
    width: download.width, height: download.height, durationSec: download.durationSec, author, authorUrl: null,
    downloadUrl: download.url, previewUrl: video?.preview.url ?? thumb ?? download.url, thumbUrl: thumb ?? download.url,
    pageUrl, license,
  };
}

function archiveFilename(value: unknown): string | undefined {
  const name = str(value);
  if (!name || name.length > 500 || /[\\:\p{Cc}\p{Cs}]/u.test(name)) return;
  const segments = name.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) return;
  return segments.map(encodeURIComponent).join("/");
}

function archiveItem(data: Fields, id: string, type: OpenArchiveQuery["type"]): StockItem | undefined {
  const metadata = record(data.metadata);
  if (!metadata || metadata.identifier !== id || metadata.mediatype !== (type === "video" ? "movies" : "image")) return;
  if (type === "video" && ![metadata.collection, ...array(metadata.collection)].includes("prelinger")) return;
  const restricted = metadata["access-restricted-item"];
  if (restricted && restricted !== "false") return;
  const pageUrl = ARCHIVE + "/details/" + id;
  const license = archiveLicense(metadata, pageUrl);
  if (!license) return;

  const files = array(data.files).slice(0, 3000).flatMap((value) => {
    const file = record(value);
    if (!file || (file.private && file.private !== "false")) return [];
    if ((file.licenseurl || file.rights) && archiveLicense(file, pageUrl)?.url !== license.url) return [];
    const name = archiveFilename(file.name);
    const size = number(file.size) ?? 0;
    if (!name) return [];
    const url = ARCHIVE + "/download/" + id + "/" + name;
    if (url.length > 2000) return [];
    const format = str(file.format);
    const valid = type === "video"
      ? (/\.(?:mp4|m4v)$/i.test(name) && /^(?:h\.264(?: IA)?|(?:HiRes |512Kb )?MPEG4)$/i.test(format)) ||
        (WEBM.test(name) && /^WebM$/i.test(format))
      : IMAGE_EXT.test(name) && /^(?:JPEG|PNG|WebP)$/i.test(format) && file.source === "original";
    if (!valid || size > (type === "video" ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) return [];
    return [{
      ...(dimensions(file) ?? { width: 1, height: 1 }),
      url,
      durationSec: type === "video" ? duration(file.length) : null,
    }];
  });
  const download = pickBySize(files, type === "video" ? 1920 : 2400);
  if (!download) return;
  const author = (Array.isArray(metadata.creator) ? metadata.creator.slice(0, 5).map(text).filter(Boolean).join(", ") : text(metadata.creator)).slice(0, 200);
  return {
    source: "archive", id, type, title: text(metadata.title) || undefined, author: author || null, authorUrl: null,
    width: download.width, height: download.height, durationSec: download.durationSec,
    downloadUrl: download.url, previewUrl: download.url,
    thumbUrl: ARCHIVE + "/services/img/" + id, pageUrl, license,
  };
}

const sourceName = (source: OpenArchiveQuery["source"]) => source === "commons" ? "Wikimedia Commons" : "Internet Archive";
const badResponse = (source: OpenArchiveQuery["source"]) => new StudioError("Resposta inválida do " + sourceName(source) + ".", 502);

async function request(url: string, q: OpenArchiveQuery, fetcher: typeof fetch, signal: AbortSignal): Promise<Fields> {
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetcher(url, {
        redirect: "error", signal,
        headers: { Accept: "application/json", "User-Agent": "Garimpo Studio/1.0 (licensed stock search)" },
      });
    } catch {
      throw new StudioError("Não consegui falar com o " + sourceName(q.source) + ".", 502);
    }
    // O Wikimedia limita rajadas (HTTP 429): espera o pedido do servidor (até 4 s) e tenta mais uma vez.
    if (response.status !== 429 || attempt > 0 || signal.aborted) break;
    await response.body?.cancel();
    const wait = Math.min(4000, Math.max(1000, (Number(response.headers.get("retry-after")) || 2) * 1000));
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new StudioError(sourceName(q.source) + " recusou a busca (HTTP " + response.status + ").", response.status === 429 ? 429 : 502);
  }
  if (!response.body || Number(response.headers.get("content-length")) > MAX_JSON_BYTES) {
    await response.body?.cancel();
    throw badResponse(q.source);
  }

  const reader = response.body.getReader();
  try {
    const decoder = new TextDecoder();
    let size = 0;
    let json = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BYTES) throw badResponse(q.source);
      json += decoder.decode(value, { stream: true });
    }
    const data = record(JSON.parse(json + decoder.decode()));
    if (!data || data.error) throw badResponse(q.source);
    return data;
  } catch {
    await reader.cancel().catch(() => {});
    throw badResponse(q.source);
  } finally {
    reader.releaseLock();
  }
}

async function searchCommons(q: OpenArchiveQuery, terms: string[], fetcher: typeof fetch, signal: AbortSignal): Promise<StockPage> {
  const video = q.type === "video";
  const prop = video ? "videoinfo" : "imageinfo";
  const prefix = video ? "vi" : "ii";
  const params = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", generator: "search", gsrnamespace: "6",
    gsrsearch: terms.map((term) => '"' + term + '"').join(" ") + (video ? " filetype:video" : " filetype:bitmap"),
    gsrlimit: String(PER_PAGE), gsroffset: String((q.page - 1) * PER_PAGE), prop,
    [prefix + "prop"]: "url|size|mime|extmetadata" + (video ? "|derivatives" : ""),
    [prefix + "urlwidth"]: "400", [prefix + "extmetadatalanguage"]: "en",
    [prefix + "extmetadatafilter"]: "License|LicenseShortName|LicenseUrl|Restrictions|Copyrighted|Artist|Attribution",
    uselang: q.language.slice(0, 2),
  });
  const data = await request("https://" + COMMONS + "/w/api.php?" + params, q, fetcher, signal);
  const pages = record(data.query)?.pages;
  if (pages === undefined && data.batchcomplete === true && data.query === undefined) {
    return { items: [], page: q.page, hasMore: false };
  }
  if (!Array.isArray(pages)) throw badResponse(q.source);
  const items = pages.slice(0, PER_PAGE).map(record).filter((page): page is Fields => Boolean(page))
    .sort((a, b) => (number(a.index) ?? Infinity) - (number(b.index) ?? Infinity))
    .map((page) => commonsItem(page, q.type)).filter((item): item is StockItem => Boolean(item));
  return { items, page: q.page, hasMore: (number(record(data.continue)?.gsroffset) ?? 0) > (q.page - 1) * PER_PAGE };
}

async function searchArchive(q: OpenArchiveQuery, terms: string[], fetcher: typeof fetch, signal: AbortSignal): Promise<StockPage> {
  const scope = q.type === "video" ? "mediatype:movies AND collection:prelinger" : "mediatype:image";
  const query = scope + ' AND (' + terms.map((term) => '"' + term + '"').join(" AND ") + ')';
  const params = new URLSearchParams({ q: query, "fl[]": "identifier", rows: String(PER_PAGE), page: String(q.page), output: "json" });
  const data = await request(ARCHIVE + "/advancedsearch.php?" + params, q, fetcher, signal);
  const results = record(data.response);
  if (!results || !Array.isArray(results.docs)) throw badResponse(q.source);
  const ids = Array.from(new Set(results.docs.slice(0, PER_PAGE).map((doc) => str(record(doc)?.identifier)).filter((id) => ARCHIVE_ID.test(id))));
  const items: StockItem[] = [];
  let firstFailure: unknown;
  let receivedMetadata = false;
  for (let i = 0; i < ids.length && !signal.aborted; i += 4) {
    const batch = await Promise.allSettled(ids.slice(i, i + 4).map(async (id) => {
      const metadata = await request(ARCHIVE + "/metadata/" + id, q, fetcher, signal);
      const item = archiveItem(metadata, id, q.type);
      receivedMetadata = true;
      return item;
    }));
    for (const result of batch) {
      if (result.status === "fulfilled" && result.value) items.push(result.value);
      if (result.status === "rejected") firstFailure ??= result.reason;
    }
  }
  if (!receivedMetadata && ids.length) throw firstFailure ?? badResponse(q.source);
  return { items, page: q.page, hasMore: q.page * PER_PAGE < (number(results.numFound) ?? 0) };
}

/** Consultas de mídia aberta, sem baixar os arquivos encontrados. */
export async function searchOpenArchive(input: OpenArchiveQuery, fetcher: typeof fetch): Promise<StockPage> {
  const page = Number.isFinite(input.page) ? Math.max(1, Math.min(MAX_PAGE, Math.floor(input.page))) : 1;
  const terms = input.query.slice(0, 100).match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
  if (!terms.length) return { items: [], page, hasMore: false };
  const q = { ...input, page };
  const signal = AbortSignal.timeout(18_000);
  const result = await (q.source === "commons" ? searchCommons(q, terms, fetcher, signal) : searchArchive(q, terms, fetcher, signal));
  const fits = (item: StockItem) => item.width === 1 && item.height === 1 ? false
    : q.format === "16:9" ? item.width >= item.height : item.height > item.width;
  return {
    items: [...result.items.filter(fits), ...result.items.filter((item) => !fits(item))],
    page, hasMore: page < MAX_PAGE && result.hasMore,
  };
}
