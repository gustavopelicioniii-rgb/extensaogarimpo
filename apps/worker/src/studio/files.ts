import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { extname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Pastas do Estúdio dentro de .data/studio. */
export const STUDIO_DIRS = ["media", "uploads", "voice", "renders"] as const;
export type StudioDir = (typeof STUDIO_DIRS)[number];
export const isStudioDir = (value: string): value is StudioDir => (STUDIO_DIRS as readonly string[]).includes(value);

export class StudioError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 413 | 429 | 502 | 503 = 400) {
    super(message);
  }
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
export const isSafeName = (name: unknown): name is string => typeof name === "string" && SAFE_NAME.test(name) && !name.includes("..");

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg",
  ".txt": "text/plain; charset=utf-8",
};
export const contentTypeOf = (name: string) => TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";

export const MEDIA_EXTENSIONS = [".mp4", ".m4v", ".webm", ".mov", ".jpg", ".jpeg", ".png", ".webp"];
export const AUDIO_EXTENSIONS = [".mp3", ".wav", ".m4a", ".aac", ".ogg"];

export class StudioFiles {
  constructor(readonly root: string) {}

  dir(dir: StudioDir): string {
    const path = join(this.root, dir);
    mkdirSync(path, { recursive: true });
    return path;
  }

  path(dir: StudioDir, name: string): string {
    if (!isSafeName(name)) throw new StudioError("Nome de arquivo inválido.");
    return join(this.dir(dir), name);
  }

  exists(dir: StudioDir, name: string | null | undefined): boolean {
    return isSafeName(name) && existsSync(join(this.root, dir, name));
  }

  remove(dir: StudioDir, name: string): void {
    try {
      unlinkSync(this.path(dir, name));
    } catch {
      /* já não existe */
    }
  }

  list(dir: StudioDir): { name: string; size: number; mtimeMs: number }[] {
    const path = join(this.root, dir);
    if (!existsSync(path)) return [];
    return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
      if (!entry.isFile() || !isSafeName(entry.name)) return [];
      try {
        const stat = statSync(join(path, entry.name));
        return [{ name: entry.name, size: stat.size, mtimeMs: stat.mtimeMs }];
      } catch {
        return [];
      }
    });
  }

  usage(): { bytes: number; files: number } {
    let bytes = 0;
    let files = 0;
    for (const dir of STUDIO_DIRS) {
      for (const file of this.list(dir)) {
        bytes += file.size;
        files += 1;
      }
    }
    return { bytes, files };
  }
}

/** Responde um arquivo com suporte a Range: o <video> e o Remotion pedem trechos. */
export function fileResponse(path: string, range: string | undefined, opts: { download?: string } = {}): Response {
  const size = statSync(path).size;
  const headers = new Headers({ "content-type": contentTypeOf(path), "accept-ranges": "bytes", "cache-control": "no-store" });
  if (opts.download) headers.set("content-disposition", `attachment; filename="${opts.download.replace(/[^\w.\- ]/g, "_")}"`);
  const match = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (match && (match[1] || match[2])) {
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    headers.set("content-range", `bytes ${start}-${end}/${size}`);
    headers.set("content-length", String(end - start + 1));
    return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, { status: 206, headers });
  }
  headers.set("content-length", String(size));
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, { status: 200, headers });
}

/** Grava um stream em arquivo com limite de tamanho. Escreve num .part e só renomeia no fim. */
export async function saveStream(body: ReadableStream<Uint8Array> | null, target: string, maxBytes: number): Promise<number> {
  if (!body) throw new StudioError("Arquivo vazio.");
  const partial = `${target}.${randomUUID()}.part`;
  let bytes = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      if (bytes > maxBytes) done(new StudioError(`O arquivo passa do limite de ${Math.round(maxBytes / 1_000_000)} MB.`, 413));
      else done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as import("node:stream/web").ReadableStream), limit, createWriteStream(partial));
    if (!bytes) throw new StudioError("Arquivo vazio.");
    renameSync(partial, target);
    return bytes;
  } catch (error) {
    try {
      unlinkSync(partial);
    } catch {
      /* nada a limpar */
    }
    throw error;
  }
}

/** Só baixamos dos bancos de mídia conhecidos (e sempre por HTTPS). */
const DOWNLOAD_HOSTS = [
  /^videos\.pexels\.com$/, /^images\.pexels\.com$/, /^player\.vimeo\.com$/,
  /^cdn\.pixabay\.com$/, /^pixabay\.com$/,
  /^(?:upload|thumb)\.wikimedia\.org$/,
  /^(?:www\.)?archive\.org$/, /^(?:ia\d+|dn\d+(?:-bkp)?)\.(?:us|ca)\.archive\.org$/,
];
export function allowedDownload(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && DOWNLOAD_HOSTS.some((host) => host.test(u.hostname));
  } catch {
    return false;
  }
}

export async function downloadTo(
  url: string,
  target: string,
  opts: { fetcher?: typeof fetch; maxBytes: number; accept: RegExp; timeoutMs?: number },
): Promise<number> {
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 180_000);
  const fetcher = opts.fetcher ?? fetch;
  let res: Response;
  for (let redirects = 0; ; redirects++) {
    if (!allowedDownload(url)) throw new StudioError("Endereço de mídia fora dos bancos permitidos.");
    res = await fetcher(url, { signal, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const location = res.headers.get("location");
    await res.body?.cancel();
    if (!location || redirects >= 4) throw new StudioError("O banco de mídia não entregou um endereço de download válido.", 502);
    url = new URL(location, url).href;
  }
  if (!res.ok) throw new StudioError(`O banco de mídia não entregou o arquivo (HTTP ${res.status}).`, 502);
  const type = res.headers.get("content-type") ?? "";
  if (!opts.accept.test(type)) throw new StudioError(`Tipo de arquivo inesperado (${type || "sem tipo"}).`, 502);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > opts.maxBytes) throw new StudioError("Arquivo grande demais para o Estúdio.", 413);
  return saveStream(res.body, target, opts.maxBytes);
}
