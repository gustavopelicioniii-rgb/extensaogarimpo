import type Anthropic from "@anthropic-ai/sdk";
import type { Rules } from "@minerador/core";
import { z } from "zod";
import { LlmAuthError, LlmImageError, LlmOutputError, LlmRefusalError, type JsonRequest, type Llm } from "../ai/llm";
import {
  addAiUsage,
  aiCostOn,
  loadClassificationInput,
  saveClassification,
  saveClassificationError,
  type ClassificationInput,
} from "../db/ai-repo";
import type { Db } from "../db/client";
import type { AssessmentEvidence } from "../db/assessment-repo";
import { listNiches, upsertNiche } from "../db/discovery-repo";
import { mapLimit } from "../util/concurrency";

export interface AiContext {
  db: Db;
  llm: Llm;
  rules: Rules;
  clock?: () => Date;
  log?: (msg: string) => void;
}

export const PRESENTERS = ["sem_apresentador", "narracao_voz", "avatar_animado", "rosto_aparece", "incerto"] as const;

const ClassificationSchema = z.object({
  faceless: z.boolean().nullable(),
  confidence: z.number(),
  presenter: z.enum(PRESENTERS),
  reason: z.string(),
  niche: z.string(),
  subniche: z.string(),
  content_format: z.string(),
  language: z.string(),
  summary: z.string(),
});
type Classification = z.infer<typeof ClassificationSchema>;

const CLASSIFICATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["faceless", "confidence", "presenter", "reason", "niche", "subniche", "content_format", "language", "summary"],
  properties: {
    faceless: { type: ["boolean", "null"], description: "Hipótese pela amostra de capas; null se indeterminado. Não confirma o conteúdo dos vídeos." },
    confidence: { type: "number", description: "certeza entre 0 e 1" },
    presenter: { type: "string", enum: [...PRESENTERS] },
    reason: { type: "string", description: "uma frase com a evidência usada" },
    niche: { type: "string", description: "nicho amplo, curto, em português" },
    subniche: { type: "string", description: "recorte específico dentro do nicho, em português" },
    content_format: { type: "string", description: "como o vídeo é feito, ex.: narração sobre imagens de IA" },
    language: { type: "string", description: "Use und; idioma do áudio será obtido exclusivamente dos metadados locais." },
    summary: { type: "string", description: "1 ou 2 frases sobre o canal, em português" },
  },
} as const;

const SYSTEM = `Você ajuda um pesquisador de canais do YouTube "sem rosto" (também chamados de canais dark ou faceless):
canais em que o criador não aparece mostrando o rosto. Eles costumam usar narração, imagens de banco, imagens de IA,
animações, gameplay, compilações, telas, textos ou mãos.

Sua tarefa é classificar UM canal a partir do avatar, de capas recentes e dos títulos.

Rosto:
- As capas só sustentam uma hipótese de apresentador, nunca confirmam o conteúdo do vídeo.
- faceless = false é uma inferência quando uma mesma pessoa real parece ser apresentador recorrente nas capas.
- Pessoas famosas, personagens históricos, atores de filmes ou rostos gerados por IA que ilustram o assunto NÃO contam
  como apresentador: o canal continua sem rosto.
- Se as imagens não bastarem para decidir, use faceless = null e presenter = "incerto".
- Sem imagens, use SEMPRE faceless = null, presenter = "incerto" e confidence = 0.
- Títulos e descrições não confirmam presença nem ausência de rosto. Não assuma que assistiu aos vídeos.
- Não deduza idioma do áudio pelo texto, país ou capas. Retorne language = "und"; metadados são tratados separadamente.

Nicho: nomes curtos e genéricos em português (ex.: "Histórias de terror", "Curiosidades", "Finanças pessoais").
Se algum dos nichos já usados na base servir, repita o nome exatamente igual. Subnicho é o recorte específico.`;

const hq = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

export function buildClassificationRequest(
  input: ClassificationInput,
  knownNiches: readonly string[],
  rules: Rules,
  withImages: boolean,
): JsonRequest<Classification> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (withImages) {
    if (input.avatar_url) {
      content.push({ type: "text", text: "Avatar do canal:" });
      content.push({ type: "image", source: { type: "url", url: input.avatar_url } });
    }
    // Capas de vídeos longos primeiro: miniatura de Short costuma ser só um frame.
    const thumbs = [...input.videos].sort((a, b) => Number(a.is_short) - Number(b.is_short)).slice(0, rules.aiThumbnailsPerChannel);
    if (thumbs.length) content.push({ type: "text", text: `Capas de ${thumbs.length} vídeos recentes:` });
    for (const v of thumbs) content.push({ type: "image", source: { type: "url", url: hq(v.video_id) } });
  }
  const titles = input.videos.map((v) => `- ${v.is_short ? "[Short] " : ""}${v.title}`).join("\n");
  content.push({
    type: "text",
    text:
      `Canal: ${input.title}${input.handle ? ` (${input.handle})` : ""}\n` +
      // A descrição é limitada para manter o custo previsível; títulos e capas carregam o sinal principal.
      `Descrição: ${(input.description ?? "").slice(0, 1500) || "(vazia)"}\n\n` +
      `Títulos recentes:\n${titles || "(nenhum)"}\n\n` +
      `Nichos já usados na base: ${knownNiches.length ? knownNiches.join("; ") : "(nenhum ainda)"}` +
      (withImages ? "" : "\n\n(As imagens não puderam ser carregadas: faceless = null, presenter = incerto e confidence = 0. Use texto somente para tema e resumo.)"),
  });
  return { system: SYSTEM, content, jsonSchema: CLASSIFICATION_JSON_SCHEMA, schema: ClassificationSchema, maxTokens: 8000 };
}

