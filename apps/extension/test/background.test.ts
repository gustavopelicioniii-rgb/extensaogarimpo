import {afterEach,expect,it,vi} from "vitest";
import {CLOUD_SERVER} from "../src/shared/settings";
import type {ApiRequest,ApiResult} from "../src/shared/messages";
afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});
async function setup(serverUrl=CLOUD_SERVER){
 let listener:(req:unknown,sender:unknown,respond:(value:unknown)=>void)=>unknown=()=>false;
 const get=vi.fn(async(key:unknown)=>key==='cloudPassword'?{cloudPassword:'private-panel-password'}:{serverUrl,serverSelected:true});
 vi.stubGlobal('chrome',{storage:{local:{get}},permissions:{contains:async()=>true},runtime:{getURL:(path:string)=>'chrome-extension://garimpo/'+path,onMessage:{addListener:(fn:typeof listener)=>{listener=fn;}}}});
 await import('../src/background');
 return (req:ApiRequest)=>new Promise<ApiResult<unknown>>(resolve=>{const waiting=listener(req,{},resolve as (v:unknown)=>void);if(waiting===false)resolve({ok:false,status:0,error:'ignored'});});
}
it('envia a senha apenas ao domínio oficial e inclui prazo de resposta',async()=>{
 const fetcher=vi.fn<typeof fetch>(async()=>Response.json({ok:true}));vi.stubGlobal('fetch',fetcher);const call=await setup();
 await call({type:'grm-api',method:'GET',path:'/api/ext/ping'});
 const headers=fetcher.mock.calls[0]![1]!.headers as Headers;expect(headers.get('authorization')).toContain('Basic ');expect(fetcher.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
 const count=fetcher.mock.calls.length;expect((await call({type:'grm-api',method:'POST',path:'/api/ai/test'})).ok).toBe(false);expect(fetcher).toHaveBeenCalledTimes(count);
});
it('servidor local não recebe a senha da nuvem e falha de rede orienta a conexão',async()=>{
 const fetcher=vi.fn<typeof fetch>(async()=>{throw new TypeError('offline');});vi.stubGlobal('fetch',fetcher);const call=await setup('http://127.0.0.1:5194');
 const result=await call({type:'grm-api',method:'GET',path:'/api/ext/ping'});expect(result).toMatchObject({ok:false,status:0});expect(!result.ok&&result.error).toContain('Servidor local');expect((fetcher.mock.calls[0]![1]!.headers as Headers).has('authorization')).toBe(false);
});
it.each([[401,'Senha'],[429,'Limite'],[503,'indisponível']])('explica erro HTTP %s sem devolver credenciais',async(code,text)=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({},{status:code})));const call=await setup();const result=await call({type:'grm-api',method:'GET',path:'/api/ext/ping'});
 expect(result).toMatchObject({ok:false,status:code});expect(!result.ok&&result.error).toContain(text);expect(JSON.stringify(result)).not.toContain('private-panel-password');
});
