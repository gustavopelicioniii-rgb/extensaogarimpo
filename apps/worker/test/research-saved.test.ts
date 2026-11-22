import { expect,it } from "vitest";
import { Hono } from "hono";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { registerResearchRoutes } from "../src/server/research";
import { registerBookmarkRoutes } from "../src/server/bookmarks";
it('persiste critérios e marca vistos sem executar YouTube; valida entradas',async()=>{
 const db=await openMemoryDb();try{
 await migrate(db);const app=new Hono();const now=new Date('2026-11-18T12:00:00Z');registerResearchRoutes(app,db,()=>now);
 const send=(path:string,body:unknown)=>app.request(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const response=await send('/api/research-saved',{name:'Carros alemães',criteria:{aba:'videos',q:'alte autos',language:'de',maxSubs:'10000',sort:'opportunity'}});
 expect(response.status).toBe(201);const {id}=await response.json() as {id:string};
 expect((await(await app.request('/api/research-saved')).json() as {items:{criteria:unknown}[]}).items[0]?.criteria).toMatchObject({language:'de',maxSubs:'10000'});
 await db.query("update research_saved_searches set last_seen_at='2020-01-01' where id=$1",[id]);
 expect((await send(`/api/research-saved/${id}/seen`,{})).status).toBe(200);
 expect(new Date((await db.query<{last_seen_at:string}>("select last_seen_at from research_saved_searches where id=$1",[id])).rows[0]!.last_seen_at).toISOString()).toBe(now.toISOString());
 expect((await send('/api/research-saved',{name:'Erro',criteria:{aba:'videos',days:'0'}})).status).toBe(400);
 expect((await send('/api/research-saved',{name:'Erro',criteria:{aba:'videos',url:'https://evil.example'}})).status).toBe(400);
 expect((await app.request(`/api/research-saved/${id}`,{method:'DELETE'})).status).toBe(200);
 expect((await(await app.request('/api/research-saved')).json() as {items:unknown[]}).items).toHaveLength(0);
 }finally{await db.close();}
});
it('salva lote atomicamente, preserva métricas/coleções existentes e rejeita duplicatas',async()=>{
 const db=await openMemoryDb();try{await migrate(db);const app=new Hono();registerBookmarkRoutes(app,db);
 const a={kind:'video',id:'abcdefghijk',data:{title:'Carros',views:12345,collection:'Projeto A'}};
 const batch=(items:unknown[])=>app.request('/api/bookmarks/batch',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({items})});
 expect((await batch([a,{kind:'channel',id:'UC'+'a'.repeat(22),data:{title:'Canal'}}])).status).toBe(200);
 expect((await batch([{...a,data:{title:'Atualizado'}}])).status).toBe(200);
 const {items}=await(await app.request('/api/bookmarks')).json() as {items:{id:string;data:unknown}[]};
 expect(items.find(item=>item.id===a.id)?.data).toMatchObject({title:'Atualizado',views:12345,collection:'Projeto A'});
 expect((await batch([a,a])).status).toBe(400);
 expect((await batch([{kind:'video',id:'qwertyuiopa',data:{title:'Novo'}},{kind:'video',id:'errado',data:{title:'Erro'}}])).status).toBe(400);
 expect((await db.query("select id from discovery_bookmarks where id='qwertyuiopa'")).rows).toHaveLength(0);
 }finally{await db.close();}
});
