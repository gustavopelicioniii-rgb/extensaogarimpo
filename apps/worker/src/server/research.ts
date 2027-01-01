import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import { researchKeywords, RESEARCH_RANK } from "@minerador/core";
import type { Db } from "../db/client";
import { VIDEO_SELECT, CHANNEL_SELECT, toVideoCard, toChannelCard } from "../db/panel-repo";
import { getRules } from "../db/repo";
const Query=z.object({nicheId:z.coerce.number().int().positive().optional(),minVideos:z.coerce.number().int().min(1).max(5000).default(1),since:z.iso.datetime().optional(),q:z.string().trim().max(200).default(""),days:z.coerce.number().int().min(1).max(365).default(90),format:z.enum(["all","long","shorts"]).default("long"),sort:z.enum(["views","pace","outlier","recent","subs","opportunity"]).default("outlier"),language:z.string().regex(/^[a-z]{2,3}$/).optional(),country:z.string().regex(/^[A-Z]{2}$/).optional(),minViews:z.coerce.number().min(0).default(0),minPace:z.coerce.number().min(0).default(0),minOutlier:z.coerce.number().min(0).default(0),minSubs:z.coerce.number().min(0).default(0),maxSubs:z.coerce.number().min(0).optional(),maxAge:z.coerce.number().int().min(1).max(3650).optional(),faceless:z.enum(["1","0"]).optional(),limit:z.coerce.number().int().min(1).max(100).default(48),offset:z.coerce.number().int().min(0).max(10000).default(0)});
export function registerResearchRoutes(app:Hono,db:Db,clock:()=>Date){
 app.get("/api/research/:kind",async c=>{
  const kind=c.req.param("kind");if(!["videos","channels","keywords"].includes(kind))return c.json({error:"Pesquisa inválida."},404);
  const parsed=Query.safeParse(c.req.query());if(!parsed.success)return c.json({error:"Filtros de pesquisa inválidos."},400);
  const f=parsed.data,now=clock();const args:unknown[]=[];const conditions=["c.status = 'active'"];
  const add=(sql:string,value:unknown)=>{args.push(value);conditions.push(sql.replace("?","$"+args.length));};
  // Cada termo precisa estar presente; % e _ são tratados como texto literal.
  for(const word of f.q.split(/\s+/).filter(Boolean).slice(0,24)){
   const negative=word.startsWith("-")&&word.length>1;
   const value=(negative?word.slice(1):word).replace(/[\\%_]/g,"\\$&");
   args.push(`%${value}%`);const param="$"+args.length;
   const match=kind==="channels"?`(c.title ilike ${param} or coalesce(c.handle,'') ilike ${param} or coalesce(n.name,'') ilike ${param} or exists(select 1 from videos topic where topic.channel_id=c.channel_id and topic.title ilike ${param}))`:`(v.title ilike ${param} or coalesce(n.name,'') ilike ${param})`;
   conditions.push(negative?`not ${match}`:match);
  }
  if(f.nicheId)add("c.niche_id=?",f.nicheId);
  if(f.language)add(kind==="channels"?"exists(select 1 from videos lang where lang.channel_id=c.channel_id and split_part(replace(lower(lang.default_audio_language),'_','-'),'-',1)=?)":"split_part(replace(lower(v.default_audio_language),'_','-'),'-',1)=?",f.language);
  if(f.country)add("upper(c.country)=?",f.country);
  if(f.faceless)add("c.is_faceless=?",f.faceless==="1");
  if(f.minSubs)add("c.subs>=?",f.minSubs);
  if(f.maxSubs!==undefined)add("c.subs<=?",f.maxSubs);
  if(f.minSubs||f.maxSubs!==undefined)conditions.push("not coalesce(c.subs_hidden,false)");
  if(f.maxAge)add("c.age_days<=?",f.maxAge);
  let order:string;
  if(kind==="channels"){
   add("c.last_video_at>=?",new Date(now.getTime()-f.days*86400000).toISOString());
   add("c.video_count>=?",f.minVideos);
   if(f.minViews)add("c.total_views>=?",f.minViews);
   if(f.minOutlier)add("c.max_outlier_30d>=?",f.minOutlier);
   order=f.sort==="subs"?"c.subs":f.sort==="views"?"c.total_views":f.sort==="recent"?"c.last_video_at":"c.max_outlier_30d";
  }else{
   add("v.published_at>=?",new Date(now.getTime()-f.days*(kind==="keywords"?2:1)*86400000).toISOString());
   add("v.published_at<=?",now.toISOString());
   if(f.since)add("v.published_at>?",f.since);
   if(f.format!=="all")add("v.is_short=?",f.format==="shorts");
   if(f.minViews)add("v.views>=?",f.minViews);
   if(f.minPace)add("coalesce(v.vph,v.vph_lifetime)>=?",f.minPace);
   if(f.minOutlier)add("v.outlier>=?",f.minOutlier);
   const r=RESEARCH_RANK;args.push(now.toISOString());const clockParam="$"+args.length;conditions.push(`${clockParam}::timestamptz is not null`);
   const median="case when v.is_short then c.median_views_short else c.median_views_long end";
   const sample="case when v.is_short then c.baseline_sample_short else c.baseline_sample_long end";
   const reliable=`((${sample})>=${r.minSample} and (${median})>=${r.minMedian})`;
   const ranked=`ln(1+greatest(0,coalesce(v.vph,v.vph_lifetime,0))) * sqrt(case when ${reliable} then greatest(1,least(${r.maxOutlier},coalesce(v.outlier,1))) else 1 end) / sqrt(1+greatest(0,extract(epoch from (${clockParam}::timestamptz-v.published_at))/3600)/${r.recentHours}) * (case when ${reliable} then 1 else .5 end) * (case when v.vph is not null then 1 else .7 end) * (case when v.last_refreshed_at between ${clockParam}::timestamptz-interval '${r.staleHours} hours' and ${clockParam}::timestamptz then 1 else .5 end)`;
   order=({opportunity:ranked,views:"v.views",pace:"coalesce(v.vph,v.vph_lifetime)",outlier:"v.outlier",recent:"v.published_at",subs:"c.subs"})[f.sort];
  }
  const where=" where "+conditions.join(" and ");
  const select=kind==="channels"?CHANNEL_SELECT:VIDEO_SELECT;
  // Vídeos: primeiro só os IDs da página, depois os dados. Ordenar a linha inteira (descrição, tags) levava mais de um minuto.
  const from=" from videos v join channels c using (channel_id) left join niches n on n.id = c.niche_id";
  if(kind==="keywords"){
   const result=await db.query(`with picked as (select v.video_id${from}${where} order by v.published_at desc limit 2501) ${select} where v.video_id in (select video_id from picked) order by v.published_at desc`,args);
   const videos=result.rows.slice(0,2500).map(toVideoCard);
   return c.json({items:researchKeywords(videos,f.days,now.getTime()),sampleSize:videos.length,sampleTruncated:result.rows.length>2500,sampledAt:now.toISOString(),searchVolumeAvailable:false,competitionAvailable:false});
  }
  const tail=` order by ${order} desc nulls last, ${kind==="channels"?"c.channel_id":"v.video_id"}`,page=` limit $${args.length+1} offset $${args.length+2}`;
  const [rowsSql,countSql]=kind==="channels"
   ?[`${select}${where}${tail}${page}`,`select count(*)::int as total from (${select}${where}) counted`]
   :[`with picked as (select v.video_id${from}${where}${tail}${page}) ${select} where v.video_id in (select video_id from picked)${tail}`,`select count(*)::int as total${from}${where}`];
  const [result,count]=await Promise.all([db.query(rowsSql,[...args,f.limit,f.offset]),db.query<{total:number}>(countSql,args)]);
  const rules=kind==="channels"?await getRules(db):null;
  return c.json({items:kind==="channels"?result.rows.map(row=>toChannelCard(row,rules!)):result.rows.map(row=>({...toVideoCard(row),country:row.channel_country??null,audioLanguage:row.default_audio_language?String(row.default_audio_language).toLowerCase().replace("_","-").split("-")[0]:null})),total:count.rows[0]?.total??0,sampledAt:now.toISOString()});
 });
 const Saved=z.object({name:z.string().trim().min(1).max(80),criteria:z.partialRecord(z.enum(["q","aba","fonte","days","language","country","minViews","minPace","minOutlier","minSubs","maxSubs","maxAge","faceless","sort","gems","unknown","minVideos"]),z.string().max(200))});
 app.get("/api/research-saved",async c=>c.json({items:(await db.query("select * from research_saved_searches order by created_at desc limit 30")).rows}));
 app.post("/api/research-saved",async c=>{
  const input=Saved.safeParse(await c.req.json().catch(()=>null));
  if(!input.success||!Query.safeParse(input.data.criteria).success||!z.enum(["videos","shorts","canais","miniaturas"]).safeParse(input.data.criteria.aba).success)return c.json({error:"Busca salva inválida."},400);
  const count=await db.query<{total:number}>("select count(*)::int as total from research_saved_searches");
  if((count.rows[0]?.total??0)>=30)return c.json({error:"Limite de 30 buscas salvas. Remova uma para continuar."},400);
  const id=randomUUID();await db.query("insert into research_saved_searches(id,name,criteria,last_seen_at) values($1,$2,$3::jsonb,$4)",[id,input.data.name,JSON.stringify(input.data.criteria),clock().toISOString()]);
  return c.json({id},201);
 });
 app.delete("/api/research-saved/:id",async c=>{await db.query("delete from research_saved_searches where id=$1",[c.req.param("id")]);return c.json({ok:true});});
 app.post("/api/research-saved/:id/seen",async c=>{await db.query("update research_saved_searches set last_seen_at=$1 where id=$2",[clock().toISOString(),c.req.param("id")]);return c.json({ok:true});});
 app.get("/api/research-keywords",async c=>c.json({items:(await db.query<{term:string}>("select term from research_saved_keywords order by created_at desc")).rows}));
 for(const method of ["put","delete"] as const)app[method]("/api/research-keywords",async c=>{
  const input=z.object({term:z.string().trim().min(1).max(200)}).safeParse(await c.req.json().catch(()=>null));if(!input.success)return c.json({error:"Palavra-chave inválida."},400);
  if(method==="put")await db.query("insert into research_saved_keywords(term) values($1) on conflict do nothing",[input.data.term]);
  else await db.query("delete from research_saved_keywords where term=$1",[input.data.term]);
  return c.json({ok:true});
 });
}
