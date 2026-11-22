import type {Db} from "../db/client";
import {getRules} from "../db/repo";
import type {AiContext} from "../jobs/classify";
import {ClaudeLlm,LlmAuthError} from "./llm";
import {aiConfigured,aiProvider,freeAiMode,freeAiSettings,OpenRouterFreeLlm} from "./openrouter";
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
