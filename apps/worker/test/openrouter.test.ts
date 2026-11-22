import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi} from "vitest";
import {Hono} from "hono";
import {z} from "zod";
import {DEFAULT_RULES} from "@minerador/core";
import {openMemoryDb,type Db} from "../src/db/client";
import {migrate} from "../src/db/migrate";
import {addAiUsage,aiUsageSince} from "../src/db/ai-repo";
import {configuredAi} from "../src/ai/context";
import {catalogFreeModel,FREE_ROUTER,FreeAiLimitError,freeAiMode,freeModels,freeRequestStatus,OpenRouterFreeLlm} from "../src/ai/openrouter";
import {LlmAuthError,LlmImageError,LlmOutputError,LlmRefusalError} from "../src/ai/llm";
import {classifyChannels} from "../src/jobs/classify";
import {registerFreeAiRoutes} from "../src/server/free-ai";
import {createApp} from "../src/server/app";
import {TaskManager} from "../src/server/tasks";
import {createProductionClient} from "../src/ai/production";

const now=new Date("2026-11-18T12:00:00Z");
const model=(id=FREE_ROUTER,vision=true)=>({id,name:id,pricing:{prompt:"0",completion:"0",request:"0",image:"0"},architecture:{input_modalities:vision?["text","image"]:["text"],output_modalities:["text"]},supported_parameters:["structured_outputs"]});
const req={system:"Return JSON",content:[{type:"text" as const,text:"ok"}],schema:z.object({ok:z.literal(true)}),jsonSchema:{type:"object",additionalProperties:false,properties:{ok:{const:true,type:"boolean"}},required:["ok"]}};
const reply=(over:Record<string,unknown>={})=>({model:"test/vision:free",usage:{prompt_tokens:123,completion_tokens:45,cost:0},choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}],...over});
function mockApi(catalog:unknown[]=[model(),model("test/vision:free")],completion:unknown=reply(),status=200){
 const posts:Record<string,unknown>[]=[];
 const fetcher=vi.fn<typeof fetch>(async(url,init)=>{
  if(String(url).endsWith("/models"))return Response.json({data:catalog});
  posts.push(JSON.parse(String(init?.body)) as Record<string,unknown>);
  return Response.json(completion,{status});
 });
 return {fetcher,posts};
}