export interface ClassifyResult {
  classified: number;
  faceless: number;
  errors: { channelId: string; error: string }[];
  stoppedByBudget: boolean;
  costUsd: number;
}

export async function classifyChannels(ctx: AiContext, channelIds: readonly string[]): Promise<ClassifyResult> {
  const { db, llm, rules } = ctx;
  const clock = ctx.clock ?? (() => new Date());
  const log = ctx.log ?? (() => undefined);
  const result: ClassifyResult = { classified: 0, faceless: 0, errors: [], stoppedByBudget: false, costUsd: 0 };
  const costBefore = await aiCostOn(db, clock());
  const niches = (await listNiches(db)).map((n) => n.name);
  let stop = false;

  await mapLimit(channelIds.slice(0, rules.aiMaxChannelsPerRun), rules.aiConcurrency, async (channelId) => {
    if (stop) return;
    if (rules.aiDailyBudgetUsd > 0 && (await aiCostOn(db, clock())) >= rules.aiDailyBudgetUsd) {
      stop = true;
      result.stoppedByBudget = true;
      return;
    }
    const input = await loadClassificationInput(db, channelId);
    if (!input) return;
    try {
      let res;
      let withImages = true;
      try {
        res = await llm.completeJson(buildClassificationRequest(input, niches, rules, true));
      } catch (error) {
        if (!(error instanceof LlmImageError)) throw error;
        log(`  ${input.title}: imagens recusadas, classificando só pelo texto`);
        withImages = false;
        res = await llm.completeJson(buildClassificationRequest(input, niches, rules, false));
      }
      await addAiUsage(db, clock(), res.usage.model, res.usage.inputTokens, res.usage.outputTokens, res.usage.costUsd);
      const c = res.data;
      // Grave exatamente a modalidade recebida pelo modelo, inclusive no fallback após erro de imagem.
      const evidence: AssessmentEvidence[] = input.videos.map(v => ({
        kind: "title", source: "youtube.videos.snippet.title", videoId: v.video_id, value: v.title.slice(0, 1500),
      }));
      evidence.push({ kind: "channel_metadata", source: "youtube.channels.snippet", field: "title", value: input.title.slice(0, 1500) });
      if (input.description) evidence.push({ kind: "channel_metadata", source: "youtube.channels.snippet", field: "description", value: input.description.slice(0, 1500) });
      if (withImages) {
        if (input.avatar_url) evidence.push({ kind: "avatar", source: "youtube.channels.snippet.thumbnails", url: input.avatar_url });
        const thumbs = [...input.videos].sort((a, b) => Number(a.is_short) - Number(b.is_short)).slice(0, rules.aiThumbnailsPerChannel);
        for (const v of thumbs) evidence.push({ kind: "thumbnail", source: "youtube.video.thumbnail", videoId: v.video_id, url: hq(v.video_id) });
      }
      const visual = evidence.some(e => e.kind === "thumbnail" || e.kind === "avatar");
      // Modelos menores (locais) costumam marcar o apresentador como "incerto" mesmo decidindo pelas capas:
      // a hipótese vale se vier com confiança suficiente.
      const face = visual && c.faceless !== null && (c.presenter !== "incerto" || c.confidence >= 0.6) ? c.faceless : null;

      // Nicho só é criado/atribuído para canal sem nicho (não sobrescreve busca nem escolha manual).
      let nicheId: number | null = null;
      const nicheName = c.niche.trim();
      if (!input.niche_review_locked && input.niche_id === null && nicheName) {
        nicheId = await upsertNiche(db, nicheName);
        if (!niches.some((n) => n.toLowerCase() === nicheName.toLowerCase())) niches.push(nicheName);
      }
      await saveClassification(
        db,
        channelId,
        {
          isFaceless: face,
          confidence: face === null ? null : Math.min(1, Math.max(0, c.confidence)),
          presenter: face === null ? "incerto" : c.presenter,
          reason: c.reason,
          subniche: c.subniche.trim(),
          contentFormat: c.content_format.trim(),
          summary: c.summary.trim(),
          language: null,
        },
        nicheId,
        res.usage.model,
        clock(),
        { method: visual ? "thumbnails" : "titles_only", evidence, videos: input.videos, niche: nicheName },
      );
      result.classified++;
      if (face === true) result.faceless++;
      log(`  ${face === null ? "rosto indeterminado" : face ? "hipótese sem rosto" : "hipótese COM rosto"} · ${nicheName} › ${c.subniche} · ${input.title}`);
    } catch (error) {
      if (error instanceof LlmAuthError) {
        stop = true;
        throw error;
      }
      if (error instanceof LlmRefusalError || error instanceof LlmOutputError) {
        if (error.usage) await addAiUsage(db, clock(), error.usage.model, error.usage.inputTokens, error.usage.outputTokens, error.usage.costUsd);
        await saveClassificationError(db, channelId, error.message, clock());
      }
      // Outros erros (rede, 5xx após as tentativas do SDK) não marcam o canal: ele volta no próximo lote.
      result.errors.push({ channelId, error: (error as Error).message });
      log(`  ✘ ${input.title}: ${(error as Error).message}`);
    }
  });

  result.costUsd = (await aiCostOn(db, clock())) - costBefore;
  return result;
}

