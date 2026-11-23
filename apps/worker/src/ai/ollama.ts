import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LlmAuthError, LlmImageError, LlmOutputError, type JsonRequest, type JsonResult, type Llm } from "./llm";

/**
 * Modelo local pelo Ollama (sem custo, sem limite diário). Imagens por URL são baixadas aqui e enviadas em base64,
 * porque o Ollama não busca URLs. Só aceita hosts locais para o servidor do Ollama.
 */
export const DEFAULT_OLLAMA_MODEL = "gemma3:4b";
export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";
const IMAGE_HOSTS = /(^|\.)(ytimg\.com|ggpht\.com|googleusercontent\.com)$/i;
const MAX_IMAGE_BYTES = 4_000_000;

export function ollamaHost(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.OLLAMA_HOST?.trim() || DEFAULT_OLLAMA_HOST;
  const url = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`);
  if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(url.hostname)) throw new LlmAuthError("OLLAMA_HOST precisa apontar para este computador.");
  return url.origin;
}

const TILE_W = 448;
const TILE_H = 336;

/**
 * Junta várias imagens numa grade (FFmpeg). No CPU cada imagem custa ~40 s no modelo de visão; a grade custa uma só.
 * Devolve null se o FFmpeg não estiver disponível (aí as imagens vão separadas).
 */
export async function gridImage(images: readonly string[], ffmpeg = process.env.GARIMPO_FFMPEG?.trim() || "ffmpeg"): Promise<string | null> {
  if (images.length < 2) return null;
  const dir = await mkdtemp(join(tmpdir(), "garimpo-grid-"));
  try {
    const inputs: string[] = [];
    for (const [i, b64] of images.entries()) {
      const file = join(dir, `${i}.img`);
      await writeFile(file, Buffer.from(b64, "base64"));
      inputs.push("-i", file);
    }
    const cols = images.length <= 4 ? 2 : 3;
    const scaled = images.map((_, i) => `[${i}:v]scale=${TILE_W}:${TILE_H}:force_original_aspect_ratio=decrease,pad=${TILE_W}:${TILE_H}:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1[t${i}]`);
    const layout = images.map((_, i) => `${(i % cols) * TILE_W}_${Math.floor(i / cols) * TILE_H}`).join("|");
    const filter = `${scaled.join(";")};${images.map((_, i) => `[t${i}]`).join("")}xstack=inputs=${images.length}:layout=${layout}:fill=white[out]`;
    const out = join(dir, "grid.jpg");
    const code = await new Promise<number>((resolve) => {
      const p = spawn(ffmpeg, ["-y", "-loglevel", "error", ...inputs, "-filter_complex", filter, "-map", "[out]", "-frames:v", "1", "-q:v", "3", out], { stdio: "ignore", windowsHide: true });
      p.on("error", () => resolve(-1));
      p.on("close", (c) => resolve(c ?? -1));
    });
    return code === 0 ? (await readFile(out)).toString("base64") : null;
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export class OllamaLlm implements Llm {
  readonly model: string;
  private readonly host: string;
  private readonly fetcher: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(opts: { model?: string; host?: string; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}) {
    this.model = opts.model?.trim() || DEFAULT_OLLAMA_MODEL;
    this.host = opts.host ?? ollamaHost();
    this.fetcher = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private async imageBase64(url: string): Promise<string> {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !IMAGE_HOSTS.test(parsed.hostname)) throw new LlmImageError("Imagem fora dos hosts do YouTube.");
    const res = await this.fetcher(url, { signal: AbortSignal.timeout(15_000), redirect: "follow" });
    if (!res.ok) throw new LlmImageError(`Imagem indisponível (HTTP ${res.status}).`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) throw new LlmImageError("Imagem grande demais.");
    return buf.toString("base64");
  }

  /** O servidor do Ollama responde? (consulta leve, sem carregar o modelo) */
  private async alive(): Promise<boolean> {
    try {
      const res = await this.fetcher(`${this.host}/api/version`, { signal: AbortSignal.timeout(10_000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async completeJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const texts: string[] = [];
    const images: string[] = [];
    for (const block of req.content) {
      if (block.type === "text") texts.push(block.text);
      else if (block.type === "image") {
        const source = block.source;
        if (source.type === "url") images.push(await this.imageBase64(source.url));
        else if (source.type === "base64") images.push(source.data);
        else throw new LlmImageError("Formato de imagem não suportado.");
      } else throw new LlmOutputError("Conteúdo não suportado pelo modelo local.", null);
    }
    let sent = images;
    if (images.length > 1) {
      const grid = await gridImage(images);
      if (grid) {
        sent = [grid];
        texts.push(`(As ${images.length} imagens acima foram juntadas numa única grade, da esquerda para a direita e de cima para baixo, na mesma ordem.)`);
      }
    }
    const payload = JSON.stringify({
      model: this.model,
      stream: false,
      format: req.jsonSchema,
      options: { temperature: 0, num_predict: Math.min(req.maxTokens ?? 2000, 4000) },
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: texts.join("\n\n"), ...(sent.length ? { images: sent } : {}) },
      ],
    });
    // Erro 5xx ou pedido sem resposta (tempo esgotado, PC em suspensão, Ollama reiniciando) costuma ser
    // passageiro: tenta de novo e, se insistir, falha só este pedido (LlmOutputError), sem derrubar o lote.
    // O lote só para (LlmAuthError) quando o Ollama não responde nem à consulta de versão.
    let res: Response | null = null;
    let lastStatus = 0;
    let networkFailure = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      networkFailure = false;
      try {
        res = await this.fetcher(`${this.host}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(600_000), body: payload });
      } catch {
        res = null;
        networkFailure = true;
        if (attempt < 2) await this.sleep(30_000 * (attempt + 1));
        continue;
      }
      if (res.status < 500) break;
      lastStatus = res.status;
      await res.text().catch(() => "");
      res = null;
      if (attempt < 2) await this.sleep(5_000 * (attempt + 1));
    }
    if (!res && networkFailure && !(await this.alive()))
      throw new LlmAuthError(`O Ollama não respondeu em ${this.host}. Abra o Ollama e confira se o modelo ${this.model} foi baixado.`);
    if (!res)
      throw new LlmOutputError(
        networkFailure
          ? "O Ollama não respondeu a este pedido mesmo depois de tentar de novo."
          : `O Ollama falhou neste pedido (HTTP ${lastStatus}) mesmo depois de tentar de novo.`,
        null,
      );
    if (res.status === 404) throw new LlmAuthError(`Modelo ${this.model} não encontrado no Ollama. Rode: ollama pull ${this.model}`);
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      if (images.length && /image|vision|multimodal/i.test(detail)) throw new LlmImageError("O modelo local não aceita imagens.");
      throw new LlmAuthError(`O Ollama recusou a chamada (HTTP ${res.status}).`);
    }
    const body = (await res.json()) as { model?: string; message?: { content?: string }; done_reason?: string; prompt_eval_count?: number; eval_count?: number };
    const usage = { model: `ollama/${body.model ?? this.model}`, inputTokens: body.prompt_eval_count ?? 0, outputTokens: body.eval_count ?? 0, costUsd: 0 };
    if (body.done_reason === "length") throw new LlmOutputError("Resposta local cortada pelo limite de tokens.", usage);
    let raw: unknown;
    try {
      raw = JSON.parse((body.message?.content ?? "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
    } catch {
      throw new LlmOutputError("O modelo local retornou JSON inválido.", usage);
    }
    const parsed = req.schema.safeParse(raw);
    if (!parsed.success) throw new LlmOutputError("A resposta local não corresponde ao formato exigido.", usage);
    return { data: parsed.data, usage };
  }
}
