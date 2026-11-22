import type {Hono} from "hono";
import {z} from "zod";
import type {Db} from "../db/client";
import {addAiUsage} from "../db/ai-repo";
import {aiConfigured,aiProvider,freeAiMode,freeAiSettings,freeModelId,freeModels,freeRequestStatus} from "../ai/openrouter";
import {DEFAULT_OLLAMA_MODEL} from "../ai/ollama";
import {configuredAi} from "../ai/context";
import {LlmAuthError} from "../ai/llm";
export function registerFreeAiRoutes(app:Hono,db:Db,clock:()=>Date){
 app.get("/api/ai/settings",async c=>{
  const settings=await freeAiSettings(db);const provider=aiProvider();return c.json({provider,localModel:provider==="ollama"?(process.env.OLLAMA_MODEL?.trim()||DEFAULT_OLLAMA_MODEL):null,configured:provider==="ollama"?true:!!process.env.OPENROUTER_API_KEY?.trim(),freeOnly:freeAiMode(),settings,quota:await freeRequestStatus(db,settings.dailyLimit,clock),maxPriceUsd:0,paidFallback:false,keyLocation:"OPENROUTER_API_KEY nas variáveis do servidor",scope:"Limite local; o OpenRouter pode aplicar limites menores e contar uso por outras aplicações."});
 });
 app.get("/api/ai/models",async c=>{try{return c.json({items:await freeModels(),source:"openrouter.ai/api/v1/models",checkedAt:clock().toISOString(),freeOnly:true});}catch(e){return c.json({error:e instanceof LlmAuthError?e.message:"Não foi possível verificar os modelos gratuitos."},503);}});
 app.put("/api/ai/settings",async c=>{
  const body=z.object({model:z.string().max(160).refine(freeModelId),dailyLimit:z.number().int().min(1).max(50),batchLimit:z.number().int().min(1).max(5)}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!body.success)return c.json({error:"Use um modelo gratuito, de 1 a 50 chamadas por dia e de 1 a 5 canais por lote."},400);
  try{if(!(await freeModels()).some(model=>model.id===body.data.model))return c.json({error:"Modelo indisponível ou preço não confirmado como zero."},400);}catch{return c.json({error:"Catálogo indisponível. Nenhuma configuração de modelo foi alterada."},503);}
  await db.query("update free_ai_settings set model=$1,daily_limit=$2,batch_limit=$3,updated_at=$4 where id=1",[body.data.model,body.data.dailyLimit,body.data.batchLimit,clock().toISOString()]);return c.json({ok:true});
 });
 app.post("/api/ai/test",async c=>{
  if(!freeAiMode()||!aiConfigured())return c.json({error:"Configure AI_PROVIDER=ollama ou OPENROUTER_API_KEY no servidor para testar o modo gratuito."},503);
  try{const ctx=await configuredAi(db);const result=await ctx!.llm.completeJson({system:"Responda somente o objeto JSON solicitado.",content:[{type:"text",text:"Confirme o teste retornando {\"ok\":true}."}],schema:z.object({ok:z.literal(true)}),jsonSchema:{type:"object",additionalProperties:false,properties:{ok:{type:"boolean",const:true}},required:["ok"]},maxTokens:1000});await addAiUsage(db,clock(),result.usage.model,result.usage.inputTokens,result.usage.outputTokens,result.usage.costUsd);return c.json({ok:true,model:result.usage.model,costUsd:result.usage.costUsd,freeOnly:true});}catch(e){return c.json({error:e instanceof LlmAuthError?e.message:"O modelo gratuito não concluiu o teste no formato esperado."},503);}
 });
}
