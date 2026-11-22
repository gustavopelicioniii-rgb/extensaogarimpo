import {afterAll,beforeAll,expect,it} from "vitest";
import {Hono} from "hono";
import {openMemoryDb,type Db} from "../src/db/client";
import {migrate} from "../src/db/migrate";
import {registerExtensionLibraryRoutes} from "../src/server/ext-library";
import {registerLibraryRoutes} from "../src/server/library";
let db:Db;const app=new Hono(),now=new Date("2026-11-18T12:00:00Z");
beforeAll(async()=>{db=await openMemoryDb();await migrate(db);registerExtensionLibraryRoutes(app,db,()=>now);registerLibraryRoutes(app,db,()=>now);});
afterAll(async()=>db.close());
const post=(body:object)=>app.request('/api/ext/library',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
it("salva referência externa sem coleta, atualiza coleção sem duplicar e aparece na Biblioteca",async()=>{
 const entry={kind:"video",id:"outside0001",data:{title:"Classic cars",views:12000,durationSec:720,publishedAt:"2026-11-17T12:00:00Z",collection:"Carros",thumbUrl:"https://i.ytimg.com/vi/outside0001/hqdefault.jpg"}};
 expect(await(await app.request('/api/ext/library?kind=video&id=outside0001')).json()).toMatchObject({saved:false});
 expect(await(await post(entry)).json()).toMatchObject({saved:true,quotaUsed:0});
 expect((await db.query("select * from channels")).rows).toHaveLength(0);
 expect(await(await app.request('/api/ext/library?kind=video&id=outside0001')).json()).toMatchObject({saved:true,collection:"Carros",collections:["Carros"]});
 await post({...entry,data:{title:"Classic cars",collection:"Documentários"}});
 expect((await db.query("select * from discovery_bookmarks where id='outside0001'")).rows).toHaveLength(1);
 const library=await(await app.request('/api/library?collection=Document%C3%A1rios')).json() as {items:{id:string}[]};expect(library.items.map(i=>i.id)).toContain("outside0001");
 expect((await db.query("select data->>'views' as views from discovery_bookmarks where id='outside0001'")).rows[0]).toEqual({views:"12000"});
});
it("salva canal fora da base sem medir e rejeita tipo, URL, segredo e coleção inválidos",async()=>{
 const channel="UC"+"a".repeat(22);
 expect((await post({kind:"channel",id:channel,data:{title:"Reference channel",collection:"Canais"}})).status).toBe(200);
 expect((await db.query("select * from channels")).rows).toHaveLength(0);
 for(const entry of [
  {kind:"video",id:channel,data:{title:"a"}},
  {kind:"channel",id:"outside0001",data:{title:"a"}},
  {kind:"video",id:"outside0001",data:{title:"a",thumbUrl:"https://evil.example/img"}},
  {kind:"video",id:"outside0001",data:{title:"a",apiKey:"private"}},
  {kind:"video",id:"outside0001",data:{title:"a",collection:"a".repeat(81)}},
  {kind:"video",id:"outside0001",data:{title:"a\u0000"}},
 ])expect((await post(entry)).status).toBe(400);
});
