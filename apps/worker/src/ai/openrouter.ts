import {LlmAuthError,LlmImageError,LlmOutputError,LlmRefusalError,type JsonRequest,type JsonResult,type Llm} from "./llm";
import type {Db} from "../db/client";

export const FREE_ROUTER="openrouter/free";
const BASE="https://openrouter.ai/api/v1";
export class FreeAiLimitError extends LlmAuthError{}
export const freeModelId=(id:string)=>id===FREE_ROUTER||/^[A-Za-z0-9._/-]+:free$/.test(id);
export interface FreeModel {id:string;name:string;pricing:Record<string,string>;vision:boolean;structured:boolean}
interface CatalogModel {id:string;name?:string;pricing?:Record<string,unknown>;architecture?:{input_modalities?:string[];output_modalities?:string[]};supported_parameters?:string[]}
const zero=(value:unknown)=>typeof value==="string"&&value.trim()!==""&&Number.isFinite(Number(value))&&Number(value)===0;
export function catalogFreeModel(model:CatalogModel):FreeModel|null{
 if(!freeModelId(model.id)||!model.pricing||!zero(model.pricing.prompt)||!zero(model.pricing.completion))return null;
 if(Object.values(model.pricing).some(price=>price!=null&&!zero(price)))return null;
 if(model.architecture?.output_modalities&&!model.architecture.output_modalities.includes("text"))return null;
 return {id:model.id,name:model.name??model.id,pricing:model.pricing as Record<string,string>,vision:model.id===FREE_ROUTER||!!model.architecture?.input_modalities?.includes("image"),structured:model.id===FREE_ROUTER||!!model.supported_parameters?.includes("structured_outputs")};
}
export async function freeModels(fetcher:typeof fetch=fetch):Promise<FreeModel[]>{
 let response:Response;try{response=await fetcher(BASE+"/models",{signal:AbortSignal.timeout(12000),redirect:"error"});}catch{throw new LlmAuthError("Não foi possível verificar o preço dos modelos gratuitos. Nenhuma inferência foi enviada.");}
 if(!response.ok)throw new LlmAuthError("Catálogo do OpenRouter indisponível. A verificação de gratuidade é obrigatória.");
 const body=await response.json() as {data?:CatalogModel[]};if(!Array.isArray(body.data))throw new LlmAuthError("Catálogo de modelos inválido.");
 return body.data.map(catalogFreeModel).filter((model):model is FreeModel=>model!==null);
}
export interface FreeAiSettings {model:string;dailyLimit:number;batchLimit:number}
export async function freeAiSettings(db:Db):Promise<FreeAiSettings>{
 const row=(await db.query<{model:string;daily_limit:number;batch_limit:number}>("select model,daily_limit,batch_limit from free_ai_settings where id=1")).rows[0];
 return {model:row?.model??FREE_ROUTER,dailyLimit:row?.daily_limit??40,batchLimit:row?.batch_limit??3};
}
/** Provedor de IA: Claude (pago), Ollama (modelo local, grátis) ou OpenRouter só com modelos gratuitos (padrão). */
export type AiProviderName="anthropic"|"ollama"|"openrouter-free";
export const aiProvider=(env:NodeJS.ProcessEnv=process.env):AiProviderName=>env.AI_PROVIDER==="anthropic"?"anthropic":env.AI_PROVIDER==="ollama"?"ollama":"openrouter-free";
/** Sem gasto: Ollama local ou OpenRouter gratuito. */
export const freeAiMode=(env:NodeJS.ProcessEnv=process.env)=>aiProvider(env)!=="anthropic";
export function aiConfigured(env:NodeJS.ProcessEnv=process.env):boolean{
 const p=aiProvider(env);
 return p==="ollama"?true:p==="openrouter-free"?!!env.OPENROUTER_API_KEY?.trim():!!(env.ANTHROPIC_API_KEY?.trim()||env.ANTHROPIC_AUTH_TOKEN?.trim());
}
export async function freeRequestStatus(db:Db,limit:number,clock:()=>Date=()=>new Date()){
 const day=clock().toISOString().slice(0,10),row=(await db.query<{requests_used:number;blocked:boolean}>("select requests_used,blocked from free_ai_requests where day=$1",[day])).rows[0];
 const used=Number(row?.requests_used??0);return {day,used,limit,remaining:row?.blocked?0:Math.max(0,limit-used),blocked:row?.blocked??false,scope:"garimpo-local",reset:"00:00 UTC"};
}
async function reserve(db:Db,limit:number,now:Date,gapMs:number){
 const rows=(await db.query<{requests_used:number}>(`insert into free_ai_requests(day,requests_used,last_request_at)
 values($1,1,$2) on conflict(day) do update set requests_used=free_ai_requests.requests_used+1,last_request_at=excluded.last_request_at
 where not free_ai_requests.blocked and free_ai_requests.requests_used<least($3,coalesce((select daily_limit from free_ai_settings where id=1),$3)) and
 (free_ai_requests.last_request_at is null or free_ai_requests.last_request_at <= $2::timestamptz-($4::double precision * interval '1 millisecond')) returning requests_used`,[now.toISOString().slice(0,10),now.toISOString(),limit,gapMs])).rows;
 return rows.length>0;
}
export class OpenRouterFreeLlm implements Llm{
 readonly model:string;private readonly fetcher:typeof fetch;private readonly clock:()=>Date;private readonly sleep:(ms:number)=>Promise<void>;
 constructor(private readonly opts:{db:Db;apiKey:string;settings:FreeAiSettings;fetchImpl?:typeof fetch;clock?:()=>Date;sleep?:(ms:number)=>Promise<void>;gapMs?:number}){
  this.model=opts.settings.model;if(!freeModelId(this.model))throw new LlmAuthError("Somente openrouter/free ou variantes :free são aceitas.");
  if(!opts.apiKey.trim())throw new LlmAuthError("Configure OPENROUTER_API_KEY no servidor; não envie a chave no chat.");
  this.fetcher=opts.fetchImpl??fetch;this.clock=opts.clock??(()=>new Date());this.sleep=opts.sleep??(ms=>new Promise(resolve=>setTimeout(resolve,ms)));
 }
 async completeJson<T>(req:JsonRequest<T>):Promise<JsonResult<T>>{
  // Verificar novamente a cada chamada: preço desconhecido ou alterado impede envio.
  const catalog=await freeModels(this.fetcher),selected=catalog.find(model=>model.id===this.model);
  if(!selected)throw new LlmAuthError("Modelo ausente ou preço diferente de zero. A chamada foi bloqueada.");
  const images=req.content.some(block=>block.type==="image");if(images&&!selected.vision)throw new LlmImageError("O modelo gratuito selecionado não aceita imagens; rosto permanecerá indeterminado na análise por texto.");
  const content=req.content.map(block=>{
   if(block.type==="text")return {type:"text",text:block.text};
   if(block.type==="image"){
    const source=block.source;
    if(source.type==="url")return {type:"image_url",image_url:{url:source.url}};
    if(source.type==="base64")return {type:"image_url",image_url:{url:`data:${source.media_type};base64,${source.data}`}};
   }
   throw new LlmAuthError("Conteúdo não suportado no modo gratuito.");
  });
  let reserved=false;for(let attempt=0;attempt<2;attempt++){
   if(await reserve(this.opts.db,this.opts.settings.dailyLimit,this.clock(),this.opts.gapMs??3500)){reserved=true;break;}
   const state=await freeRequestStatus(this.opts.db,this.opts.settings.dailyLimit,this.clock);if(!state.remaining)throw new FreeAiLimitError("Limite gratuito local atingido. O lote foi interrompido sem usar modelos pagos.");
   if(attempt===0)await this.sleep(this.opts.gapMs??3500);
  }
  if(!reserved)throw new FreeAiLimitError("Limite temporário de velocidade. Aguarde alguns segundos antes de continuar.");
  let response:Response;
  try{response=await this.fetcher(BASE+"/chat/completions",{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),headers:{authorization:`Bearer ${this.opts.apiKey}`,"content-type":"application/json","X-OpenRouter-Title":"Garimpo pessoal"},body:JSON.stringify({model:this.model,messages:[{role:"system",content:req.system},{role:"user",content}],max_tokens:Math.min(req.maxTokens??4000,8000),response_format:{type:"json_schema",json_schema:{name:"garimpo_result",strict:true,schema:req.jsonSchema}},provider:{allow_fallbacks:false,require_parameters:true,max_price:{prompt:0,completion:0,image:0,request:0}},plugins:[]})});}catch{throw new FreeAiLimitError("OpenRouter não respondeu dentro do prazo. A tentativa foi contabilizada; não houve troca para serviço pago.");}
  if(response.status===429)throw new FreeAiLimitError("Limite gratuito do OpenRouter atingido ou capacidade temporariamente indisponível. Tente depois; nenhum modelo pago será usado.");
  if(!response.ok)throw new LlmAuthError(`OpenRouter recusou a chamada gratuita (HTTP ${response.status}). Confira chave, disponibilidade e permissões do modelo.`);
  const body=await response.json() as {model?:string;usage?:{prompt_tokens?:number;completion_tokens?:number;cost?:number};choices?:{finish_reason?:string;message?:{content?:string;refusal?:string}}[]};
  const actual=catalog.find(model=>model.id===body.model);
  if(!actual||!freeModelId(body.model??"")||(body.usage?.cost!=null&&body.usage.cost!==0)){
   await this.opts.db.query("update free_ai_requests set blocked=true where day=$1",[this.clock().toISOString().slice(0,10)]);
   throw new LlmAuthError("Resposta não confirmou modelo gratuito/custo zero. Novas chamadas foram bloqueadas para revisão.");
  }
  const usage={model:body.model!,inputTokens:body.usage?.prompt_tokens??0,outputTokens:body.usage?.completion_tokens??0,costUsd:0};
  const choice=body.choices?.[0];if(choice?.message?.refusal)throw new LlmRefusalError("O modelo gratuito recusou a análise.",usage);
  if(choice?.finish_reason==="length")throw new LlmOutputError("Resposta gratuita cortada pelo limite de tokens.",usage);
  const text=choice?.message?.content??"";let raw:unknown;try{raw=JSON.parse(text.replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));}catch{throw new LlmOutputError("O modelo gratuito retornou JSON inválido.",usage);}
  const parsed=req.schema.safeParse(raw);if(!parsed.success)throw new LlmOutputError("A resposta gratuita não corresponde ao formato exigido.",usage);
  return {data:parsed.data,usage};
 }
}
