import type {Hono} from "hono";
import {z} from "zod";
import {buildIdf,cosine,parseResearchIntent,tfidfVector,tokenize} from "@minerador/core";
import type {Db} from "../db/client";
import {CHANNEL_SELECT,VIDEO_SELECT,toChannelCard,toVideoCard} from "../db/panel-repo";
import {getRules} from "../db/repo";
import {toCsv} from "./csv";

const ids=z.array(z.string().regex(/^UC[\w-]{22}$/)).min(2).max(4).refine(v=>new Set(v).size===v.length);
export function registerStudyRoutes(app:Hono,db:Db,clock:()=>Date){
 app.post("/api/research/intent",async c=>{
  const input=z.object({text:z.string().trim().min(1).max(500)}).safeParse(await c.req.json().catch(()=>null));
  return input.success?c.json(parseResearchIntent(input.data.text)):c.json({error:"Descreva a pesquisa em até 500 caracteres."},400);
 });
 app.get("/api/research/compare",async c=>{
  const parsed=ids.safeParse((c.req.query("ids")??"").split(","));
  const days=z.coerce.number().int().min(1).max(365).default(30).safeParse(c.req.query("days"));
  if(!parsed.success||!days.success)return c.json({error:"Selecione de dois a quatro canais diferentes e um período válido."},400);
  const now=clock(),since=new Date(now.getTime()-days.data*86400000).toISOString();
  const [channels,videos,rules]=await Promise.all([
   db.query(`${CHANNEL_SELECT} where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`,[JSON.stringify(parsed.data)]),
   db.query(`${VIDEO_SELECT} where v.channel_id in (select jsonb_array_elements_text($1::jsonb)) and v.published_at between $2::timestamptz and $3::timestamptz order by v.views desc nulls last`,[JSON.stringify(parsed.data),since,now.toISOString()]),
   getRules(db)
  ]);
  const items=channels.rows.map(row=>{
   const card=toChannelCard(row,rules),sample=videos.rows.filter(v=>v.channel_id===card.channelId),known=sample.filter(v=>v.views!=null),total=known.reduce((sum,v)=>sum+Number(v.views),0);
   const durations=sample.filter(v=>v.duration_sec!=null).map(v=>Number(v.duration_sec));
   return {channel:card,periodDays:days.data,publishedVideos:sample.length,knownViewVideos:known.length,viewsOnPublishedVideos:known.length?total:null,averageViews:known.length?total/known.length:null,averageDurationSec:durations.length?durations.reduce((a,b)=>a+b,0)/durations.length:null,longVideos:sample.filter(v=>!v.is_short).length,shortVideos:sample.filter(v=>v.is_short).length,highlights:sample.slice(0,3).map(toVideoCard),caveats:["Visualizações atuais dos vídeos publicados no período; não são visualizações ganhas dentro do período.","Formatos estimados pela duração; dados ausentes permanecem indisponíveis."]};
  });
  return c.json({items,missingIds:parsed.data.filter(id=>!items.some(i=>i.channel.channelId===id)),sampledAt:now.toISOString(),period:{days:days.data,since,until:now.toISOString()},source:"base-garimpo"});
 });
 app.get("/api/research/similar",async c=>{
  const input=z.object({videoId:z.string().regex(/^[\w-]{11}$/),limit:z.coerce.number().int().min(1).max(25).default(12)}).safeParse(c.req.query());
  if(!input.success)return c.json({error:"Vídeo ou limite inválido."},400);
  const source=await db.query<{title:string;channel_id:string}>("select title,channel_id from videos where video_id=$1",[input.data.videoId]);
  if(!source.rows[0])return c.json({error:"Vídeo não encontrado na base."},404);
  const sample=await db.query(`${VIDEO_SELECT} where c.status='active' order by v.published_at desc limit 2500`);
  const tokens=new Map(sample.rows.map(v=>[String(v.video_id),tokenize(String(v.title)+" "+String(v.niche_name??""))]));
  const idf=buildIdf(tokens.values()),vector=tfidfVector(tokens.get(input.data.videoId)??tokenize(source.rows[0].title),idf);
  const seen=new Set<string>();
  const ranked=sample.rows.filter(v=>v.video_id!==input.data.videoId).map(v=>({row:v,similarity:cosine(vector,tfidfVector(tokens.get(String(v.video_id))!,idf))})).filter(v=>v.similarity>.05).sort((a,b)=>b.similarity-a.similarity);
  const diverse=ranked.filter(v=>{const id=String(v.row.channel_id);if(seen.has(id))return false;seen.add(id);return true;}).slice(0,input.data.limit);
  return c.json({items:diverse.map(v=>({...toVideoCard(v.row),similarity:v.similarity})),method:"tf-idf-titulos-nicho-v1",visual:false,sampleSize:sample.rows.length,sampleLimit:2500,sampledAt:clock().toISOString()});
 });
 app.get("/api/research/export",async c=>{
  const format=z.enum(["json","csv"]).default("json").safeParse(c.req.query("format"));
  const query=z.string().max(200).default("").safeParse(c.req.query("q"));
  if(!format.success||!query.success)return c.json({error:"Exportação inválida."},400);
  const result=await db.query(`${VIDEO_SELECT} where c.status='active' and v.title ilike $1 order by v.views desc nulls last limit 1000`,[`%${query.data.replace(/[\\%_]/g,"\\$&")}%`]);
  const items=result.rows.map(toVideoCard),sampledAt=clock().toISOString();
  if(format.data==="csv")return c.body(toCsv(["Vídeo","Canal","Views","Coleta","Fonte","URL"],items.map(v=>[v.title,v.channelTitle,v.views,v.collectedAt,"base-garimpo",`https://www.youtube.com/watch?v=${v.videoId}`])),200,{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="pesquisa-garimpo.csv"'});
  return c.json({items,criteria:{q:query.data},sampledAt,source:"base-garimpo",limit:1000,truncated:items.length===1000});
 });
}
