import type {Db} from "../db/client";
import {isDeepStrictEqual} from "node:util";
import {audioMetadataAssessment,currentChannelAssessments,recordChannelAssessments,type AudioMetadataVideo} from "../db/assessment-repo";
import {mapLimit} from "../util/concurrency";
/** Aproveita os metadados existentes. Nenhum áudio é baixado e nenhuma IA é chamada. */
export async function assessStoredAudioMetadata(db:Db,clock:()=>Date=()=>new Date()){
 const [channels,videos,current]=await Promise.all([
  db.query<{channel_id:string}>("select channel_id from channels where status='active'"),
  db.query<AudioMetadataVideo&{channel_id:string}>("select video_id,channel_id,title,published_at,default_audio_language,description,live_status,last_refreshed_at from videos where published_at <= $1 order by published_at desc",[clock().toISOString()]),
  currentChannelAssessments(db)
 ]);
 const byChannel=new Map<string,AudioMetadataVideo[]>();for(const v of videos.rows){const list=byChannel.get(v.channel_id)??[];list.push(v);byChannel.set(v.channel_id,list);}
 let recorded=0,unchanged=0,known=0;
 await mapLimit(channels.rows,4,async channel=>{
  const entry=audioMetadataAssessment(byChannel.get(channel.channel_id)??[],clock()),previous=current.find(a=>a.channelId===channel.channel_id&&a.facet==="language");
  if(entry.value!==null)known++;
  if(previous?.method==="audio_metadata"&&previous.value===entry.value&&isDeepStrictEqual(previous.evidence,entry.evidence)){unchanged++;return;}
  await recordChannelAssessments(db,channel.channel_id,[entry]);recorded++;
 });
 return {channels:channels.rows.length,recorded,unchanged,withDeclaredAudioConsensus:known,externalCalls:0,audioAnalyzed:false,source:"youtube.videos.snippet.defaultAudioLanguage"};
}
