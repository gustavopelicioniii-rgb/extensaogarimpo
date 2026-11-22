import type {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {z} from "zod";
import type {Db} from "../db/client";
import {BookmarkData} from "./bookmarks";

const Identity=z.object({kind:z.enum(["video","channel"]),id:z.string()}).refine(({kind,id})=>(kind==="video"?/^[\w-]{11}$/:/^UC[\w-]{22}$/).test(id));
export function registerExtensionLibraryRoutes(app:Hono,db:Db,clock:()=>Date){
 app.get("/api/ext/library",async c=>{
  const parsed=Identity.safeParse(c.req.query());
  if(!parsed.success)return c.json({error:"Referência inválida."},400);
  const {kind,id}=parsed.data;
  const [item,collections]=await Promise.all([
   db.query<{data:{collection?:string}}>("select data from discovery_bookmarks where kind=$1 and id=$2",[kind,id]),
   db.query<{name:string}>("select distinct data->>'collection' as name from discovery_bookmarks where coalesce(data->>'collection','')<>'' order by name limit 200"),
  ]);
  return c.json({saved:!!item.rows.length,collection:item.rows[0]?.data.collection??"",collections:collections.rows.map(r=>r.name)});
 });
 app.post("/api/ext/library",bodyLimit({maxSize:16000,onError:c=>c.json({error:"Referência muito grande."},413)}),async c=>{
  const input=Identity.safeExtend({data:BookmarkData.strict()}).strict().refine(v=>!JSON.stringify(v).includes("\\u0000")).safeParse(await c.req.json().catch(()=>null));
  if(!input.success)return c.json({error:"Confira o vídeo/canal, o título e a coleção (até 80 caracteres)."},400);
  const {kind,id,data}=input.data,now=clock().toISOString();
  await db.query(`insert into discovery_bookmarks(kind,id,data) values($1,$2,$3::jsonb)
    on conflict(kind,id) do update set data=discovery_bookmarks.data || excluded.data`,[kind,id,JSON.stringify({...data,...(data.views!==undefined?{metricsSavedAt:now}:{})})]);
  return c.json({saved:true,collection:data.collection??"",quotaUsed:0});
 });
}
