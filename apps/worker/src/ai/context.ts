import type {Db} from "../db/client";
import {getRules} from "../db/repo";
import type {AiContext} from "../jobs/classify";
import {ClaudeLlm,LlmAuthError} from "./llm";
import {aiConfigured,aiProvider,FREE_ROUTER,freeAiMode,freeAiSettings,freeModels,OpenRouterFreeLlm} from "./openrouter";
import {OllamaLlm} from "./ollama";
export async function configuredAi(db:Db,env:NodeJS.ProcessEnv=process.env):Promise<AiContext|null>{
 if(!aiConfigured(env))return null;
 const rules=await getRules(db);
 if(aiProvider(env)==="ollama")return {db,rules:{...rules,aiConcurrency:1},llm:new OllamaLlm({model:env.OLLAMA_MODEL})};
 if(freeAiMode(env)){
  const settings=await freeAiSettings(db);
  return {db,rules:{...rules,aiMaxChannelsPerRun:Math.min(rules.aiMaxChannelsPerRun,settings.batchLimit),aiConcurrency:1},llm:new OpenRouterFreeLlm({db,apiKey:env.OPENROUTER_API_KEY!,settings})};
 }
 return {db,rules,llm:new ClaudeLlm({model:env.CLAUDE_MODEL})};
}
export async function requireConfiguredAi(db:Db):Promise<AiContext>{
 const ctx=await configuredAi(db);if(!ctx)throw new LlmAuthError("Configure AI_PROVIDER=ollama (modelo local) ou OPENROUTER_API_KEY no servidor para usar IA grátis.");return ctx;
}

/** O piloto precisa de imagens para classificar presença de apresentador. */
export async function configuredPilotAi(db: Db): Promise<AiContext | null> {
  if (!freeAiMode() || !aiConfigured()) return null;
  if (aiProvider() !== "openrouter-free") return configuredAi(db);

  const [rules, settings, catalog] = await Promise.all([getRules(db), freeAiSettings(db), freeModels()]);
  const candidates = catalog.filter(model => model.vision && model.structured);
  const model = candidates.find(item => item.id === settings.model)
    ?? candidates.find(item => item.id === FREE_ROUTER)
    ?? candidates[0];
  if (!model) return null;
  return {
    db,
    rules: { ...rules, aiMaxChannelsPerRun: Math.min(rules.aiMaxChannelsPerRun, settings.batchLimit), aiConcurrency: 1 },
    llm: new OpenRouterFreeLlm({ db, apiKey: process.env.OPENROUTER_API_KEY!, settings: { ...settings, model: model.id } }),
  };
}
