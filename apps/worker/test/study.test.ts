import {beforeAll,afterAll,expect,it} from "vitest";
import {Hono} from "hono";
import {openMemoryDb,type Db} from "../src/db/client";
import {migrate} from "../src/db/migrate";
import {registerStudyRoutes} from "../src/server/study";
import type {VideoCard} from "@minerador/core";
let db:Db;const app=new Hono(),now=new Date("2026-11-18T12:00:00Z"),id=(c:string)=>"UC"+c.repeat(22);
beforeAll(async()=>{
 db=await openMemoryDb();await migrate(db);registerStudyRoutes(app,db,()=>now);
 for(const key of ["a","b","c"])await db.query("insert into channels(channel_id,title,subs) values($1,$2,$3)",[id(key),key,key==="c"?null:100]);
 for(const [video,channel,title,views,age] of [["cars0000001","a","Classic muscle car restoration engine",30000,2],["cars0000002","b","Classic car engine restoration",null,5],["cars0000003","b","Classic muscle car engine restoration",15000,3],["space000001","c","Space planets telescope",60000,4],["cars0000004","a","Classic restoration old upload",2000,90]] as const)
 await db.query("insert into videos(video_id,channel_id,title,views,published_at,duration_sec) values($1,$2,$3,$4,$5,720)",[video,id(channel),title,views,new Date(now.getTime()-age*86400000).toISOString()]);
});
afterAll(async()=>db.close());
it("compara no mesmo período e preserva ausência de métricas",async()=>{
 const r=await app.request(`/api/research/compare?ids=${id("a")},${id("b")}&days=30`);expect(r.status).toBe(200);
 const body=await r.json() as {items:{channel:{channelId:string};publishedVideos:number;knownViewVideos:number;averageViews:number|null}[];period:{days:number}};
 expect(body.period.days).toBe(30);expect(body.items.find(i=>i.channel.channelId===id("a"))).toMatchObject({publishedVideos:1,knownViewVideos:1,averageViews:30000});
 expect(body.items.find(i=>i.channel.channelId===id("b"))).toMatchObject({publishedVideos:2,knownViewVideos:1,averageViews:15000});
 expect((await app.request(`/api/research/compare?ids=${id("a")},${id("a")}`)).status).toBe(400);
});
it("encontra semelhança textual com diversidade e rejeita outro assunto",async()=>{
 const r=await app.request("/api/research/similar?videoId=cars0000001");
 const body=await r.json() as {items:VideoCard[];visual:boolean;method:string};
 expect(body.visual).toBe(false);expect(body.method).toContain("tf-idf");expect(body.items.some(v=>v.channelId===id("b"))).toBe(true);
 expect(body.items.filter(v=>v.channelId===id("b"))).toHaveLength(1);expect(body.items.some(v=>v.channelId===id("c"))).toBe(false);
});
it("intenção é revisável e exportação identifica sua população",async()=>{
 const r=await app.request("/api/research/intent",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:"Vídeos longos em alemão sobre carros nos últimos 60 dias"})});
 expect(await r.json()).toMatchObject({criteria:{language:"de",days:"60",q:"carros"},method:"regras-locais-v1"});
 expect((await app.request("/api/research/export?q=Classic")).status).toBe(200);
});
