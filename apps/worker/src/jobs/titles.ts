import { z } from "zod";
import { LlmAuthError, LlmOutputError, LlmRefusalError } from "../ai/llm";
import { addAiUsage, aiCostOn, saveTitleAnalyses, titlesToAnalyze, type TitleAnalysis, type TitleRow } from "../db/ai-repo";
import type { AiContext } from "./classify";

export const TRIGGERS = [
  "curiosidade",
  "medo",
  "misterio",
  "segredo",
  "choque",
  "lista",
  "comparacao",
  "historia",
  "tutorial",
  "urgencia",
  "emocao",
  "polemica",
  "desafio",
  "outro",
] as const;

const TitlesSchema = z.object({
  items: z.array(z.object({ id: z.string(), template: z.string(), trigger: z.enum(TRIGGERS), theme: z.string() })),
});

const TITLES_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "template", "trigger", "theme"],
        properties: {
          id: { type: "string", description: "o número do título na lista" },
          template: { type: "string", description: "o molde do título com as partes trocáveis entre colchetes" },
          trigger: { type: "string", enum: [...TRIGGERS], description: "gatilho principal" },
          theme: { type: "string", description: "assunto do vídeo em 2 a 5 palavras, em português" },
        },
      },
    },
  },
} as const;

const SYSTEM = `Você extrai o "molde" de títulos de vídeos do YouTube que tiveram muito mais views que o normal do canal.

O molde mantém a estrutura e as palavras de efeito do título e troca as partes específicas por marcadores entre colchetes,
em maiúsculas e em português: [NÚMERO], [PESSOA], [GRUPO], [LUGAR], [OBJETO], [ÉPOCA], [ACONTECIMENTO], [ADJETIVO], [TEMA].
Mantenha o idioma do título original fora dos colchetes. Títulos com a mesma estrutura devem gerar exatamente o mesmo molde.

Exemplos:
- "7 coisas que os romanos faziam que hoje são proibidas" → "[NÚMERO] coisas que [GRUPO] faziam que hoje são proibidas"
- "O que aconteceu com o navio que sumiu em 1918?" → "O que aconteceu com [OBJETO] que sumiu em [ÉPOCA]?"

Responda um item para cada título, usando o número dele como id.`;

const BATCH = 25;

export interface TitlesResult {
  analyzed: number;
  batches: number;
  errors: string[];
  stoppedByBudget: boolean;
}

export async function analyzeTitles(
  ctx: AiContext,
  opts: { limit: number; minOutlier: number; nicheId?: number | null },
): Promise<TitlesResult> {
  const { db, llm, rules } = ctx;
  const clock = ctx.clock ?? (() => new Date());
  const result: TitlesResult = { analyzed: 0, batches: 0, errors: [], stoppedByBudget: false };
  const pending = await titlesToAnalyze(db, opts.minOutlier, opts.limit, opts.nicheId);

  for (let i = 0; i < pending.length; i += BATCH) {
    if (rules.aiDailyBudgetUsd > 0 && (await aiCostOn(db, clock())) >= rules.aiDailyBudgetUsd) {
      result.stoppedByBudget = true;
      break;
    }
    const batch: TitleRow[] = pending.slice(i, i + BATCH);
    const list = batch.map((t, n) => `${n + 1}. ${t.title}`).join("\n");
    try {
      const res = await llm.completeJson({
        system: SYSTEM,
        content: [{ type: "text", text: `Títulos:\n${list}` }],
        jsonSchema: TITLES_JSON_SCHEMA,
        schema: TitlesSchema,
        maxTokens: 12000,
      });
      await addAiUsage(db, clock(), res.usage.model, res.usage.inputTokens, res.usage.outputTokens, res.usage.costUsd);
      const byIndex = new Map(res.data.items.map((it) => [it.id.trim(), it]));
      // Título sem resposta também é marcado (molde vazio), para não ser reenviado para sempre.
      const rows: TitleAnalysis[] = batch.map((t, n) => {
        const it = byIndex.get(String(n + 1));
        return { video_id: t.video_id, template: it?.template.trim() || null, trigger: it?.trigger ?? null, theme: it?.theme.trim() || null };
      });
      await saveTitleAnalyses(db, rows, clock());
      result.analyzed += rows.filter((r) => r.template).length;
      result.batches++;
      ctx.log?.(`  lote ${result.batches}: ${rows.filter((r) => r.template).length}/${batch.length} moldes`);
    } catch (error) {
      if (error instanceof LlmAuthError) throw error;
      if ((error instanceof LlmRefusalError || error instanceof LlmOutputError) && error.usage) {
        await addAiUsage(db, clock(), error.usage.model, error.usage.inputTokens, error.usage.outputTokens, error.usage.costUsd);
      }
      result.errors.push((error as Error).message);
      ctx.log?.(`  ✘ lote: ${(error as Error).message}`);
    }
  }
  return result;
}

