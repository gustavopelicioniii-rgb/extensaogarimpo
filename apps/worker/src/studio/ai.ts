import type { StudioLanguage, StudioScene } from "@minerador/core";
import { z } from "zod";
import { LlmAuthError, LlmOutputError, LlmRefusalError } from "../ai/llm";
import { addAiUsage, aiCostOn } from "../db/ai-repo";
import type { AiContext } from "../jobs/classify";
import { StudioError } from "./files";

const LANGUAGE_NAME: Record<StudioLanguage, string> = { "pt-BR": "português do Brasil", "en-US": "inglês dos Estados Unidos", "es-ES": "espanhol" };

async function checkBudget(ctx: AiContext) {
  const clock = ctx.clock ?? (() => new Date());
  if (ctx.rules.aiDailyBudgetUsd > 0 && (await aiCostOn(ctx.db, clock())) >= ctx.rules.aiDailyBudgetUsd) {
    throw new StudioError("O orçamento diário de IA acabou (regra aiDailyBudgetUsd). Tente amanhã ou aumente o limite.", 429);
  }
}

async function track<T>(ctx: AiContext, run: () => Promise<{ data: T; usage: { model: string; inputTokens: number; outputTokens: number;costUsd?:number } }>): Promise<T> {
  const clock = ctx.clock ?? (() => new Date());
  try {
    const res = await run();
    await addAiUsage(ctx.db, clock(), res.usage.model, res.usage.inputTokens, res.usage.outputTokens, res.usage.costUsd);
    return res.data;
  } catch (error) {
    if ((error instanceof LlmRefusalError || error instanceof LlmOutputError) && error.usage) {
      await addAiUsage(ctx.db, clock(), error.usage.model, error.usage.inputTokens, error.usage.outputTokens, error.usage.costUsd);
    }
    if (error instanceof LlmAuthError) throw new StudioError(error.message, 503);
    throw error;
  }
}

/* ------------------------------------------------------------ buscas e frases das cenas */

const KeywordsSchema = z.object({ scenes: z.array(z.object({ n: z.number().int(), query: z.string(), headline: z.string() })) });
const KEYWORDS_JSON = {
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["n", "query", "headline"],
        properties: {
          n: { type: "integer", description: "número da cena na lista" },
          query: { type: "string", description: "2 a 4 palavras em inglês para buscar vídeo/foto de banco" },
          headline: { type: "string", description: "frase de até 7 palavras para um cartão de texto, no idioma do roteiro" },
        },
      },
    },
  },
} as const;

const KEYWORDS_SYSTEM = `Você ajuda a montar vídeos narrados com imagens de bancos gratuitos (Pexels e Pixabay).
Para cada cena do roteiro, escreva:
- query: 2 a 4 palavras EM INGLÊS que descrevam algo FILMÁVEL e concreto que ilustre a fala (lugar, objeto, ação, clima).
  Bancos de mídia não têm marcas, jogos, celebridades nem personagens: troque por uma cena genérica equivalente
  (ex.: "GTA 6 download" → "console download progress"; "Elon Musk" → "businessman stage speech").
  Varie as buscas entre cenas vizinhas para não repetir a mesma imagem.
- headline: até 7 palavras que resumam a cena para um cartão de texto, no idioma do roteiro, sem ponto final.
Responda uma entrada para cada cena, usando o número dela.`;

export async function improveScenes(
  ctx: AiContext,
  scenes: Pick<StudioScene, "id" | "text">[],
  opts: { title: string; language: StudioLanguage; log?: (msg: string) => void; progress?: (p: number) => void },
): Promise<Map<string, { query: string; headline: string }>> {
  const out = new Map<string, { query: string; headline: string }>();
  const BATCH = 40;
  for (let i = 0; i < scenes.length; i += BATCH) {
    await checkBudget(ctx);
    const batch = scenes.slice(i, i + BATCH);
    const list = batch.map((s, n) => `${n + 1}. ${s.text.replace(/\s+/g, " ").slice(0, 600)}`).join("\n");
    const data = await track(ctx, () => ctx.llm.completeJson({
      system: KEYWORDS_SYSTEM,
      content: [{ type: "text", text: `Vídeo: ${opts.title}\nIdioma do roteiro: ${LANGUAGE_NAME[opts.language]}\n\nCenas:\n${list}` }],
      jsonSchema: KEYWORDS_JSON,
      schema: KeywordsSchema,
      maxTokens: 8000,
    }));
    for (const item of data.scenes) {
      const scene = batch[item.n - 1];
      const query = item.query.replace(/\s+/g, " ").trim().slice(0, 100);
      if (scene && query) out.set(scene.id, { query, headline: item.headline.replace(/[.]+$/, "").trim().slice(0, 120) });
    }
    opts.log?.(`  ${Math.min(i + BATCH, scenes.length)}/${scenes.length} cenas`);
    opts.progress?.(Math.min(1, (i + BATCH) / scenes.length));
  }
  return out;
}

/* ------------------------------------------------------------ roteiro */

const ScriptSchema = z.object({ title: z.string(), script: z.string() });
const SCRIPT_JSON = {
  type: "object",
  additionalProperties: false,
  required: ["title", "script"],
  properties: {
    title: { type: "string", description: "título do vídeo" },
    script: { type: "string", description: "texto narrado, em parágrafos separados por uma linha em branco" },
  },
} as const;

export interface ScriptRequest {
  topic: string;
  minutes: number;
  language: StudioLanguage;
  notes?: string;
  reference?: string;
}

export async function writeScript(ctx: AiContext, req: ScriptRequest): Promise<{ title: string; script: string }> {
  await checkBudget(ctx);
  const words = Math.round(req.minutes * 155);
  const system = `Você escreve roteiros ORIGINAIS de narração para vídeos do YouTube sem rosto (voz + imagens de banco).
Regras:
- Escreva só o texto que será falado: sem títulos, marcações, colchetes, emojis nem instruções de edição.
- Parágrafos curtos (2 a 4 frases), separados por uma linha em branco. Cada parágrafo vira um bloco do vídeo.
- Abra com um gancho forte nos primeiros 15 segundos, entregue o que o título promete e feche com uma chamada para comentar.
- Não invente números, datas ou citações: se não tiver certeza de um fato, fale de forma geral.
- Se houver um texto de referência, use-o só para entender o assunto e a estrutura que funcionou. Não copie frases,
  não parafraseie trecho por trecho e traga um ângulo próprio: o vídeo precisa ser original para não cair na regra
  de conteúdo reutilizado do YouTube.`;
  const parts = [
    `Tema ou título: ${req.topic.trim()}`,
    `Idioma: ${LANGUAGE_NAME[req.language]}`,
    `Tamanho: cerca de ${words} palavras (${req.minutes} min de narração).`,
    req.notes?.trim() ? `Pedidos do autor: ${req.notes.trim()}` : "",
    req.reference?.trim() ? `Texto de referência (não copiar):\n"""\n${req.reference.trim().slice(0, 60_000)}\n"""` : "",
  ].filter(Boolean);
  const data = await track(ctx, () => ctx.llm.completeJson({
    system,
    content: [{ type: "text", text: parts.join("\n\n") }],
    jsonSchema: SCRIPT_JSON,
    schema: ScriptSchema,
    maxTokens: Math.min(32_000, 2_000 + words * 3),
  }));
  const script = data.script.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!script) throw new StudioError("A IA não devolveu o roteiro. Tente de novo.", 502);
  return { title: data.title.trim().slice(0, 150), script };
}

