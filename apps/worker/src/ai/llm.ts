import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/** Modelos que aceitam o fallback do servidor quando recusam (`fallbacks: "default"`). */
const SERVER_FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
/** Modelos atuais que aceitam `output_config.effort`. */
const EFFORT_MODELS = new Set([...SERVER_FALLBACK_MODELS, "claude-haiku-5-5", "claude-sonnet-5", "claude-opus-4-8", "claude-opus-4-7"]);

export interface LlmUsage {
  /** Modelo que respondeu (pode ser o de fallback). */
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
}

export interface JsonRequest<T> {
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  /** JSON Schema enviado em output_config.format (objetos com additionalProperties: false). */
  jsonSchema: Record<string, unknown>;
  /** Validação local da resposta. */
  schema: z.ZodType<T>;
  maxTokens?: number;
}

export interface JsonResult<T> {
  data: T;
  usage: LlmUsage;
}

export interface Llm {
  readonly model: string;
  completeJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>>;
}

/** O modelo recusou (stop_reason "refusal"), mesmo após o fallback. */
export class LlmRefusalError extends Error {
  constructor(
    message: string,
    readonly usage: LlmUsage,
  ) {
    super(message);
    this.name = "LlmRefusalError";
  }
}

/** Resposta cortada, JSON inválido ou fora do schema. */
export class LlmOutputError extends Error {
  constructor(
    message: string,
    readonly usage: LlmUsage | null,
  ) {
    super(message);
    this.name = "LlmOutputError";
  }
}

/** Credencial ausente/inválida ou sem permissão: não adianta continuar o lote. */
export class LlmAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmAuthError";
  }
}

/** A requisição foi rejeitada por causa das imagens (ex.: capa que não abre). */
export class LlmImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmImageError";
  }
}

function usageOf(res: Anthropic.Beta.BetaMessage): LlmUsage {
  const u = res.usage;
  return {
    model: res.model,
    inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    outputTokens: u.output_tokens,
  };
}

export class ClaudeLlm implements Llm {
  readonly model: string;
  private readonly client: Anthropic;

  constructor(opts: { model?: string; client?: Anthropic } = {}) {
    this.model = opts.model?.trim() || DEFAULT_CLAUDE_MODEL;
    try {
      // Sem argumentos: usa ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN ou o perfil do `ant auth login`.
      this.client = opts.client ?? new Anthropic();
    } catch (error) {
      throw new LlmAuthError(`Credencial do Claude não encontrada (defina ANTHROPIC_API_KEY no .env): ${(error as Error).message}`);
    }
  }

  async completeJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const withFallback = SERVER_FALLBACK_MODELS.has(this.model);
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: req.maxTokens ?? 8000,
        system: req.system,
        messages: [{ role: "user", content: req.content }],
        output_config: {
          // Classificação e extração: esforço baixo costuma bastar e custa menos.
          ...(EFFORT_MODELS.has(this.model) ? { effort: "low" as const } : {}),
          format: { type: "json_schema", schema: req.jsonSchema },
        },
        ...(withFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        throw new LlmAuthError(`Claude recusou a credencial: ${error.message}`);
      }
      if (error instanceof Anthropic.BadRequestError && /image/i.test(error.message)) {
        throw new LlmImageError(error.message);
      }
      // Sem nenhuma credencial o SDK lança um Error comum (não um APIError) antes de chamar a API.
      if (!(error instanceof Anthropic.APIError) && error instanceof Error && /resolve authentication/i.test(error.message)) {
        throw new LlmAuthError("Nenhuma credencial do Claude: defina ANTHROPIC_API_KEY no .env (ou rode `ant auth login`).");
      }
      throw error;
    }

    const usage = usageOf(res);
    if (res.stop_reason === "refusal") {
      const category = res.stop_details?.category ?? "sem categoria";
      throw new LlmRefusalError(`Claude recusou (${category})`, usage);
    }
    if (res.stop_reason === "max_tokens") throw new LlmOutputError("Resposta cortada (max_tokens)", usage);

    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new LlmOutputError(`JSON inválido: ${text.slice(0, 120)}`, usage);
    }
    const parsed = req.schema.safeParse(raw);
    if (!parsed.success) throw new LlmOutputError(`Resposta fora do formato: ${parsed.error.message.slice(0, 200)}`, usage);
    return { data: parsed.data, usage };
  }
}
