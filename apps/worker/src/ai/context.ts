import type {Db} from "../db/client";
import {getRules} from "../db/repo";
import type {AiContext} from "../jobs/classify";
import {ClaudeLlm,LlmAuthError} from "./llm";
import {aiConfigured,freeAiMode,freeAiSettings,OpenRouterFreeLlm} from "./openrouter";
export async function configuredAi(db:Db,env:NodeJS.ProcessEnv=process.env):Promise<AiContext|null>{
 if(!aiConfigured(env))return null;
 const rules=await getRules(db);
 if(freeAiMode(env)){
  const settings=await freeAiSettings(db);
  return {db,rules:{...rules,aiMaxChannelsPerRun:Math.min(rules.aiMaxChannelsPerRun,settings.batchLimit),aiConcurrency:1},llm:new OpenRouterFreeLlm({db,apiKey:env.OPENROUTER_API_KEY!,settings})};
 }
 return {db,rules,llm:new ClaudeLlm({model:env.CLAUDE_MODEL})};
}
export async function requireConfiguredAi(db:Db):Promise<AiContext>{
 const ctx=await configuredAi(db);if(!ctx)throw new LlmAuthError("Configure OPENROUTER_API_KEY no servidor para usar os modelos gratuitos.");return ctx;
}