describe("OpenRouter gratuito",()=>{
 let db:Db;
 beforeAll(async()=>{db=await openMemoryDb();await migrate(db);});
 beforeEach(async()=>{
  await db.exec("delete from free_ai_requests;delete from ai_usage;delete from channels;");
  await db.query("update free_ai_settings set model=$1,daily_limit=40,batch_limit=3 where id=1",[FREE_ROUTER]);
 });
 afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
 afterAll(async()=>db.close());
 const client=(fetchImpl:typeof fetch,extra:Partial<ConstructorParameters<typeof OpenRouterFreeLlm>[0]>={})=>new OpenRouterFreeLlm({db,apiKey:"private-test-key",settings:{model:FREE_ROUTER,dailyLimit:40,batchLimit:3},fetchImpl,clock:()=>now,gapMs:0,...extra});

 it("filtra preço desconhecido, cobrança adicional e modelo pago",async()=>{
  const good=model("test/vision:free");
  expect(catalogFreeModel(good)?.vision).toBe(true);
  for(const bad of [{...good,id:"test/paid"},{...good,pricing:{prompt:"0",completion:"0.001"}},{...good,pricing:{prompt:"0"}},{...good,pricing:{prompt:"0",completion:"0",image:"0.01"}},{...good,pricing:{prompt:"0",completion:"NaN"}}])expect(catalogFreeModel(bad)).toBeNull();
  expect(await freeModels(mockApi([good,model("test/paid")]).fetcher)).toHaveLength(1);
 });

 it("envia teto zero, JSON e imagens sem fallback pago; registra custo zero real",async()=>{
  const api=mockApi();
  const result=await client(api.fetcher).completeJson({...req,maxTokens:20000,content:[...req.content,{type:"image",source:{type:"url",url:"https://i.ytimg.com/vi/example1234/hqdefault.jpg"}}]});
  expect(result).toMatchObject({data:{ok:true},usage:{model:"test/vision:free",inputTokens:123,outputTokens:45,costUsd:0}});
  expect(api.posts[0]).toMatchObject({model:FREE_ROUTER,max_tokens:8000,provider:{allow_fallbacks:false,require_parameters:true,max_price:{prompt:0,completion:0,image:0,request:0}},plugins:[],response_format:{type:"json_schema",json_schema:{strict:true}}});
  expect(api.posts[0]).not.toHaveProperty("models");
  expect(JSON.stringify(api.posts[0])).toContain("image_url");
  expect(JSON.stringify(result)).not.toContain("private-test-key");
  await addAiUsage(db,now,result.usage.model,123,45,result.usage.costUsd);
  expect(await aiUsageSince(db,now)).toMatchObject([{model:"test/vision:free",requests:1,cost_usd:0}]);
 });

 it("revalida preço a cada chamada e não debita nem envia se o catálogo falhar",async()=>{
  const api=mockApi([model(),model("test/vision:free")]);const llm=client(api.fetcher);
  await llm.completeJson(req);
  api.fetcher.mockImplementationOnce(async()=>Response.json({data:[{...model(),pricing:{prompt:"1",completion:"0"}}]}));
  await expect(llm.completeJson(req)).rejects.toBeInstanceOf(LlmAuthError);
  api.fetcher.mockImplementationOnce(async()=>{throw new Error("catalog offline");});
  await expect(llm.completeJson(req)).rejects.toBeInstanceOf(LlmAuthError);
  expect(api.posts).toHaveLength(1);expect((await freeRequestStatus(db,40,()=>now)).used).toBe(1);
  expect(()=>client(api.fetcher,{settings:{model:"test/paid",dailyLimit:40,batchLimit:3}})).toThrow(LlmAuthError);
 });

 it("modelo sem visão rejeita imagem antes do débito e texto mantém rosto indeterminado",async()=>{
  const id="UC"+"a".repeat(22);
  await db.query("insert into channels(channel_id,title,avatar_url) values($1,'Classic cars','https://example.com/avatar.jpg')",[id]);
  await db.query("insert into videos(video_id,channel_id,title,published_at,thumb_url) values('example1234',$1,'Classic engine history',$2,'https://example.com/thumb.jpg')",[id,now.toISOString()]);
  const value={faceless:true,confidence:0.9,presenter:"narracao_voz",reason:"only text",niche:"Carros",subniche:"Clássicos",content_format:"Documentário",language:"en",summary:"História de carros."};
  const api=mockApi([model("test/text:free",false)],reply({model:"test/text:free",choices:[{message:{content:JSON.stringify(value)}}]}));
  const llm=client(api.fetcher,{settings:{model:"test/text:free",dailyLimit:40,batchLimit:3}});
  await expect(llm.completeJson({...req,content:[{type:"image",source:{type:"url",url:"https://example.com/a.jpg"}}]})).rejects.toBeInstanceOf(LlmImageError);
  expect((await freeRequestStatus(db,40,()=>now)).used).toBe(0);
  const result=await classifyChannels({db,llm,rules:{...DEFAULT_RULES,aiConcurrency:1},clock:()=>now},[id]);
  expect(result.classified).toBe(1);expect(result.costUsd).toBe(0);expect(api.posts).toHaveLength(1);
  expect((await db.query("select is_faceless,faceless_confidence,ai_language from channels where channel_id=$1",[id])).rows[0]).toMatchObject({is_faceless:null,faceless_confidence:null,ai_language:null});
 });

 it.each([
  [reply({choices:[{message:{content:"invalid"}}]}),LlmOutputError],
  [reply({choices:[{finish_reason:"length",message:{content:'{"ok":true}'}}]}),LlmOutputError],
  [reply({choices:[{message:{refusal:"no"}}]}),LlmRefusalError],
  [reply({choices:[{message:{content:'{"ok":false}'}}]}),LlmOutputError],
 ])("preserva uso e custo em resposta inválida %#",async(body,errorType)=>{
  const api=mockApi(undefined,body);const error=await client(api.fetcher).completeJson(req).catch((e:unknown)=>e);
  expect(error).toBeInstanceOf(errorType);expect(error).toMatchObject({usage:{costUsd:0,inputTokens:123}});expect(api.posts).toHaveLength(1);
 });

 it("429 conta uma tentativa e para sem repetir nem trocar modelo",async()=>{
  const api=mockApi(undefined,{error:{message:"private-test-key"}},429);
  await expect(client(api.fetcher).completeJson(req)).rejects.toBeInstanceOf(FreeAiLimitError);
  expect(api.posts).toHaveLength(1);expect((await freeRequestStatus(db,40,()=>now)).used).toBe(1);
 });

 it.each([reply({model:"test/paid"}),reply({usage:{cost:0.01}})])("resposta incompatível bloqueia novas chamadas no dia %#",async body=>{
  const api=mockApi(undefined,body),llm=client(api.fetcher);
  await expect(llm.completeJson(req)).rejects.toBeInstanceOf(LlmAuthError);
  expect(await freeRequestStatus(db,40,()=>now)).toMatchObject({blocked:true,remaining:0,used:1});
  await expect(llm.completeJson(req)).rejects.toBeInstanceOf(FreeAiLimitError);expect(api.posts).toHaveLength(1);
 });

 it("reserva atômica respeita teto global atualizado em clientes concorrentes e muda o dia UTC",async()=>{
  await db.query("update free_ai_settings set daily_limit=2 where id=1");
  const api=mockApi(),llm=client(api.fetcher);
  const calls=await Promise.allSettled(Array.from({length:8},()=>llm.completeJson(req)));
  expect(calls.filter(r=>r.status==="fulfilled")).toHaveLength(2);expect(api.posts).toHaveLength(2);
  expect(await freeRequestStatus(db,2,()=>now)).toMatchObject({used:2,remaining:0});
  expect(await freeRequestStatus(db,2,()=>new Date("2026-11-19T00:00:01Z"))).toMatchObject({used:0,remaining:2});
 });

 it("padrão gratuito ignora credenciais pagas, limita o lote e não usa Claude como fallback",async()=>{
  expect(freeAiMode({})).toBe(true);
  expect(await configuredAi(db,{ANTHROPIC_API_KEY:"paid"})).toBeNull();
  const ctx=await configuredAi(db,{OPENROUTER_API_KEY:"free",ANTHROPIC_API_KEY:"paid"});
  expect(ctx?.llm).toBeInstanceOf(OpenRouterFreeLlm);expect(ctx?.rules.aiMaxChannelsPerRun).toBe(3);expect(ctx?.rules.aiConcurrency).toBe(1);
 });

 it("API não revela chave, recusa modelo pago e informa limite apenas local",async()=>{
  vi.stubEnv("OPENROUTER_API_KEY","private-test-key");
  const app=new Hono();registerFreeAiRoutes(app,db,()=>now);
  const status=await (await app.request("/api/ai/settings")).json();
  expect(status).toMatchObject({configured:true,freeOnly:true,paidFallback:false,quota:{scope:"garimpo-local",limit:40}});
  expect(JSON.stringify(status)).not.toContain("private-test-key");
  expect((await app.request("/api/ai/settings",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({model:"test/paid",dailyLimit:40,batchLimit:3})})).status).toBe(400);
  vi.stubGlobal("fetch",mockApi().fetcher);
  expect((await app.request("/api/ai/settings",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({model:FREE_ROUTER,dailyLimit:5,batchLimit:1})})).status).toBe(200);
 });

 it("modo gratuito bloqueia geração paga de thumb e transcrição mesmo com cliente configurado",async()=>{
  const paidFetch=vi.fn<typeof fetch>();
  const tasks=new TaskManager({db,hasYoutubeKey:false,youtube:async()=>{throw new Error("unused");},ai:async()=>null});
  const app=createApp({db,tasks,productionClient:createProductionClient("paid-test-key",paidFetch),meta:{youtubeKey:false,claudeKey:false,claudeModel:"",scheduler:false,freeOnly:true}});
  const thumb=await app.request("/api/production/thumbnail",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({videoId:"example1234",brief:"Uma cena"})});
  expect(thumb.status).toBe(503);
  const audio=new FormData();audio.set("file",new Blob(["audio"]),"sample.wav");audio.set("videoId","example1234");
  expect((await app.request("/api/production/audio",{method:"POST",body:audio})).status).toBe(503);expect(paidFetch).not.toHaveBeenCalled();
 });
});
