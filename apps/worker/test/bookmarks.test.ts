import { it, expect } from "vitest";
import { Hono } from "hono";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { registerBookmarkRoutes } from "../src/server/bookmarks";

it("persiste favoritos externos, atualiza sem duplicar e remove",async()=>{
 const db=await openMemoryDb();try{await migrate(db);const app=new Hono();registerBookmarkRoutes(app,db);
 const url="http://localhost/api/bookmarks/video/abcdefghijk";
 const save=(title:string)=>app.request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({title,collection:"Carros em inglês",views:88290,durationSec:901,publishedAt:"2026-11-09T17:00:21Z",vph:null,vphLifetime:150,outlier:null})});
 expect((await save("Referência")).status).toBe(200);expect((await save("Título atualizado")).status).toBe(200);
 const second=new Hono();registerBookmarkRoutes(second,db);
 const result=await (await second.request("http://localhost/api/bookmarks")).json() as {items:{data:{title:string}}[]};expect(result.items).toHaveLength(1);expect(result.items[0]?.data).toMatchObject({collection:"Carros em inglês",views:88290,durationSec:901,vph:null,vphLifetime:150});
 await app.request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({title:"Título atualizado",collection:"Nova coleção"})});
 expect(((await(await app.request("http://localhost/api/bookmarks")).json()) as {items:{data:unknown}[]}).items[0]?.data).toMatchObject({views:88290,durationSec:901,collection:"Nova coleção"});expect(result.items[0]?.data.title).toBe("Título atualizado");
 expect((await second.request(url,{method:"DELETE"})).status).toBe(200);expect((await(await second.request("http://localhost/api/bookmarks")).json() as {items:unknown[]}).items).toHaveLength(0);
 }finally{await db.close();}
});
it("rejeita IDs inválidos e thumbnails fora dos hosts permitidos",async()=>{
 const app=new Hono();registerBookmarkRoutes(app,{} as Parameters<typeof registerBookmarkRoutes>[1]);
 for(const [id,data] of [["invalid",{title:"X"}],["abcdefghijk",{title:"X",thumbUrl:"https://evil.example/image"}],["abcdefghijk",{title:""}],["abcdefghijk",{title:"X",views:-1}],["abcdefghijk",{title:"X",publishedAt:"ontem"}]]) {
 expect((await app.request(`http://localhost/api/bookmarks/video/${id}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(data)})).status).toBe(400);
 }
});




