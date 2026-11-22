import { useEffect, useRef, useState } from "react";
import { opportunity, type VideoCard } from "@minerador/core";
import { useBookmarks } from "../Bookmarks";
import { api, fmtC, fmtDur, href } from "../lib";
import { ReferenceProject } from "../ReferenceProject";
export function SelectionPanel({videos,clear}:{videos:VideoCard[];clear:()=>void}){
 const {reload}=useBookmarks();const [collection,setCollection]=useState("");const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[compare,setCompare]=useState(false);
 const save=async(channels:boolean)=>{setBusy(true);setMessage("");try{
  const items=channels?[...new Map(videos.map(v=>[v.channelId,{kind:'channel',id:v.channelId,data:{title:v.channelTitle,...(collection.trim()?{collection:collection.trim()}:{})}}])).values()]:videos.map(v=>({kind:'video',id:v.videoId,data:{title:v.title,channelId:v.channelId,channelTitle:v.channelTitle,thumbUrl:v.thumbUrl,views:v.views,durationSec:v.durationSec,publishedAt:v.publishedAt,vph:v.vph,vphLifetime:v.vphLifetime,outlier:v.outlier,...(collection.trim()?{collection:collection.trim()}:{})}}));
  const result=await api<{saved:number}>("/api/bookmarks/batch",{method:'POST',body:{items}});reload();setMessage(`${result.saved} ${channels?'canais salvos':'vídeos salvos'}.`);
 }catch(e){setMessage((e as Error).message);}finally{setBusy(false);}};
 if(!videos.length)return null;
 return <aside className="research-selection" aria-label="Referências selecionadas"><strong>{videos.length} selecionados</strong><label>Coleção<input className="input" value={collection} maxLength={80} onChange={e=>setCollection(e.target.value)} placeholder="Ex.: próximo vídeo"/></label><button className="btn sm" disabled={busy} onClick={()=>void save(false)}>Salvar vídeos</button><button className="btn sm" disabled={busy} onClick={()=>void save(true)}>Salvar canais</button><button className="btn sm" disabled={videos.length<2||videos.length>3} title="Selecione de 2 a 3 referências para comparar" onClick={()=>setCompare(true)}>Comparar {videos.length>3?'(até 3)':''}</button><button className="btn ghost sm" onClick={clear}>Limpar seleção</button>{message&&<p role="status">{message}</p>}{compare&&<Comparison videos={videos} onClose={()=>setCompare(false)}/>}</aside>;
}
function Comparison({videos,onClose}:{videos:VideoCard[];onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal();const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous;};},[]);
 return <dialog className="research-detail" ref={ref} onClose={onClose} aria-label="Comparar referências"><div className="research-detail-inner"><header><h2>Comparar referências</h2><button className="btn" onClick={()=>ref.current?.close()}>Fechar comparação</button></header><div className="research-comparison">{videos.map(v=><article key={v.videoId}>{v.thumbUrl&&<img src={v.thumbUrl} alt=""/>}<h3>{v.title}</h3><p>{v.channelTitle}</p><dl><dt>Visualizações</dt><dd>{fmtC(v.views)}</dd><dt>Duração</dt><dd>{fmtDur(v.durationSec)||'—'}</dd><dt>Outlier</dt><dd>{v.outlier==null?'—':fmtC(v.outlier)+'×'}</dd><dt>{v.vph==null?'Views/h · média histórica':'Views/h · medido'}</dt><dd>{fmtC(v.vph??v.vphLifetime)}</dd></dl><p>{opportunity(v).label}</p><a className="btn sm" href={href('/moldes',{video:v.videoId,titulo:v.title})}>1 · Estudar título</a><a className="btn sm" href={href('/thumbs',{video:v.videoId})}>2 · Modelar capa</a><ReferenceProject video={v}/></article>)}</div></div></dialog>;
}
