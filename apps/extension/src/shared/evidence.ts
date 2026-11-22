import type {ExtChannelResponse,ExtVideo} from "@minerador/core";

export const audioCode=(value:string|null|undefined)=>value?.trim().toLowerCase().split(/[-_]/)[0]||null;
export function faceLabel(card:ExtChannelResponse["card"],assessment?:ExtChannelResponse["assessment"]){
 if(card?.isFaceless==null)return "Apresentador indeterminado";
 const value=card.isFaceless?"sem rosto":"com rosto";
 if(assessment?.status==="verified")return `Revisado: ${value}`;
 if(assessment?.method==="manual_review"||card.facelessSource==="manual")return `Revisão manual: ${value}`;
 return `Hipótese: ${value}`;
}
export function metricSource(video:ExtVideo|undefined){
 const source=video?.source==="api"?"YouTube API":video?.source==="db"?"Base do Garimpo":"Página do YouTube";
 const date=video?.collectedAt?new Date(video.collectedAt):null;
 return `${source} · ${date&&!Number.isNaN(date.getTime())?date.toLocaleString("pt-BR"):"data de coleta indisponível"}`;
}
export const paceLabel=(video:ExtVideo|undefined)=>video?.vph!=null?"Views/h medidas":"Views/h médias desde a publicação";
